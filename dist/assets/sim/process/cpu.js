import { findProc, emit, moduleFor } from '../kernelApi.js';
import { decode, execute, freshRegisters } from './program.js';
export const touch = (s, p, field) => { p.pcb.touched[field] = s.clock.tick; };
export const newCore = (id) => ({
    id, runningPid: null, utilization: 0, phase: 'IDLE', ctxLeft: 0, sliceUsed: 0, lastPid: null, regs: freshRegisters(), ir: '', changed: [],
    busyTicks: 0, idleTicks: 0, ctxTicks: 0, ctxCount: 0,
});
/** SAVE half of a context switch: the core's live registers are written back to the PCB and the core is released. */
export function saveContext(s, core, p, reason) {
    p.pcb.registers = { ...core.regs };
    p.pcb.saved = { tick: s.clock.tick, core: core.id, pc: p.pcb.pc, registers: { ...core.regs }, reason };
    p.pcb.lastCore = core.id;
    p.pcb.core = null;
    touch(s, p, 'registers');
    touch(s, p, 'core');
    core.lastPid = p.pid;
    core.runningPid = null;
    core.phase = 'IDLE';
    core.utilization = 0;
    core.sliceUsed = 0;
    core.ctxLeft = 0;
}
function addSeg(s, core, kind, pid) {
    const t = s.clock.tick;
    for (let i = s.gantt.length - 1; i >= 0 && i >= s.gantt.length - 64; i--) {
        const g = s.gantt[i];
        if (g.core !== core)
            continue;
        if (g.kind === kind && g.pid === pid && g.end === t - 1) {
            g.end = t;
            return;
        }
        break;
    }
    s.gantt.push({ core, start: t - 1, end: t, kind, pid });
    if (s.gantt.length > 1500)
        s.gantt.splice(0, s.gantt.length - 1500);
}
/** Executes ONE simulation unit (the interval [t-1, t)) for every core and updates per-process time accounting.
 *  Called by the 'process' module at the start of each tick, before arrivals and scheduling decisions. */
export function executeUnit(s, finish) {
    for (const p of s.processes) {
        if (p.pcb.state === 'READY')
            p.pcb.waitTime++;
        else if (p.pcb.state === 'WAITING') {
            if (p.pcb.waitReason === 'SUSPEND')
                p.pcb.suspendedTime++;
            else
                p.pcb.blockedTime++;
        }
    }
    let busy = 0;
    for (const c of s.cores) {
        const p = c.runningPid !== null ? findProc(s, c.runningPid) : undefined;
        if (!p || p.pcb.state !== 'RUNNING') {
            c.runningPid = null;
            c.phase = 'IDLE';
            c.utilization = 0;
            c.idleTicks++;
            c.ir = '';
            c.changed = [];
            addSeg(s, c.id, 'IDLE', -1);
            continue;
        }
        busy++;
        if (c.phase === 'SWITCH') {
            c.ctxTicks++;
            p.pcb.ctxTime++;
            addSeg(s, c.id, 'CTX', p.pid);
            c.ir = 'context switch';
            c.changed = [];
            if (--c.ctxLeft <= 0)
                c.phase = 'RUN';
            continue;
        }
        const d = decode(p.pid, p.pcb.pc, p.pcb.burst);
        if (s.ext.traceInstructions && d.op === 'STORE') {
            moduleFor('MEM_ACCESS')?.onAction?.(s, 'MEM_ACCESS', { pid: p.pid, address: d.imm ?? 0, write: true, value: c.regs[d.src] });
            if (p.pcb.state === 'WAITING') {
                p.pcb.ctxTime++;
                c.ctxTicks++;
                addSeg(s, c.id, 'CTX', p.pid);
                continue;
            }
        }
        const before = { ...c.regs };
        c.changed = execute(c.regs, d);
        c.ir = d.text;
        if (s.ext.traceInstructions && d.op === 'SYSCALL') {
            moduleFor('SYSTEM_CALL')?.onAction?.(s, 'SYSTEM_CALL', { pid: p.pid, value: d.imm });
            c.changed = Object.keys(c.regs).filter(k => c.regs[k] !== before[k]);
        }
        p.pcb.pc++;
        p.pcb.burstRemaining--;
        p.pcb.cpuTime++;
        c.sliceUsed++;
        c.busyTicks++;
        c.utilization = 1;
        touch(s, p, 'pc');
        if (c.changed.length)
            touch(s, p, 'registers');
        addSeg(s, c.id, 'RUN', p.pid);
        emit(s, 'CPU', 'INSTRUCTION', `Core ${c.id} · ${d.text}`, { pid: p.pid, data: { core: c.id, pc: p.pcb.pc, op: d.op } });
        if (p.pcb.burstRemaining <= 0)
            finish(s, p, c);
    }
    s.sched.unitBusy = busy;
}
