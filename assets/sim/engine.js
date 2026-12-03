import { newExtra } from './systemTypes.js';
import { emit, listModules, moduleFor } from './kernelApi.js';
import './modules/index.js';
import { newCore } from './process/cpu.js';
import { PRESETS } from './process/scenarios.js';
import { loadWorkload } from './process/workload.js';
export const SCENARIOS = [
    { id: 'lifecycle', name: 'Single process lifecycle', description: 'One process from request to memory release.', actions: ['START_PROCESS'] },
    { id: 'two', name: 'Two processes, two cores', description: 'Two processes run side by side on both cores.', actions: ['START_PROCESS', 'START_PROCESS'] },
    ...PRESETS,
];
export function createInitialState(seed = 42, coreCount = 2, o = {}) {
    const s = {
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
export function tickInPlace(s) {
    s.clock.tick++;
    if (s.ext.power !== 'ON') {
        listModules().find(m => m.id === 'kernel')?.onTick?.(s);
        return s;
    }
    for (const m of listModules())
        if (m.status === 'implemented')
            m.onTick?.(s);
    return s;
}
/** Advance exactly one tick, unconditionally. Modules run in tickOrder. */
export function tick(prev) { return tickInPlace(structuredClone(prev)); }
/** Timer entry point: only advances while the clock is running. */
export const advance = (s) => (s.clock.running ? tick(s) : s);
export function setRunning(prev, running) {
    if (prev.clock.running === running)
        return prev;
    const s = structuredClone(prev);
    s.clock.running = running;
    emit(s, 'KERNEL', 'CLOCK', running ? 'Simulation resumed' : 'Simulation paused');
    return s;
}
export function setSpeed(prev, speed) {
    return { ...prev, clock: { ...prev.clock, speed } };
}
export const settle = (s) => { if (s.ext.power !== 'ON')
    return; for (const m of listModules())
    if (m.status === 'implemented')
        m.onSettle?.(s); };
export function dispatchInPlace(s, action, params) {
    if (s.ext.power !== 'ON' && action !== 'BOOT' && action !== 'SHUTDOWN') {
        emit(s, 'KERNEL', 'REJECTED', 'Power on the virtual computer first', { level: 'warn' });
        return s;
    }
    const m = moduleFor(action);
    if (m && m.status === 'implemented' && m.onAction) {
        try {
            m.onAction(s, action, params);
            settle(s);
        }
        catch (e) {
            emit(s, 'KERNEL', 'REJECTED', `${action} failed: ${e.message}`, { level: 'error' });
        }
    }
    else
        emit(s, m?.subsystem ?? 'KERNEL', 'NOT_IMPLEMENTED', `${action} is planned, not implemented (owner: ${m?.owner ?? 'unassigned'})`, { level: 'warn' });
    return s;
}
export function dispatch(prev, action, params) {
    return dispatchInPlace(structuredClone(prev), action, params);
}
/** Replace the workload of a fresh system with a scenario preset (arrivals, scripted steps and scheduler configuration). */
export function runScenario(sc, seed = 42, cores = 2, o = {}) {
    const s = createInitialState(seed, sc.setup?.cores ?? cores, o);
    if (sc.setup) {
        loadWorkload(s, sc.setup);
        settle(s);
    }
    for (const a of sc.actions)
        dispatchInPlace(s, a);
    return setRunning(s, true);
}
/** Custom workload (scenario J): same path as presets. */
export function runCustom(processes, seed, cores, o) {
    return runScenario({ id: 'custom', name: 'Custom workload', description: '', actions: [], setup: { processes, cores, ...o } }, seed, cores, o);
}
