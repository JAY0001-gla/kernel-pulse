// Pure scheduling metrics derived ONLY from simulation state (PCB counters, core counters, recorded history). No estimates.
// Windows: every counter runs from process creation/arrival (processes) or core creation (cores) to the current tick.
import type { VirtualSystemState } from './types';

export interface ProcMetric {
  pid: number; name: string; state: string; exit: string | null; arrival: number; burst: number; cpu: number;
  completion: number;     // tick of termination, -1 while alive
  turnaround: number;     // completion - arrival (or now - arrival while alive)
  waiting: number;        // ticks spent in the READY queue (blocked and suspended time are NOT included)
  response: number;       // first dispatch - arrival, -1 if it never ran
  blocked: number; suspended: number; overhead: number; switchIns: number; preemptions: number;
}
export interface CoreMetric { id: number; util: number; useful: number; idle: number; overhead: number; switches: number }
export interface Metrics {
  window: number; procs: ProcMetric[]; completed: number;
  avgWaiting: number; avgTurnaround: number; avgResponse: number;   // over processes that finished normally (exit = completed)
  cpuUtil: number;        // non-idle core ticks / total core ticks (includes switch overhead)
  usefulUtil: number;     // instruction-executing core ticks / total core ticks
  throughput: number;     // completed processes per tick
  ctxSwitches: number; idleTicks: number; overheadTicks: number; readyLen: number; perCore: CoreMetric[];
}
const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

export function computeMetrics(s: VirtualSystemState): Metrics {
  const now = s.clock.tick;
  const procs: ProcMetric[] = s.processes.filter(p => p.pcb.arrival >= 0).map(p => {
    const b = p.pcb, end = b.completedAt >= 0 ? b.completedAt : now;
    return { pid: p.pid, name: p.name, state: b.state, exit: b.exit, arrival: b.arrival, burst: b.burst, cpu: b.cpuTime, completion: b.completedAt, turnaround: end - b.arrival,
      waiting: b.waitTime, response: b.firstRun >= 0 ? b.firstRun - b.arrival : -1, blocked: b.blockedTime, suspended: b.suspendedTime, overhead: b.ctxTime, switchIns: b.switchIns, preemptions: b.preemptions };
  });
  const done = procs.filter(p => p.exit === 'completed');
  const perCore = s.cores.map(c => { const tot = c.busyTicks + c.idleTicks + c.ctxTicks; return { id: c.id, util: tot ? (c.busyTicks + c.ctxTicks) / tot : 0, useful: tot ? c.busyTicks / tot : 0, idle: c.idleTicks, overhead: c.ctxTicks, switches: c.ctxCount }; });
  const tot = s.cores.reduce((a, c) => a + c.busyTicks + c.idleTicks + c.ctxTicks, 0), busy = s.cores.reduce((a, c) => a + c.busyTicks, 0), ctx = s.cores.reduce((a, c) => a + c.ctxTicks, 0);
  return {
    window: now, procs, completed: done.length, avgWaiting: avg(done.map(p => p.waiting)), avgTurnaround: avg(done.map(p => p.turnaround)), avgResponse: avg(done.filter(p => p.response >= 0).map(p => p.response)),
    cpuUtil: tot ? (busy + ctx) / tot : 0, usefulUtil: tot ? busy / tot : 0, throughput: now ? done.length / now : 0,
    ctxSwitches: s.cores.reduce((a, c) => a + c.ctxCount, 0), idleTicks: s.cores.reduce((a, c) => a + c.idleTicks, 0), overheadTicks: ctx, readyLen: s.sched.ready.length, perCore,
  };
}
