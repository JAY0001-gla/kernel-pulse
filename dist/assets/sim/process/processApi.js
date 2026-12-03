import { emit, findProc, rand, setProcState } from '../kernelApi.js';
import { saveContext, touch } from './cpu.js';
import { freshRegisters } from './program.js';
export const LIMITS = { minBurst: 2, maxBurst: 99, maxPri: 9, maxPages: 16, maxHistory: 150 };
export function reject(s, message, pid) {
    emit(s, 'KERNEL', 'REJECTED', message, { pid, level: 'warn' });
    return false;
}
export function validateSpec(spec) {
    const int = (v) => typeof v === 'number' && Number.isInteger(v);
    if (!int(spec.burst) || spec.burst < LIMITS.minBurst || spec.burst > LIMITS.maxBurst)
        return `CPU burst must be a whole number from ${LIMITS.minBurst} to ${LIMITS.maxBurst}`;
    if (!int(spec.priority) || spec.priority < 1 || spec.priority > LIMITS.maxPri)
        return `Priority must be a whole number from 1 (most urgent) to ${LIMITS.maxPri}`;
    if (!int(spec.memPages) || spec.memPages < 1 || spec.memPages > LIMITS.maxPages)
        return `Memory must be 1 to ${LIMITS.maxPages} frames`;
    if (spec.name !== undefined && !/^[\w.\-]{1,14}$/.test(spec.name))
        return 'Name must be 1-14 letters, digits, dot, dash or underscore';
    return null;
}
export const byName = (s, name) => [...s.processes].reverse().find(p => p.name === name && p.pcb.state !== 'TERMINATED');
const alive = (p) => p.pcb.state !== 'TERMINATED';
/** Allocates the PID, builds the PCB in state NEW and emits REQUEST, SYSCALL, PID_ALLOC. */
export function createProcess(s, spec, how = 'request') {
    const pid = s.nextPid++;
    emit(s, 'USER', 'REQUEST', how === 'fork' ? `PID ${spec.ppid} asks the kernel to fork a child` : 'User requests a new process', { pid });
    emit(s, 'SYSCALL', 'SYSCALL', how === 'fork' ? 'fork() trap enters the kernel' : 'fork/exec trap enters the kernel', { pid });
    emit(s, 'KERNEL', 'PID_ALLOC', `PID ${pid} generated`, { pid });
    const t = s.clock.tick;
    const p = {
        pid, name: spec.name ?? `proc-${pid}`,
        pcb: {
            pid, state: 'NEW', priority: spec.priority, pc: 0, registers: freshRegisters(), burstRemaining: spec.burst, memBase: -1, memPages: spec.memPages, createdAt: t,
            ppid: spec.ppid ?? 0, burst: spec.burst, arrival: -1, firstRun: -1, completedAt: -1, core: null, lastCore: null, cpuTime: 0, waitTime: 0, blockedTime: 0,
            suspendedTime: 0, ctxTime: 0, switchIns: 0, preemptions: 0, readySince: -1, readySeq: -1, level: 0, runPriority: spec.priority, waitReason: null, wakeAt: -1, exit: null, owns: [], saved: null,
            touched: { state: t },
        },
    };
    s.processes.push(p);
    const dead = s.processes.filter(x => x.pcb.state === 'TERMINATED');
    if (dead.length > LIMITS.maxHistory) {
        const drop = new Set(dead.slice(0, dead.length - LIMITS.maxHistory).map(x => x.pid));
        s.processes = s.processes.filter(x => !drop.has(x.pid));
    }
    return p;
}
// ---- admission stages (run in one tick by admitInstant, or one per tick by the START_PROCESS pipeline in modules/lifecycle.ts) ----
export function stagePcb(s, p) { emit(s, 'KERNEL', 'PCB_INIT', `PCB initialized for PID ${p.pid} (priority ${p.pcb.priority})`, { pid: p.pid }); }
/** Current (Claude 1) first-fit frame allocation, kept unchanged until Claude 3 replaces it. Returns false and terminates the process on failure. */
export function stageMem(s, p) {
    const free = s.memory.frames.map((f, i) => (f === null ? i : -1)).filter(i => i >= 0);
    if (free.length < p.pcb.memPages) {
        emit(s, 'MEMORY', 'MEM_FAIL', `Not enough free frames for PID ${p.pid}`, { pid: p.pid, level: 'error' });
        p.pcb.exit = 'alloc-failed';
        p.pcb.completedAt = s.clock.tick;
        setProcState(s, p, 'TERMINATED', 'KERNEL', `PID ${p.pid} NEW -> TERMINATED (allocation failed)`, { reason: 'allocation failed' });
        touch(s, p, 'state');
        return false;
    }
    free.slice(0, p.pcb.memPages).forEach(i => (s.memory.frames[i] = p.pid));
    free.slice(0, p.pcb.memPages).forEach((frame, vpn) => s.ext.pages.push({ pid: p.pid, vpn, frame, loaded: s.clock.tick, accessed: s.clock.tick, dirty: false, ref: false, words: {} }));
    for (let vpn = p.pcb.memPages; vpn < p.pcb.memPages + 4; vpn++)
        s.ext.pages.push({ pid: p.pid, vpn, frame: null, loaded: -1, accessed: -1, dirty: false, ref: false, words: {} });
    p.pcb.memBase = free[0];
    p.pcb.registers.sp = (free[0] + p.pcb.memPages) * 1024;
    touch(s, p, 'memory');
    emit(s, 'MEMORY', 'MEM_ALLOC', `${p.pcb.memPages} frames allocated to PID ${p.pid}`, { pid: p.pid, data: { frames: p.pcb.memPages } });
    return true;
}
export function enqueue(s, p) {
    p.pcb.readySince = s.clock.tick;
    p.pcb.readySeq = s.sched.seq++;
    if (p.pcb.arrival < 0)
        p.pcb.arrival = s.clock.tick;
    s.sched.ready.push(p.pid);
}
export function stageReady(s, p) {
    setProcState(s, p, 'READY', 'SCHEDULER', `PID ${p.pid} NEW -> READY (enters ready queue)`, { reason: 'admitted' });
    touch(s, p, 'state');
    enqueue(s, p);
}
export function admitInstant(s, p) { stagePcb(s, p); if (stageMem(s, p))
    stageReady(s, p); }
