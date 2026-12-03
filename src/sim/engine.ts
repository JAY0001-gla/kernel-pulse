import { newExtra } from './systemTypes';
import type { ActionParams, ActionType, Algorithm, SimulationScenario, VirtualSystemState } from './types';
import { emit, listModules, moduleFor } from './kernelApi';
import './modules';
import { newCore } from './process/cpu';
import { PRESETS } from './process/scenarios';
import { loadWorkload } from './process/workload';

export const SCENARIOS: SimulationScenario[] = [
  { id: 'lifecycle', name: 'Single process lifecycle', description: 'One process from request to memory release.', actions: ['START_PROCESS'] },
  { id: 'two', name: 'Two processes, two cores', description: 'Two processes run side by side on both cores.', actions: ['START_PROCESS', 'START_PROCESS'] },
  ...PRESETS,
];

export interface InitOptions { algorithm?: Algorithm; quantum?: number; ctxOverhead?: number; aging?: number }
export function createInitialState(seed = 42, coreCount = 2, o: InitOptions = {}): VirtualSystemState {
  const s: VirtualSystemState = {
    ext: newExtra(),
    clock: { tick: 0, running: false, speed: 1, rng: seed >>> 0 },
    processes: [], cores: Array.from({ length: coreCount }, (_, id) => newCore(id)),
    memory: { totalFrames: 64, frames: Array(64).fill(null), pageFaults: 0 },
    resources: [{ id: 'R1', name: 'Disk', heldBy: null, waiting: [] }, { id: 'R2', name: 'Printer', heldBy: null, waiting: [] }],
    events: [], pending: [], nextPid: 100, nextEventId: 1, booted: true,
    sched: { algorithm: o.algorithm ?? 'RR', quantum: o.quantum ?? 4, ctxOverhead: o.ctxOverhead ?? 0, aging: o.aging ?? 0, ready: [], seq: 0, decisions: [], switches: [], unitBusy: 0, nextSwitchId: 1 },
    gantt: [], history: [], arrivals: [], script: [],
  };
  emit(s, 'KERNEL', 'BOOT', 'Kernel booted (virtual clock t=0)');
  emit(s, 'MEMORY', 'BOOT', `Physical memory initialised: ${s.memory.totalFrames} frames`);
  emit(s, 'SCHEDULER', 'BOOT', `Scheduler online with ${s.cores.length} cores (${s.sched.algorithm}, quantum ${s.sched.quantum})`);
  return s;
}

/** Mutating tick. Used internally and by isolated comparison runs. One tick = one documented unit of simulation (see SIMULATION_MODEL.md). */
export function tickInPlace(s: VirtualSystemState): VirtualSystemState {
  s.clock.tick++;
  if (s.ext.power !== 'ON') { listModules().find(m=>m.id==='kernel')?.onTick?.(s); return s; }
  for (const m of listModules()) if (m.status === 'implemented') m.onTick?.(s);
  return s;
}
/** Advance exactly one tick, unconditionally. Modules run in tickOrder. */
export function tick(prev: VirtualSystemState): VirtualSystemState { return tickInPlace(structuredClone(prev)); }

/** Timer entry point: only advances while the clock is running. */
export const advance = (s: VirtualSystemState) => (s.clock.running ? tick(s) : s);

export function setRunning(prev: VirtualSystemState, running: boolean): VirtualSystemState {
  if (prev.clock.running === running) return prev;
  const s = structuredClone(prev);
  s.clock.running = running;
  emit(s, 'KERNEL', 'CLOCK', running ? 'Simulation resumed' : 'Simulation paused');
  return s;
}
export function setSpeed(prev: VirtualSystemState, speed: number): VirtualSystemState {
  return { ...prev, clock: { ...prev.clock, speed } };
}

export const settle = (s: VirtualSystemState) => { if(s.ext.power!=='ON')return; for (const m of listModules()) if (m.status === 'implemented') m.onSettle?.(s); };

export function dispatchInPlace(s: VirtualSystemState, action: ActionType, params?: ActionParams) {
  if (s.ext.power !== 'ON' && action !== 'BOOT' && action !== 'SHUTDOWN') { emit(s,'KERNEL','REJECTED','Power on the virtual computer first',{level:'warn'}); return s; }
  const m = moduleFor(action);
  if (m && m.status === 'implemented' && m.onAction) {
    try { m.onAction(s, action, params); settle(s); }
    catch (e) { emit(s, 'KERNEL', 'REJECTED', `${action} failed: ${(e as Error).message}`, { level: 'error' }); }
  } else emit(s, m?.subsystem ?? 'KERNEL', 'NOT_IMPLEMENTED', `${action} is planned, not implemented (owner: ${m?.owner ?? 'unassigned'})`, { level: 'warn' });
  return s;
}
export function dispatch(prev: VirtualSystemState, action: ActionType, params?: ActionParams): VirtualSystemState {
  return dispatchInPlace(structuredClone(prev), action, params);
}

/** Replace the workload of a fresh system with a scenario preset (arrivals, scripted steps and scheduler configuration). */
export function runScenario(sc: SimulationScenario, seed = 42, cores = 2, o: InitOptions = {}): VirtualSystemState {
  const s = createInitialState(seed, sc.setup?.cores ?? cores, o);
  if (sc.setup) { loadWorkload(s, sc.setup); settle(s); }
  for (const a of sc.actions) dispatchInPlace(s, a);
  return setRunning(s, true);
}
/** Custom workload (scenario J): same path as presets. */
export function runCustom(processes: NonNullable<SimulationScenario['setup']>['processes'], seed: number, cores: number, o: InitOptions): VirtualSystemState {
  return runScenario({ id: 'custom', name: 'Custom workload', description: '', actions: [], setup: { processes, cores, ...o } }, seed, cores, o);
}
