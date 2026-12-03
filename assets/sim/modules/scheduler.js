// 'scheduler' module: CPU scheduler and configuration. Owner: Claude 2.
import { registerModule } from '../kernelApi.js';
import { spawnRandom } from '../process/processApi.js';
import { forceSwitch, sample, schedule, setAging, setAlgorithm, setCoreCount, setCtxOverhead, setQuantum } from '../process/scheduler.js';
registerModule({
    id: 'scheduler', owner: 'Claude 2', subsystem: 'SCHEDULER', status: 'implemented', tickOrder: 40,
    handles: ['RUN_MULTIPLE', 'HEAVY_CPU', 'CONTEXT_SWITCH', 'SET_ALGORITHM', 'SET_QUANTUM', 'SET_CORES', 'SET_CTX_OVERHEAD', 'SET_AGING'],
    onAction: (s, a, p) => {
        switch (a) {
            case 'RUN_MULTIPLE':
                spawnRandom(s, p?.count ?? 5, 4, 14, 5, 3);
                break;
            case 'HEAVY_CPU':
                spawnRandom(s, p?.count ?? 12, 8, 24, 5, 2);
                break;
            case 'CONTEXT_SWITCH':
                forceSwitch(s, p?.value);
                break;
            case 'SET_ALGORITHM':
                setAlgorithm(s, p?.algorithm);
                break;
            case 'SET_QUANTUM':
                setQuantum(s, p?.quantum);
                break;
            case 'SET_CORES':
                setCoreCount(s, p?.cores);
                break;
            case 'SET_CTX_OVERHEAD':
                setCtxOverhead(s, p?.value);
                break;
            case 'SET_AGING':
                setAging(s, p?.value);
                break;
        }
    },
    onTick: s => { schedule(s); sample(s); },
    onSettle: schedule,
});
