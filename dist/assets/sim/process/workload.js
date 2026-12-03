import { emit, rand } from '../kernelApi.js';
import { blockProcess, byName, reject, resumeProcess, spawnProcess, suspendProcess, terminateProcess, wakeDue } from './processApi.js';
import { setAlgorithm, setAging, setCoreCount, setCtxOverhead, setQuantum } from './scheduler.js';
export function loadWorkload(s, w) {
    if (w.cores !== undefined)
        setCoreCount(s, w.cores);
    if (w.algorithm)
        setAlgorithm(s, w.algorithm);
    if (w.quantum !== undefined)
        setQuantum(s, w.quantum);
    if (w.ctxOverhead !== undefined)
        setCtxOverhead(s, w.ctxOverhead);
    if (w.aging !== undefined)
        setAging(s, w.aging);
    const t = s.clock.tick;
    for (const p of w.processes)
        s.arrivals.push({ at: t + p.arrival, spec: { name: p.name, burst: p.burst, priority: p.priority, memPages: p.memPages } });
    if (w.generate) {
        const g = w.generate;
        for (let i = 0; i < g.count; i++) {
            const at = t + Math.floor(rand(s) * (g.arrivalSpread + 1)), burst = g.burstMin + Math.floor(rand(s) * (g.burstMax - g.burstMin + 1));
            s.arrivals.push({ at, spec: { name: `J${i + 1}`, burst, priority: 1 + Math.floor(rand(s) * g.prioMax), memPages: 1 + Math.floor(rand(s) * g.memMax) } });
        }
    }
    for (const st of w.script ?? [])
        s.script.push({ ...st, at: t + st.at });
    const stable = (a) => a.map((x, i) => [x, i]).sort((x, y) => x[0].at - y[0].at || x[1] - y[1]).map(x => x[0]);
    s.arrivals = stable(s.arrivals);
    s.script = stable(s.script);
    emit(s, 'KERNEL', 'CONFIG', `Workload loaded: ${s.arrivals.length} process arrival${s.arrivals.length === 1 ? '' : 's'}, ${s.script.length} scripted step${s.script.length === 1 ? '' : 's'}`);
}
function runStep(s, st) {
    const target = st.target !== undefined ? byName(s, st.target) : undefined;
    const needs = () => { if (!target) {
        reject(s, `Scripted step '${st.op}' found no live process named ${st.target}`);
        return false;
    } return true; };
    switch (st.op) {
        case 'terminate':
            if (needs())
                terminateProcess(s, target.pid);
            break;
        case 'suspend':
            if (needs())
                suspendProcess(s, target.pid);
            break;
        case 'resume':
            if (needs())
                resumeProcess(s, target.pid);
            break;
        case 'block':
            if (needs())
                blockProcess(s, target.pid, 'IO', Number(st.value ?? 4));
            break;
        case 'algorithm':
            setAlgorithm(s, st.value);
            break;
        case 'quantum':
            setQuantum(s, Number(st.value));
            break;
        case 'cores':
            setCoreCount(s, Number(st.value));
            break;
        case 'spawn':
            if (st.spec)
                spawnProcess(s, st.spec);
            break;
    }
}
/** Wake-ups, scripted steps and arrivals that are due at the current tick. Idempotent. */
export function admitDue(s) {
    wakeDue(s);
    const t = s.clock.tick;
    while (s.script.length && s.script[0].at <= t)
        runStep(s, s.script.shift());
    while (s.arrivals.length && s.arrivals[0].at <= t) {
        const a = s.arrivals.shift();
        spawnProcess(s, a.spec);
    }
}
