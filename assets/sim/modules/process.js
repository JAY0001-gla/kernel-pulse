// 'process' module: process manager. Owner: Claude 2. Executes each tick's CPU unit, then admits due arrivals/wake-ups.
import { registerModule } from '../kernelApi.js';
import { executeUnit } from '../process/cpu.js';
import { blockProcess, finishProcess, forkProcess, resumeProcess, setPriority, suspendProcess, terminateProcess, unblockProcess } from '../process/processApi.js';
import { admitDue } from '../process/workload.js';
const complete = (s, p, c) => finishProcess(s, p, 'completed', `PID ${p.pid} RUNNING -> TERMINATED (burst complete)`, c);
registerModule({
    id: 'process', owner: 'Claude 2', subsystem: 'KERNEL', status: 'implemented', tickOrder: 20,
    handles: ['TERMINATE_PROCESS', 'SUSPEND_PROCESS', 'RESUME_PROCESS', 'BLOCK_PROCESS', 'UNBLOCK_PROCESS', 'FORK_PROCESS', 'SET_PRIORITY'],
    onAction: (s, a, p) => {
        switch (a) {
            case 'TERMINATE_PROCESS':
                terminateProcess(s, p?.pid);
                break;
            case 'SUSPEND_PROCESS':
                suspendProcess(s, p?.pid);
                break;
            case 'RESUME_PROCESS':
                resumeProcess(s, p?.pid);
                break;
            case 'BLOCK_PROCESS':
                blockProcess(s, p?.pid, p?.reason ?? 'IO', p?.ticks ?? 5);
                break;
            case 'UNBLOCK_PROCESS':
                unblockProcess(s, p?.pid);
                break;
            case 'FORK_PROCESS':
                forkProcess(s, p?.pid);
                break;
            case 'SET_PRIORITY':
                setPriority(s, p?.pid, p?.value);
                break;
        }
    },
    onTick: s => { executeUnit(s, complete); admitDue(s); },
    onSettle: admitDue,
});
