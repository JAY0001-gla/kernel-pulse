import { describe, it, expect } from './expect.mjs';
import { createInitialState, dispatchInPlace, runScenario, settle, tick, tickInPlace, SCENARIOS, setRunning } from '../assets/sim/engine.js';
import { loadWorkload } from '../assets/sim/process/workload.js';
import { computeMetrics } from '../assets/sim/metrics.js';
import { compareAlgorithms, compareCores } from '../assets/sim/compare.js';
import { setProcState, VALID_TRANSITIONS } from '../assets/sim/kernelApi.js';
import { decode, execute, freshRegisters } from '../assets/sim/process/program.js';
const W = (name, arrival, burst, priority = 3, memPages = 1) => ({ name, arrival, burst, priority, memPages });
const make = (procs, o) => {
    const s = createInitialState(1, o.cores ?? 1, { algorithm: o.algorithm, quantum: o.quantum ?? 4, ctxOverhead: o.ctx ?? 0, aging: o.aging ?? 0 });
    loadWorkload(s, { processes: procs });
    settle(s);
    return s;
};
const runToEnd = (s, max = 500) => { let n = 0; while (n++ < max && (s.arrivals.length || s.processes.some(p => p.pcb.state !== 'TERMINATED') || !s.processes.length))
    tickInPlace(s); return s; };
