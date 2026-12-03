const MODULES = new Map();
/** Registering an id that already exists replaces it (e.g. Claude 2 replaces the planned 'scheduler'). */
export const registerModule = (m) => { MODULES.set(m.id, m); };
export const listModules = () => [...MODULES.values()].sort((a, b) => a.tickOrder - b.tickOrder);
export const moduleFor = (a) => listModules().find(m => m.handles.includes(a));
export const isImplemented = (a) => moduleFor(a)?.status === 'implemented';
// Deterministic PRNG (mulberry32); state lives in clock.rng so runs are reproducible.
export function rand(s) {
    let t = (s.clock.rng = (s.clock.rng + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export function emit(s, subsystem, kind, message, o = {}) {
    s.events.push({ id: s.nextEventId++, tick: s.clock.tick, subsystem, kind, message, level: o.level ?? 'info', pid: o.pid, data: o.data });
    if (s.events.length > 400)
        s.events.shift();
}
export const findProc = (s, pid) => s.processes.find(p => p.pid === pid);
export const VALID_TRANSITIONS = {
    NEW: ['READY', 'TERMINATED'], READY: ['RUNNING', 'WAITING', 'TERMINATED'],
    RUNNING: ['READY', 'WAITING', 'TERMINATED'], WAITING: ['READY', 'TERMINATED'], TERMINATED: [],
};
/** The only sanctioned way to change a process state. Throws on illegal transitions and emits a STATE event. */
export function setProcState(s, p, next, subsystem, message, extra = {}) {
    const from = p.pcb.state;
    if (!VALID_TRANSITIONS[from].includes(next))
        throw new Error(`Illegal transition ${from} -> ${next} for PID ${p.pid}`);
    p.pcb.state = next;
    emit(s, subsystem, 'STATE', message, { pid: p.pid, data: { from, to: next, ...extra } });
}
