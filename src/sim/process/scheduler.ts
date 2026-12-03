// CPU SCHEDULER (owner: Claude 2). Real, deterministic policies over one shared ready queue and N cores.
// Time model (documented in SIMULATION_MODEL.md): tick() = t++, then
//   A) executeUnit: every core executes the unit [t-1,t) that was decided at t-1; completions get completedAt = t
//   B) arrivals / scripted steps / wake-ups due at t join READY
//   C) schedule(): quantum expiry -> fill idle cores -> policy preemption. Decisions made at t govern [t, t+1).
import type { Algorithm, CPUCore, Decision, Process, VirtualSystemState } from '../types';
import { emit, findProc, setProcState } from '../kernelApi';
import { saveContext, touch, newCore } from './cpu';
import { enqueue, reject } from './processApi';

export const ALGORITHMS: { id: Algorithm; name: string; preemptive: boolean; rule: string }[] = [
  { id: 'FCFS', name: 'FCFS', preemptive: false, rule: 'First come, first served: earliest entry into the ready queue runs first.' },
  { id: 'SJF', name: 'SJF', preemptive: false, rule: 'Shortest job first: smallest total CPU burst runs next; never interrupts a running process.' },
  { id: 'SRTF', name: 'SRTF', preemptive: true, rule: 'Shortest remaining time first: preempts when a ready process has less work left than the running one.' },
  { id: 'PRIORITY_NP', name: 'Priority (non-preemptive)', preemptive: false, rule: 'Most urgent priority (lowest number) runs next; a running process is never interrupted.' },
  { id: 'PRIORITY_P', name: 'Priority (preemptive)', preemptive: true, rule: 'Most urgent priority runs; a more urgent arrival preempts immediately.' },
  { id: 'RR', name: 'Round Robin', preemptive: true, rule: 'FIFO queue; each process runs at most one time quantum, then goes to the tail.' },
  { id: 'MLQ', name: 'Multilevel Queue', preemptive: true, rule: 'Fixed queues by priority: Q0 (1-2) RR q, Q1 (3-4) RR 2q, Q2 (5+) FCFS. Higher queue always wins.' },
  { id: 'MLFQ', name: 'Multilevel Feedback', preemptive: true, rule: 'Three levels (RR q, 2q, 4q). New processes start at level 0; using a full quantum demotes a process.' },
];
export const algoName = (a: Algorithm) => ALGORITHMS.find(x => x.id === a)!.name;
export const MLFQ_LEVELS = 3;
const mlqLevel = (p: Process) => (p.pcb.priority <= 2 ? 0 : p.pcb.priority <= 4 ? 1 : 2);
const level = (s: VirtualSystemState, p: Process) => (s.sched.algorithm === 'MLFQ' ? p.pcb.level : mlqLevel(p));

/** Priority used for ordering a READY process, after optional aging. Lower = more urgent. */
export function effPriority(s: VirtualSystemState, p: Process): number {
  const a = s.sched.aging;
  if (!a || p.pcb.state !== 'READY' || p.pcb.readySince < 0) return p.pcb.priority;
  return Math.max(1, p.pcb.priority - Math.floor((s.clock.tick - p.pcb.readySince) / a));
}
/** Sort key (lexicographic, ascending = picked first) for a READY process under the current algorithm. */
export function sortKey(s: VirtualSystemState, p: Process): number[] {
  const { arrival, pid } = { arrival: p.pcb.arrival, pid: p.pid };
  switch (s.sched.algorithm) {
    case 'SJF': return [p.pcb.burst, arrival, pid];
    case 'SRTF': return [p.pcb.burstRemaining, arrival, pid];
    case 'PRIORITY_NP': case 'PRIORITY_P': return [effPriority(s, p), arrival, pid];
    case 'MLQ': case 'MLFQ': return [level(s, p), p.pcb.readySeq, pid];
    default: return [p.pcb.readySeq, pid];
  }
}
const cmp = (a: number[], b: number[]) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };
const readyProcs = (s: VirtualSystemState) => s.sched.ready.map(pid => findProc(s, pid)!).filter(p => p && p.pcb.state === 'READY');
/** Ready queue in the order the scheduler would pick from it. */
export function orderedReady(s: VirtualSystemState): Process[] { return readyProcs(s).sort((a, b) => cmp(sortKey(s, a), sortKey(s, b))); }

