import { findProc, rand } from '../kernelApi.js';
import { createProcess, reject, stageMem, stagePcb, stageReady, validateSpec } from '../process/processApi.js';
function startProcess(s, custom) {
    // Same PRNG call order as Claude 1 (priority, burst, pages) so seeded runs keep their values.
    const rnd = { priority: 1 + Math.floor(rand(s) * 5), burst: 8 + Math.floor(rand(s) * 10), memPages: 2 + Math.floor(rand(s) * 4) };
    const spec = { ...rnd, ...(custom?.spec ?? {}) };
    const err = validateSpec(spec);
    if (err) {
        reject(s, err);
        return;
    }
    const p = createProcess(s, spec);
    const t = s.clock.tick;
    s.pending.push({ at: t + 1, pid: p.pid, stage: 'PCB' }, { at: t + 2, pid: p.pid, stage: 'MEM' }, { at: t + 3, pid: p.pid, stage: 'READY' });
}
function runPending(s) {
    const due = s.pending.filter(x => x.at <= s.clock.tick);
    s.pending = s.pending.filter(x => x.at > s.clock.tick);
    for (const step of due) {
        const p = findProc(s, step.pid);
        if (!p || p.pcb.state === 'TERMINATED')
            continue;
        if (step.stage === 'PCB')
            stagePcb(s, p);
        else if (step.stage === 'MEM')
            stageMem(s, p);
        else if (step.stage === 'READY')
            stageReady(s, p);
    }
}
export const lifecycleModule = {
    id: 'lifecycle', owner: 'Claude 1 (slimmed by Claude 2)', subsystem: 'KERNEL', status: 'implemented', tickOrder: 30,
    handles: ['START_PROCESS', 'CREATE_PROCESS'],
    onAction: (s, _a, p) => startProcess(s, p),
    onTick: runPending,
};