const by = (s, n) => s.processes.find(p => p.name === n).pcb;
const finish = (s, names) => names.map(n => by(s, n).completedAt);
const wait = (s, names) => names.map(n => by(s, n).waitTime);
const classic = [W('P1', 0, 5), W('P2', 1, 3), W('P3', 2, 8), W('P4', 3, 6)];
const N = ['P1', 'P2', 'P3', 'P4'];
describe('scheduling algorithms (hand-calculated expectations)', () => {
    it('FCFS: completion 5,8,16,22; waiting 0,4,6,13', () => {
        const s = runToEnd(make(classic, { algorithm: 'FCFS' }));
        expect(finish(s, N)).toEqual([5, 8, 16, 22]);
        expect(wait(s, N)).toEqual([0, 4, 6, 13]);
        const m = computeMetrics(s);
        expect(m.avgWaiting).toBe(5.75);
        expect(m.avgTurnaround).toBe(11.25);
    });
    it('SJF (non-preemptive): completion 5,8,22,14', () => {
        const s = runToEnd(make(classic, { algorithm: 'SJF' }));
        expect(finish(s, N)).toEqual([5, 8, 22, 14]);
        expect(wait(s, N)).toEqual([0, 4, 12, 5]);
    });
    it('SRTF preempts: P2 finishes at 4, completion 8,4,22,14', () => {
        const s = runToEnd(make(classic, { algorithm: 'SRTF' }));
        expect(finish(s, N)).toEqual([8, 4, 22, 14]);
        expect(wait(s, N)).toEqual([3, 0, 12, 5]);
        expect(by(s, 'P1').preemptions).toBe(1);
    });
    it('Priority non-preemptive never interrupts: completion 4,6,9', () => {
        const s = runToEnd(make([W('P1', 0, 4, 3), W('P2', 1, 2, 1), W('P3', 2, 3, 2)], { algorithm: 'PRIORITY_NP' }));
        expect(finish(s, ['P1', 'P2', 'P3'])).toEqual([4, 6, 9]);
    });
    it('Priority preemptive: urgent arrival preempts: completion 9,3,6', () => {
        const s = runToEnd(make([W('P1', 0, 4, 3), W('P2', 1, 2, 1), W('P3', 2, 3, 2)], { algorithm: 'PRIORITY_P' }));
        expect(finish(s, ['P1', 'P2', 'P3'])).toEqual([9, 3, 6]);
    });
    it('Round Robin quantum 2: P3 6, P2 9, P1 10 and 6 context loads', () => {
        const s = runToEnd(make([W('P1', 0, 5), W('P2', 0, 3), W('P3', 0, 2)], { algorithm: 'RR', quantum: 2 }));
        expect(finish(s, ['P1', 'P2', 'P3'])).toEqual([10, 9, 6]);
        expect(computeMetrics(s).ctxSwitches).toBe(6);
        expect(s.events.filter(e => e.kind === 'PREEMPT' && String(e.data?.reason).includes('quantum'))).toHaveLength(3);
    });
    it('RR with a lone process does not switch when the quantum expires', () => {
        const s = runToEnd(make([W('P1', 0, 9)], { algorithm: 'RR', quantum: 2 }));
        expect(s.events.filter(e => e.kind === 'PREEMPT')).toHaveLength(0);
        expect(by(s, 'P1').completedAt).toBe(9);
    });
    it('MLQ: queue 0 preempts queue 2; completion B 4, A 7', () => {
        const s = runToEnd(make([W('A', 0, 4, 5), W('B', 1, 3, 1)], { algorithm: 'MLQ', quantum: 2 }));
        expect(finish(s, ['A', 'B'])).toEqual([7, 4]);
    });
    it('MLFQ demotes a process that uses a full quantum', () => {
        const s = make([W('A', 0, 12)], { algorithm: 'MLFQ', quantum: 2 });
        for (let i = 0; i < 3; i++)
            tickInPlace(s);
        expect(by(s, 'A').level).toBeGreaterThan(0);
        runToEnd(s);
        expect(by(s, 'A').completedAt).toBe(12);
    });
    it('tie-breaking is deterministic (equal bursts: lower arrival then lower PID first)', () => {
        const a = runToEnd(make([W('X', 0, 4), W('Y', 0, 4), W('Z', 0, 4)], { algorithm: 'SJF' })), b = runToEnd(make([W('X', 0, 4), W('Y', 0, 4), W('Z', 0, 4)], { algorithm: 'SJF' }));
        expect(finish(a, ['X', 'Y', 'Z'])).toEqual([4, 8, 12]);
        expect(a).toEqual(b);
    });
    it('aging lets a starved low-priority process finish sooner', () => {
        const load = [W('Starved', 0, 5, 6), ...Array.from({ length: 10 }, (_, i) => W(`H${i}`, i * 3, 4, 1))];
        const off = runToEnd(make(load, { algorithm: 'PRIORITY_P' }), 300), on = runToEnd(make(load, { algorithm: 'PRIORITY_P', aging: 3 }), 300);
        expect(by(on, 'Starved').completedAt).toBeLessThan(by(off, 'Starved').completedAt);
    });
    it('processes never run before arrival', () => {
        const s = make([W('Late', 5, 3)], { algorithm: 'FCFS' });
        for (let i = 0; i < 4; i++) {
            tickInPlace(s);
            expect(s.processes).toHaveLength(0);
        }
        tickInPlace(s);
        expect(s.processes).toHaveLength(1);
        expect(by(s, 'Late').firstRun).toBe(5);
    });
});
describe('multicore, idle and context switching', () => {
    it('2 cores FCFS: 4,4,8 and never the same PID on two cores', () => {
        const s = make([W('A', 0, 4), W('B', 0, 4), W('C', 0, 4)], { algorithm: 'FCFS', cores: 2 });
        for (let i = 0; i < 12; i++) {
            tickInPlace(s);
            const pids = s.cores.map(c => c.runningPid).filter(x => x !== null);
            expect(new Set(pids).size).toBe(pids.length);
        }
        expect(finish(s, ['A', 'B', 'C'])).toEqual([4, 4, 8]);
    });
    it('more cores reduce average waiting for the same workload', () => {
        const w = Array.from({ length: 6 }, (_, i) => W(`J${i}`, 0, 6));
        const one = computeMetrics(runToEnd(make(w, { algorithm: 'FCFS', cores: 1 }))), four = computeMetrics(runToEnd(make(w, { algorithm: 'FCFS', cores: 4 })));
        expect(four.avgWaiting).toBeLessThan(one.avgWaiting);
    });
    it('idle CPU: grey gap until the first arrival, idle ticks counted', () => {
        const s = runToEnd(make([W('P', 3, 2)], { algorithm: 'FCFS' }));
        expect(by(s, 'P').completedAt).toBe(5);
        expect(s.cores[0].idleTicks).toBe(3);
        expect(s.gantt.filter(g => g.kind === 'IDLE')[0]).toEqual({ core: 0, start: 0, end: 3, kind: 'IDLE', pid: -1 });
    });
    it('context-switch overhead appears in the Gantt chart and in time accounting', () => {
        const s = runToEnd(make([W('P1', 0, 3), W('P2', 0, 2)], { algorithm: 'FCFS', ctx: 1 }));
        expect(finish(s, ['P1', 'P2'])).toEqual([4, 7]);
        expect(s.gantt.map(g => `${g.kind}:${g.start}-${g.end}`)).toEqual(['CTX:0-1', 'RUN:1-4', 'CTX:4-5', 'RUN:5-7']);
        for (const n of ['P1', 'P2']) {
            const b = by(s, n);
            expect(b.completedAt - b.arrival).toBe(b.cpuTime + b.waitTime + b.blockedTime + b.suspendedTime + b.ctxTime);
        }
    });
    it('context switch saves registers into the PCB and restores them on the next dispatch', () => {
        const s = make([W('P1', 0, 9), W('P2', 0, 9)], { algorithm: 'RR', quantum: 3 });
        for (let i = 0; i < 3; i++)
            tickInPlace(s); // P1 ran 3 ticks; the quantum expired at tick 3 and P2 was loaded
        const p1 = by(s, 'P1'), p2 = by(s, 'P2');
        expect(p1.state).toBe('READY');
        expect(p1.saved).not.toBeNull();
        const saved = p1.saved.registers;
        expect(p1.registers).toEqual(saved);
        expect(saved.r0).toBeGreaterThan(0);
        expect(p1.saved.pc).toBe(3);
        const sw = s.sched.switches.at(-1);
        expect(sw.from).toBe(p1.pid);
        expect(sw.to).toBe(p2.pid);
        expect(sw.saved).toEqual(saved);
        expect(sw.reason).toContain('quantum');
        expect(s.cores[0].regs).toEqual(sw.restored); // the core now holds P2's context
        for (let i = 0; i < 3; i++)
            tickInPlace(s); // P2 runs its quantum; P1 is loaded again
        const back = s.sched.switches.filter(x => x.to === p1.pid).at(-1);
        expect(back.restored).toEqual(saved);
        expect(back.restoredPc).toBe(3);
        expect(s.cores[0].regs).toEqual(saved);
    });
    it('CONTEXT_SWITCH action preempts and re-dispatches; rejected when nothing else is READY', () => {
        let s = make([W('P1', 0, 9), W('P2', 0, 9)], { algorithm: 'FCFS' });
        tickInPlace(s);
        dispatchInPlace(s, 'CONTEXT_SWITCH');
        expect(s.cores[0].runningPid).toBe(by(s, 'P2').pid);
        s = make([W('Solo', 0, 9)], { algorithm: 'FCFS' });
        tickInPlace(s);
        dispatchInPlace(s, 'CONTEXT_SWITCH');
        expect(s.events.at(-1)?.kind).toBe('REJECTED');
    });
    it('live core count change preserves processes', () => {
        const s = make(Array.from({ length: 4 }, (_, i) => W(`P${i}`, 0, 8)), { algorithm: 'FCFS', cores: 4 });
        tickInPlace(s);
        dispatchInPlace(s, 'SET_CORES', { cores: 1 });
        expect(s.cores).toHaveLength(1);
        expect(s.processes.filter(p => p.pcb.state === 'READY' || p.pcb.state === 'RUNNING')).toHaveLength(4);
        expect(s.sched.ready.length).toBe(3);
        dispatchInPlace(s, 'SET_CORES', { cores: 9 });
        expect(s.cores).toHaveLength(1);
    });
});
describe('process management', () => {
    it('PIDs are unique and monotonic across scenarios', () => {
        const s = runScenario(SCENARIOS.find(x => x.id === 'heavy'));
        for (let i = 0; i < 60; i++)
            tickInPlace(s);
        const pids = s.processes.map(p => p.pid);
        expect(new Set(pids).size).toBe(pids.length);
        expect(pids).toEqual([...pids].sort((a, b) => a - b));
    });
    it('terminate a RUNNING process: core freed, memory released, no more CPU time', () => {
        const s = make([W('A', 0, 10, 3, 3), W('B', 0, 10)], { algorithm: 'FCFS' });
        tickInPlace(s);
        tickInPlace(s);
        const a = by(s, 'A');
        expect(a.state).toBe('RUNNING');
        const cpu = a.cpuTime;
        dispatchInPlace(s, 'TERMINATE_PROCESS', { pid: a.pid });
        expect(a.state).toBe('TERMINATED');
        expect(s.memory.frames.includes(a.pid)).toBe(false);
        expect(s.cores[0].runningPid).toBe(by(s, 'B').pid);
        for (let i = 0; i < 5; i++)
            tickInPlace(s);
        expect(a.cpuTime).toBe(cpu);
        expect(s.sched.ready.includes(a.pid)).toBe(false);
        expect(s.events.filter(e => e.pid === a.pid && e.kind === 'MEM_FREE')).toHaveLength(1);
    });
    it('terminate a READY process removes it from the queue', () => {
        const s = make([W('A', 0, 10), W('B', 0, 10)], { algorithm: 'FCFS' });
        tickInPlace(s);
        dispatchInPlace(s, 'TERMINATE_PROCESS', { pid: by(s, 'B').pid });
        expect(by(s, 'B').state).toBe('TERMINATED');
        expect(s.sched.ready).toHaveLength(0);
    });
    it('suspend then resume: 3 suspended ticks, completion at 9, no CPU while suspended', () => {
        const s = make([W('P', 0, 6)], { algorithm: 'FCFS' });
        tickInPlace(s);
        tickInPlace(s);
        dispatchInPlace(s, 'SUSPEND_PROCESS', { pid: by(s, 'P').pid });
        expect(by(s, 'P').state).toBe('WAITING');
        expect(s.cores[0].runningPid).toBeNull();
        for (let i = 0; i < 3; i++)
            tickInPlace(s);
        expect(by(s, 'P').cpuTime).toBe(2);
        dispatchInPlace(s, 'RESUME_PROCESS', { pid: by(s, 'P').pid });
        runToEnd(s);
        expect(by(s, 'P').completedAt).toBe(9);
        expect(by(s, 'P').suspendedTime).toBe(3);
        expect(by(s, 'P').blockedTime).toBe(0);
    });
    it('block with auto wake-up: blocked time is separate from ready waiting', () => {
        const s = make([W('P', 0, 6)], { algorithm: 'FCFS' });
        tickInPlace(s);
        tickInPlace(s);
        dispatchInPlace(s, 'BLOCK_PROCESS', { pid: by(s, 'P').pid, ticks: 3 });
        runToEnd(s);
        expect(by(s, 'P').blockedTime).toBe(3);
        expect(by(s, 'P').waitTime).toBe(0);
        expect(by(s, 'P').completedAt).toBe(9);
    });
    it('manual unblock works; unblocking a suspended process is rejected', () => {
        const s = make([W('P', 0, 8)], { algorithm: 'FCFS' });
        tickInPlace(s);
        dispatchInPlace(s, 'BLOCK_PROCESS', { pid: by(s, 'P').pid, ticks: 0 });
        expect(by(s, 'P').waitReason).toBe('IO');
        dispatchInPlace(s, 'UNBLOCK_PROCESS', { pid: by(s, 'P').pid });
        expect(by(s, 'P').state).toBe('RUNNING');
        dispatchInPlace(s, 'SUSPEND_PROCESS', { pid: by(s, 'P').pid });
        dispatchInPlace(s, 'UNBLOCK_PROCESS', { pid: by(s, 'P').pid });
        expect(s.events.at(-1)?.kind).toBe('REJECTED');
        expect(by(s, 'P').state).toBe('WAITING');
    });
    it('invalid operations are rejected with a warning and change no process', () => {
        const s = make([W('P', 0, 4)], { algorithm: 'FCFS' });
        runToEnd(s);
        const before = JSON.stringify(s.processes);
        for (const a of ['TERMINATE_PROCESS', 'SUSPEND_PROCESS', 'RESUME_PROCESS', 'FORK_PROCESS']) {
            dispatchInPlace(s, a, { pid: by(s, 'P').pid });
            expect(s.events.at(-1)?.kind).toBe('REJECTED');
        }
        dispatchInPlace(s, 'TERMINATE_PROCESS', { pid: 99999 });
        expect(s.events.at(-1)?.level).toBe('warn');
        expect(JSON.stringify(s.processes)).toBe(before);
    });
    it('illegal state transitions throw; legal table is enforced', () => {
        const s = make([W('P', 0, 4)], { algorithm: 'FCFS' });
        runToEnd(s);
        expect(() => setProcState(s, s.processes[0], 'READY', 'KERNEL', 'x')).toThrow();
        expect(VALID_TRANSITIONS.TERMINATED).toEqual([]);
    });
    it('fork creates a child with the parent PID; killing the parent orphans it (ppid 0)', () => {
        const s = make([W('P', 0, 10)], { algorithm: 'RR', quantum: 5 });
        tickInPlace(s);
        dispatchInPlace(s, 'FORK_PROCESS', { pid: by(s, 'P').pid });
        const child = s.processes[1];
        expect(child.pcb.ppid).toBe(by(s, 'P').pid);
        dispatchInPlace(s, 'TERMINATE_PROCESS', { pid: by(s, 'P').pid });
        expect(child.pcb.ppid).toBe(0);
    });
    it('custom process validation', () => {
        const s = createInitialState(1);
        dispatchInPlace(s, 'CREATE_PROCESS', { spec: { burst: 0 } });
        expect(s.events.at(-1)?.kind).toBe('REJECTED');
        expect(s.processes).toHaveLength(0);
        dispatchInPlace(s, 'CREATE_PROCESS', { spec: { burst: 5, priority: 2, memPages: 3, name: 'mine' } });
        expect(s.processes[0].name).toBe('mine');
        expect(s.processes[0].pcb.priority).toBe(2);
    });
    it('algorithm, quantum, overhead and priority changes are validated and applied immediately', () => {
        const s = make([W('A', 0, 8, 4), W('B', 0, 8, 4)], { algorithm: 'FCFS' });
        tickInPlace(s);
        dispatchInPlace(s, 'SET_ALGORITHM', { algorithm: 'SRTF' });
        expect(s.sched.algorithm).toBe('SRTF');
        dispatchInPlace(s, 'SET_QUANTUM', { quantum: 0 });
        expect(s.events.at(-1)?.kind).toBe('REJECTED');
        dispatchInPlace(s, 'SET_QUANTUM', { quantum: 6 });
        expect(s.sched.quantum).toBe(6);
        dispatchInPlace(s, 'SET_PRIORITY', { pid: by(s, 'B').pid, value: 1 });
        expect(by(s, 'B').priority).toBe(1);
    });
});
describe('statistics, events, determinism', () => {
    it('response time = first dispatch - arrival; per-core utilization is consistent', () => {
        const s = runToEnd(make(classic, { algorithm: 'FCFS' }));
        const m = computeMetrics(s);
        expect(m.procs.map(p => p.response)).toEqual([0, 4, 6, 13]);
        expect(m.cpuUtil).toBe(1);
        expect(m.throughput).toBeCloseTo(4 / 22, 5);
        expect(m.perCore[0].idle).toBe(0);
    });
    it('Gantt segments are contiguous, non-overlapping and match CPU time', () => {
        const s = runScenario(SCENARIOS.find(x => x.id === 'rr'));
        for (let i = 0; i < 40; i++)
            tickInPlace(s);
        for (const c of s.cores) {
            const segs = s.gantt.filter(g => g.core === c.id);
            let t = 0;
            for (const g of segs) {
                expect(g.start).toBe(t);
                expect(g.end).toBeGreaterThan(g.start);
                t = g.end;
            }
            expect(t).toBe(s.clock.tick);
        }
        for (const p of s.processes)
            expect(s.gantt.filter(g => g.kind === 'RUN' && g.pid === p.pid).reduce((a, g) => a + g.end - g.start, 0)).toBe(p.pcb.cpuTime);
    });
    it('event ids are strictly increasing and ticks never go backwards in every preset', () => {
        for (const sc of SCENARIOS) {
            const s = runScenario(sc);
            for (let i = 0; i < 40; i++)
                tickInPlace(s);
            for (let i = 1; i < s.events.length; i++) {
                expect(s.events[i].id).toBeGreaterThan(s.events[i - 1].id);
                expect(s.events[i].tick).toBeGreaterThanOrEqual(s.events[i - 1].tick);
            }
        }
    });
    it('every preset is deterministic and only makes legal transitions', () => {
        for (const sc of SCENARIOS) {
            const run = () => { const s = runScenario(sc, 7); for (let i = 0; i < 50; i++)
                tickInPlace(s); return s; }, a = run(), b = run();
            expect(a).toEqual(b);
            for (const e of a.events.filter(x => x.kind === 'STATE'))
                expect(VALID_TRANSITIONS[e.data.from]).toContain(e.data.to);
        }
    });
    it('memory is released for every terminated process in every preset', () => {
        for (const sc of SCENARIOS) {
            const s = runScenario(sc);
            for (let i = 0; i < 200; i++)
                tickInPlace(s);
            for (const p of s.processes)
                if (p.pcb.state === 'TERMINATED')
                    expect(s.memory.frames.includes(p.pid)).toBe(false);
        }
    });
    it('pause freezes, step advances exactly one tick, reset reproduces the initial state', () => {
        const s0 = runScenario(SCENARIOS.find(x => x.id === 'multi'));
        const paused = setRunning(s0, false), t = paused.clock.tick;
        expect(tick(paused).clock.tick).toBe(t + 1);
        expect(paused.clock.tick).toBe(t);
        expect(createInitialState(5, 4, { algorithm: 'SJF' })).toEqual(createInitialState(5, 4, { algorithm: 'SJF' }));
    });
    it('comparison runs on isolated copies and leaves the live state untouched', () => {
        const s = runToEnd(make(classic, { algorithm: 'FCFS' }));
        const before = JSON.stringify(s);
        const rows = compareAlgorithms(s, 1);
        expect(JSON.stringify(s)).toBe(before);
        expect(rows.find(r => r.algorithm === 'FCFS').avgWait).toBe(5.75);
        expect(rows.find(r => r.algorithm === 'SJF').avgWait).toBe(21 / 4);
        expect(rows.find(r => r.algorithm === 'SRTF').avgWait).toBe(5);
        expect(rows.every(r => r.finished)).toBe(true);
        const cores = compareCores(s);
        expect(cores[1].avgWait).toBeLessThan(cores[0].avgWait);
    });
});
describe('virtual instruction set', () => {
    it('is deterministic, ends in HALT and executes without eval', () => {
        expect(decode(100, 3, 9)).toEqual(decode(100, 3, 9));
        expect(decode(100, 8, 9).op).toBe('HALT');
        expect(decode(100, 0, 9).op).toBe('LOAD');
        const r = freshRegisters();
        for (let i = 0; i < 9; i++)
            execute(r, decode(100, i, 9));
        expect(Object.keys(r)).toEqual(['r0', 'r1', 'r2', 'r3', 'sp']);
    });
    it('pc advances one instruction per tick and burst is consumed exactly', () => {
        const s = make([W('P', 0, 7)], { algorithm: 'FCFS' });
        for (let i = 0; i < 4; i++)
            tickInPlace(s);
        expect(by(s, 'P').pc).toBe(4);
        expect(by(s, 'P').burstRemaining).toBe(3);
        expect(by(s, 'P').pc + by(s, 'P').burstRemaining).toBe(7);
    });
});