export function quantumFor(s: VirtualSystemState, p: Process): number {
  const q = s.sched.quantum;
  switch (s.sched.algorithm) {
    case 'RR': return q;
    case 'MLQ': { const l = mlqLevel(p); return l === 0 ? q : l === 1 ? q * 2 : Infinity; }
    case 'MLFQ': return q * 2 ** p.pcb.level;
    default: return Infinity;
  }
}
/** Why is `p` the pick? Phrased with the real rule and real numbers. */
export function whyPicked(s: VirtualSystemState, p: Process, pool: Process[]): string {
  const n = pool.length;
  if (n <= 1) return `PID ${p.pid} was the only eligible process.`;
  switch (s.sched.algorithm) {
    case 'FCFS': return `FCFS: PID ${p.pid} entered the ready queue first (${n} waiting).`;
    case 'SJF': return `SJF: PID ${p.pid} has the shortest total burst (${p.pcb.burst}) of ${n} ready.`;
    case 'SRTF': return `SRTF: PID ${p.pid} has the shortest remaining time (${p.pcb.burstRemaining}) of ${n} ready.`;
    case 'PRIORITY_NP': case 'PRIORITY_P': { const e = effPriority(s, p); return `Priority: PID ${p.pid} is the most urgent (priority ${e}${e !== p.pcb.priority ? `, aged from ${p.pcb.priority}` : ''}) of ${n} ready.`; }
    case 'RR': return `Round Robin: PID ${p.pid} is at the head of the FIFO queue (${n} waiting).`;
    case 'MLQ': return `MLQ: queue Q${mlqLevel(p)} is the highest non-empty queue; PID ${p.pid} is first in it.`;
    case 'MLFQ': return `MLFQ: level ${p.pcb.level} is the highest non-empty level; PID ${p.pid} is first in it.`;
  }
}

function logDecision(s: VirtualSystemState, d: Decision) { s.sched.decisions.push(d); if (s.sched.decisions.length > 24) s.sched.decisions.shift(); }
const takeFromReady = (s: VirtualSystemState, pid: number) => { s.sched.ready = s.sched.ready.filter(x => x !== pid); };

/** Loads `p` onto `core`: RESTORE half of the context switch, then READY -> RUNNING. */
export function dispatchTo(s: VirtualSystemState, core: CPUCore, p: Process, why: string, ctxReason: string) {
  // ctxReason may be refined below from the context that was just saved on this core

  const pool = readyProcs(s), queue = pool.map(x => x.pid);
  takeFromReady(s, p.pid);
  const switching = core.lastPid !== p.pid, overhead = switching ? s.sched.ctxOverhead : 0;
  emit(s, 'SCHEDULER', 'DISPATCH', `Scheduler selects PID ${p.pid} for core ${core.id}`, { pid: p.pid, data: { core: core.id, algo: s.sched.algorithm, reason: why } });
  logDecision(s, { tick: s.clock.tick, core: core.id, pid: p.pid, algo: s.sched.algorithm, reason: why, queue });
  const savedRegs = { ...p.pcb.registers };
  core.regs = { ...savedRegs }; core.runningPid = p.pid; core.sliceUsed = 0; core.utilization = 1;
  core.phase = overhead > 0 ? 'SWITCH' : 'RUN'; core.ctxLeft = overhead; core.ir = overhead > 0 ? 'context switch' : ''; core.changed = [];
  p.pcb.runPriority = effPriority(s, p); p.pcb.core = core.id; p.pcb.lastCore = core.id; p.pcb.switchIns++; touch(s, p, 'core'); touch(s, p, 'registers');
  if (p.pcb.firstRun < 0) p.pcb.firstRun = s.clock.tick;
  setProcState(s, p, 'RUNNING', 'CPU', `PID ${p.pid} READY -> RUNNING on core ${core.id}`, { core: core.id, reason: why }); touch(s, p, 'state');
  if (switching) {
    core.ctxCount++;
    const from = core.lastPid ?? -1, id = s.sched.nextSwitchId++, prev = from >= 0 ? findProc(s, from) : undefined;
    if (prev?.pcb.saved && prev.pcb.saved.tick === s.clock.tick && prev.pcb.saved.core === core.id && ctxReason === 'core became free') ctxReason = prev.pcb.saved.reason;
    emit(s, 'CPU', 'CTX_SWITCH', `Core ${core.id}: context ${from < 0 ? 'idle' : `PID ${from}`} -> PID ${p.pid} (${overhead} tick${overhead === 1 ? '' : 's'} overhead)`,
      { data: { core: core.id, from, to: p.pid, overhead, reason: ctxReason, pc: p.pcb.pc } });
    s.sched.switches.push({ id, tick: s.clock.tick, core: core.id, from, to: p.pid, reason: ctxReason, overhead, savedPc: from >= 0 ? (findProc(s, from)?.pcb.saved?.pc ?? 0) : 0,
      restoredPc: p.pcb.pc, saved: from >= 0 ? { ...(findProc(s, from)?.pcb.registers ?? {}) } : {}, restored: savedRegs });
    if (s.sched.switches.length > 24) s.sched.switches.shift();
  }
  emit(s, 'CPU', 'EXEC', `Core ${core.id} executing PID ${p.pid} (burst ${p.pcb.burstRemaining})`, { pid: p.pid, data: { core: core.id } });
}

