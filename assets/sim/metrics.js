const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
export function computeMetrics(s) {
    const now = s.clock.tick;
    const procs = s.processes.filter(p => p.pcb.arrival >= 0).map(p => {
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