/** Create + admit in the same tick (used by scenarios, heavy load, fork). */
export function spawnProcess(s, spec, how = 'request') {
    const err = validateSpec(spec);
    if (err) {
        reject(s, err);
        return null;
    }
    const p = createProcess(s, spec, how);
    admitInstant(s, p);
    return p;
}
export function spawnRandom(s, count, burstMin, burstMax, prioMax, memMax) {
    const out = [];
    for (let i = 0; i < count; i++) {
        const priority = 1 + Math.floor(rand(s) * prioMax), burst = burstMin + Math.floor(rand(s) * (burstMax - burstMin + 1)), memPages = 1 + Math.floor(rand(s) * memMax);
        const p = spawnProcess(s, { burst, priority, memPages });
        if (p)
            out.push(p);
    }
    return out;
}
// ---- memory / resource cleanup ----
export function releaseMemory(s, p) {
    s.ext.pages = s.ext.pages.filter(x => x.pid !== p.pid);
    s.ext.tlb = s.ext.tlb.filter(x => x.pid !== p.pid);
    s.ext.jobs = s.ext.jobs.filter(x => x.pid !== p.pid);
    const n = s.memory.frames.filter(f => f === p.pid).length;
    s.memory.frames = s.memory.frames.map(f => (f === p.pid ? null : f));
    if (n > 0)
        emit(s, 'MEMORY', 'MEM_FREE', `${n} frames released from PID ${p.pid}`, { pid: p.pid, data: { frames: n } });
    return n;
}
export function releaseResources(s, p) {
    for (const r of s.resources) {
        if (r.heldBy === p.pid)
            r.heldBy = null;
        r.waiting = r.waiting.filter(x => x !== p.pid);
    }
    p.pcb.owns = [];
}
const dropFromReady = (s, pid) => { s.sched.ready = s.sched.ready.filter(x => x !== pid); };
/** The single exit path for completion and kill: stops execution, frees the core, memory and resources, emits STATE then MEM_FREE. */
export function finishProcess(s, p, exit, message, core) {
    if (core)
        saveContext(s, core, p, exit === 'completed' ? 'process finished' : 'process killed');
    dropFromReady(s, p.pid);
    s.pending = s.pending.filter(x => x.pid !== p.pid);
    p.pcb.exit = exit;
    p.pcb.completedAt = s.clock.tick;
    p.pcb.waitReason = null;
    p.pcb.wakeAt = -1;
    setProcState(s, p, 'TERMINATED', 'KERNEL', message, { ...(core ? { core: core.id } : {}), reason: exit === 'completed' ? 'burst complete' : 'killed' });
    touch(s, p, 'state');
    releaseMemory(s, p);
    releaseResources(s, p);
    for (const c of s.processes)
        if (c.pcb.ppid === p.pid && alive(c)) {
            c.pcb.ppid = 0;
            touch(s, c, 'ppid');
        }
}
export function terminateProcess(s, pid) {
    const p = pid === undefined ? undefined : findProc(s, pid);
    if (!p)
        return reject(s, pid === undefined ? 'Select a process to terminate first' : `PID ${pid} does not exist`);
    if (!alive(p))
        return reject(s, `PID ${pid} is already terminated`, pid);
    const core = p.pcb.core !== null ? s.cores[p.pcb.core] : undefined;
    finishProcess(s, p, 'killed', `PID ${p.pid} ${p.pcb.state} -> TERMINATED (killed)`, core);
    return true;
}
// ---- suspend / resume / block / unblock ----
const waitInto = (s, p, reason, label, wakeAt = -1) => {
    const from = p.pcb.state;
    if (from === 'RUNNING') {
        const c = s.cores[p.pcb.core];
        saveContext(s, c, p, label);
    }
    dropFromReady(s, p.pid);
    p.pcb.waitReason = reason;
    p.pcb.wakeAt = wakeAt;
    setProcState(s, p, 'WAITING', 'KERNEL', `PID ${p.pid} ${from} -> WAITING (${label})`, { reason: label, ...(from === 'RUNNING' ? { core: p.pcb.lastCore ?? 0 } : {}) });
    touch(s, p, 'state');
};
const wake = (s, p, label) => {
    p.pcb.waitReason = null;
    p.pcb.wakeAt = -1;
    setProcState(s, p, 'READY', 'SCHEDULER', `PID ${p.pid} WAITING -> READY (${label})`, { reason: label });
    touch(s, p, 'state');
    enqueue(s, p);
};
export function suspendProcess(s, pid) {
    const p = pid === undefined ? undefined : findProc(s, pid);
    if (!p)
        return reject(s, pid === undefined ? 'Select a process to suspend first' : `PID ${pid} does not exist`);
    const st = p.pcb.state;
    if (st === 'NEW')
        return reject(s, `PID ${pid} is still being admitted (NEW); it cannot be suspended yet`, pid);
    if (st === 'TERMINATED')
        return reject(s, `PID ${pid} is terminated`, pid);
    if (st === 'WAITING')
        return reject(s, `PID ${pid} is already WAITING (${p.pcb.waitReason})`, pid);
    waitInto(s, p, 'SUSPEND', 'suspended by user');
    return true;
}
export function resumeProcess(s, pid) {
    const p = pid === undefined ? undefined : findProc(s, pid);
    if (!p)
        return reject(s, pid === undefined ? 'Select a process to resume first' : `PID ${pid} does not exist`);
    if (p.pcb.state !== 'WAITING' || p.pcb.waitReason !== 'SUSPEND')
        return reject(s, `PID ${pid} is not suspended (state ${p.pcb.state})`, pid);
    wake(s, p, 'resumed by user');
    return true;
}
/** Hook for Claude 3/4. `ticks` is only for the console demo; real subsystems omit it and call unblockProcess() on completion. */
export function blockProcess(s, pid, reason = 'IO', ticks) {
    const p = pid === undefined ? undefined : findProc(s, pid);
    if (!p)
        return reject(s, pid === undefined ? 'Select a process to block first' : `PID ${pid} does not exist`);
    if (p.pcb.state !== 'RUNNING' && p.pcb.state !== 'READY')
        return reject(s, `PID ${pid} is ${p.pcb.state}; only READY or RUNNING processes can block`, pid);
    waitInto(s, p, reason, `blocked on ${reason}`, ticks && ticks > 0 ? s.clock.tick + ticks : -1);
    return true;
}
export function unblockProcess(s, pid) {
    const p = pid === undefined ? undefined : findProc(s, pid);
    if (!p)
        return reject(s, pid === undefined ? 'Select a process first' : `PID ${pid} does not exist`);
    if (p.pcb.state !== 'WAITING' || p.pcb.waitReason === 'SUSPEND')
        return reject(s, `PID ${pid} is not blocked on a device or resource`, pid);
    wake(s, p, `${p.pcb.waitReason} wait finished`);
    return true;
}
export function wakeDue(s) {
    for (const p of s.processes)
        if (p.pcb.state === 'WAITING' && p.pcb.wakeAt >= 0 && p.pcb.wakeAt <= s.clock.tick && p.pcb.waitReason !== 'SUSPEND')
            wake(s, p, `${p.pcb.waitReason} wait finished`);
}
export function forkProcess(s, pid) {
    const par = pid === undefined ? undefined : findProc(s, pid);
    if (!par)
        return reject(s, pid === undefined ? 'Select a parent process first' : `PID ${pid} does not exist`);
    if (par.pcb.state === 'NEW' || par.pcb.state === 'TERMINATED')
        return reject(s, `PID ${pid} is ${par.pcb.state}; it cannot fork`, pid);
    const c = spawnProcess(s, { name: `${par.name.slice(0, 11)}.c`, burst: Math.max(LIMITS.minBurst, Math.round(par.pcb.burst / 2)), priority: par.pcb.priority, memPages: Math.max(1, par.pcb.memPages - 1), ppid: par.pid }, 'fork');
    return !!c;
}
export function setPriority(s, pid, value) {
    const p = pid === undefined ? undefined : findProc(s, pid);
    if (!p || !alive(p))
        return reject(s, 'Select a live process first');
    if (value === undefined || !Number.isInteger(value) || value < 1 || value > LIMITS.maxPri)
        return reject(s, `Priority must be 1..${LIMITS.maxPri}`, pid);
    const old = p.pcb.priority;
    p.pcb.priority = value;
    p.pcb.runPriority = value;
    touch(s, p, 'priority');
    emit(s, 'KERNEL', 'CONFIG', `PID ${p.pid} priority ${old} -> ${value}`, { pid: p.pid, data: { priority: value } });
    return true;
}