/** SAVE half of a switch: running process returns to the ready queue. */
export function preempt(s: VirtualSystemState, core: CPUCore, p: Process, reason: string) {
  emit(s, 'SCHEDULER', 'PREEMPT', `PID ${p.pid} preempted on core ${core.id}: ${reason}`, { pid: p.pid, data: { core: core.id, reason } });
  saveContext(s, core, p, reason); p.pcb.preemptions++;
  setProcState(s, p, 'READY', 'SCHEDULER', `PID ${p.pid} RUNNING -> READY (${reason})`, { core: core.id, reason }); touch(s, p, 'state');
  enqueue(s, p);
}
function better(s: VirtualSystemState, cand: Process, run: Process): string | null {
  switch (s.sched.algorithm) {
    case 'SRTF': return cand.pcb.burstRemaining < run.pcb.burstRemaining ? `SRTF: PID ${cand.pid} needs ${cand.pcb.burstRemaining} < PID ${run.pid}'s ${run.pcb.burstRemaining} remaining` : null;
    case 'PRIORITY_P': { const e = effPriority(s, cand); return e < run.pcb.runPriority ? `higher priority: PID ${cand.pid} (${e}) beats PID ${run.pid} (${run.pcb.runPriority})` : null; }
    case 'MLQ': case 'MLFQ': return level(s, cand) < level(s, run) ? `higher queue: PID ${cand.pid} is in Q${level(s, cand)}, PID ${run.pid} in Q${level(s, run)}` : null;
    default: return null;
  }
}
const runKey = (s: VirtualSystemState, p: Process) => s.sched.algorithm === 'SRTF' ? p.pcb.burstRemaining : s.sched.algorithm === 'PRIORITY_P' ? p.pcb.runPriority : level(s, p);

/** Make all scheduling decisions for the current tick. Idempotent: calling it twice in a tick changes nothing the second time. */
export function schedule(s: VirtualSystemState) {
  s.sched.ready = s.sched.ready.filter(pid => findProc(s, pid)?.pcb.state === 'READY');
  const algo = s.sched.algorithm;
  // 1) quantum expiry (RR / MLQ / MLFQ)
  for (const core of s.cores) {
    const p = core.phase === 'RUN' && core.runningPid !== null ? findProc(s, core.runningPid) : undefined;
    if (!p || core.sliceUsed < quantumFor(s, p)) continue;
    const others = readyProcs(s);
    if (algo === 'MLFQ' && p.pcb.level < MLFQ_LEVELS - 1) { p.pcb.level++; touch(s, p, 'level'); }
    const expire = others.length > 0 && (algo === 'RR' || (algo === 'MLQ' ? Math.min(...others.map(o => mlqLevel(o))) <= mlqLevel(p) : Math.min(...others.map(o => o.pcb.level)) <= p.pcb.level));
    if (expire) preempt(s, core, p, `time quantum expired after ${core.sliceUsed} tick${core.sliceUsed === 1 ? '' : 's'}`);
    else core.sliceUsed = 0;
  }
  // 2) fill idle cores in ascending core id
  for (const core of s.cores) {
    if (core.phase !== 'IDLE' || core.runningPid !== null) continue;
    const pool = orderedReady(s); if (!pool.length) break;
    dispatchTo(s, core, pool[0], whyPicked(s, pool[0], pool), core.lastPid === null ? 'core was idle' : 'core became free');
  }
  // 3) preemption by policy: the best waiting process may displace the worst running one
  if (ALGORITHMS.find(a => a.id === algo)!.preemptive && algo !== 'RR') {
    for (let guard = 0; guard < s.cores.length; guard++) {
      const pool = orderedReady(s); if (!pool.length) break;
      const best = pool[0];
      let victim: CPUCore | undefined, vp: Process | undefined, why: string | null = null;
      for (const c of s.cores) {
        const rp = c.phase === 'RUN' && c.runningPid !== null ? findProc(s, c.runningPid) : undefined;
        if (!rp || !better(s, best, rp)) continue;
        if (!vp || runKey(s, rp) >= runKey(s, vp)) { victim = c; vp = rp; }
      }
      if (!victim || !vp) break;
      why = better(s, best, vp)!;
      preempt(s, victim, vp, why);
      dispatchTo(s, victim, best, whyPicked(s, best, pool) + ` Preempted PID ${vp.pid}.`, `preemption (${why})`);
    }
  }
  // 4) report idle cores once per idle period
  for (const c of s.cores) {
    if (c.phase !== 'IDLE' || (s.clock.tick === 0 && c.lastPid === null)) continue;
    let last; for (let i = s.events.length - 1; i >= 0; i--) if (s.events[i].data?.core === c.id) { last = s.events[i]; break; }
    if (last?.kind === 'CORE_IDLE') continue;
    const blocked = s.processes.filter(p => p.pcb.state === 'WAITING').length;
    emit(s, 'SCHEDULER', 'CORE_IDLE', `Core ${c.id} is idle: no eligible process in the ready queue${blocked ? ` (${blocked} blocked or suspended)` : ''}`, { data: { core: c.id } });
  }
}

