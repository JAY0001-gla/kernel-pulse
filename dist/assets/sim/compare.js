import { createInitialState, settle, tickInPlace } from './engine.js';
import { loadWorkload } from './process/workload.js';
import { computeMetrics } from './metrics.js';
import { ALGORITHMS } from './process/scheduler.js';
export function workloadOf(s) {
    const ps = s.processes.filter(p => p.pcb.arrival >= 0 && p.pcb.exit !== 'alloc-failed');
    const base = ps.length ? Math.min(...ps.map(p => p.pcb.arrival)) : 0;
    return ps.map(p => ({ name: `P${p.pid}`, arrival: p.pcb.arrival - base, burst: p.pcb.burst, priority: p.pcb.priority, memPages: 1 }));
}
export function simulateWorkload(s, algorithm, cores, label = '') {
    const w = workloadOf(s), c = createInitialState(s.clock.rng, cores, { algorithm, quantum: s.sched.quantum, ctxOverhead: s.sched.ctxOverhead, aging: s.sched.aging });
    c.memory = { totalFrames: 4096, frames: Array(4096).fill(null), pageFaults: 0 };
    loadWorkload(c, { processes: w });
    settle(c);
    const limit = 3000;
    let guard = 0;
    while (guard++ < limit && (c.arrivals.length || c.processes.some(p => p.pcb.state !== 'TERMINATED') || c.processes.length < w.length))
        tickInPlace(c);
    const m = computeMetrics(c);
    return { label: label || algorithm, algorithm, cores, avgWait: m.avgWaiting, avgTurn: m.avgTurnaround, avgResp: m.avgResponse, util: m.cpuUtil, throughput: m.throughput, ctx: m.ctxSwitches, makespan: c.clock.tick, finished: guard <= limit };
}
export const compareAlgorithms = (s, cores = s.cores.length) => ALGORITHMS.map(a => simulateWorkload(s, a.id, cores, a.name));
export const compareCores = (s, counts = [1, 2, 4, 8]) => counts.map(n => simulateWorkload(s, s.sched.algorithm, n, `${n} core${n === 1 ? '' : 's'}`));
