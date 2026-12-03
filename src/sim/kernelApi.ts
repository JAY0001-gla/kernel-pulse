// Helpers and module registry shared by the engine and all modules. Modules import ONLY from here and types.ts.
import type { ActionType, ProcState, Process, SimModule, Subsystem, SystemEvent, VirtualSystemState } from './types';

const MODULES = new Map<string, SimModule>();
/** Registering an id that already exists replaces it (e.g. Claude 2 replaces the planned 'scheduler'). */
export const registerModule = (m: SimModule) => { MODULES.set(m.id, m); };
export const listModules = () => [...MODULES.values()].sort((a, b) => a.tickOrder - b.tickOrder);
export const moduleFor = (a: ActionType) => listModules().find(m => m.handles.includes(a));
export const isImplemented = (a: ActionType) => moduleFor(a)?.status === 'implemented';

// Deterministic PRNG (mulberry32); state lives in clock.rng so runs are reproducible.
export function rand(s: VirtualSystemState): number {
  let t = (s.clock.rng = (s.clock.rng + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function emit(s: VirtualSystemState, subsystem: Subsystem, kind: string, message: string,
  o: { pid?: number; level?: SystemEvent['level']; data?: SystemEvent['data'] } = {}) {
  s.events.push({ id: s.nextEventId++, tick: s.clock.tick, subsystem, kind, message, level: o.level ?? 'info', pid: o.pid, data: o.data });
  if (s.events.length > 400) s.events.shift();
}

export const findProc = (s: VirtualSystemState, pid: number): Process | undefined => s.processes.find(p => p.pid === pid);

export const VALID_TRANSITIONS: Record<ProcState, ProcState[]> = {
  NEW: ['READY', 'TERMINATED'], READY: ['RUNNING', 'WAITING', 'TERMINATED'],
  RUNNING: ['READY', 'WAITING', 'TERMINATED'], WAITING: ['READY', 'TERMINATED'], TERMINATED: [],
};

/** The only sanctioned way to change a process state. Throws on illegal transitions and emits a STATE event. */
export function setProcState(s: VirtualSystemState, p: Process, next: ProcState, subsystem: Subsystem, message: string, extra: Record<string, string | number> = {}) {
  const from = p.pcb.state;
  if (!VALID_TRANSITIONS[from].includes(next)) throw new Error(`Illegal transition ${from} -> ${next} for PID ${p.pid}`);
  p.pcb.state = next;
  emit(s, subsystem, 'STATE', message, { pid: p.pid, data: { from, to: next, ...extra } });
}