export function sample(s: VirtualSystemState) {
  s.history.push({ t: s.clock.tick, util: s.cores.length ? s.sched.unitBusy / s.cores.length : 0, queue: s.sched.ready.length, done: s.processes.filter(p => p.pcb.exit === 'completed').length,
    ctx: s.cores.reduce((a, c) => a + c.ctxCount, 0), running: s.cores.filter(c => c.runningPid !== null).length, blocked: s.processes.filter(p => p.pcb.state === 'WAITING').length });
  if (s.history.length > 240) s.history.shift();
}

// ---- configuration (all apply immediately; the ready queue is a flat list so no state needs migrating) ----
export function setAlgorithm(s: VirtualSystemState, a: Algorithm | undefined): boolean {
  if (!a || !ALGORITHMS.some(x => x.id === a)) return reject(s, 'Unknown scheduling algorithm');
  const old = s.sched.algorithm; s.sched.algorithm = a;
  for (const p of s.processes) if (p.pcb.state !== 'TERMINATED') { p.pcb.level = 0; }
  for (const c of s.cores) c.sliceUsed = 0;
  emit(s, 'SCHEDULER', 'CONFIG', `Scheduling algorithm ${algoName(old)} -> ${algoName(a)} (applies to the next decision; running processes keep their cores)`, { data: { algorithm: a } });
  return true;
}
export function setQuantum(s: VirtualSystemState, q: number | undefined): boolean {
  if (q === undefined || !Number.isInteger(q) || q < 1 || q > 20) return reject(s, 'Time quantum must be a whole number from 1 to 20');
  s.sched.quantum = q; emit(s, 'SCHEDULER', 'CONFIG', `Time quantum set to ${q} tick${q === 1 ? '' : 's'}`, { data: { quantum: q } }); return true;
}
export function setCtxOverhead(s: VirtualSystemState, n: number | undefined): boolean {
  if (n === undefined || !Number.isInteger(n) || n < 0 || n > 5) return reject(s, 'Context-switch overhead must be 0 to 5 ticks');
  s.sched.ctxOverhead = n; emit(s, 'SCHEDULER', 'CONFIG', `Context-switch overhead set to ${n} tick${n === 1 ? '' : 's'}`, { data: { overhead: n } }); return true;
}
export function setAging(s: VirtualSystemState, n: number | undefined): boolean {
  if (n === undefined || !Number.isInteger(n) || n < 0 || n > 50) return reject(s, 'Aging interval must be 0 (off) to 50 ticks');
  s.sched.aging = n; emit(s, 'SCHEDULER', 'CONFIG', n ? `Priority aging on: +1 urgency every ${n} ticks in READY` : 'Priority aging off', { data: { aging: n } }); return true;
}
export function setCoreCount(s: VirtualSystemState, n: number | undefined): boolean {
  if (n === undefined || !Number.isInteger(n) || n < 1 || n > 8) return reject(s, 'Core count must be 1 to 8');
  if (n === s.cores.length) return true;
  const old = s.cores.length;
  if (n > old) for (let i = old; i < n; i++) s.cores.push(newCore(i));
  else {
    for (const c of s.cores.slice(n)) { const p = c.runningPid !== null ? findProc(s, c.runningPid) : undefined; if (p) preempt(s, c, p, `core ${c.id} taken offline`); }
    s.cores.splice(n);
  }
  emit(s, 'SCHEDULER', 'CONFIG', `CPU cores ${old} -> ${n}`, { data: { cores: n } });
  return true;
}
/** Manual CONTEXT_SWITCH: preempt the process on `core` (default: lowest busy core) and let the policy choose again. */
export function forceSwitch(s: VirtualSystemState, core?: number): boolean {
  const c = core !== undefined ? s.cores[core] : s.cores.find(x => x.phase === 'RUN');
  const p = c && c.phase === 'RUN' && c.runningPid !== null ? findProc(s, c.runningPid) : undefined;
  if (!c || !p) return reject(s, 'No process is executing on that core, so there is no context to switch away from');
  if (!readyProcs(s).length) return reject(s, `Nothing else is READY: switching PID ${p.pid} out would just reload it`);
  preempt(s, c, p, 'context switch requested by user');
  const pool = orderedReady(s);
  dispatchTo(s, c, pool[0], whyPicked(s, pool[0], pool), 'requested by user');
  return true;
}
