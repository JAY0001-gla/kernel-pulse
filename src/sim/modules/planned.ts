// Placeholders documenting ownership. They are NOT implemented: dispatching their actions logs a NOT_IMPLEMENTED warning.
// To implement one, call registerModule({ ...sameId, status: 'implemented', onAction, onTick }) from your own file.
import type { SimModule } from '../types';

export const plannedModules: SimModule[] = [
  { id: 'process', owner: 'Claude 2', subsystem: 'KERNEL', status: 'planned', tickOrder: 20, handles: ['TERMINATE_PROCESS'] },
  { id: 'scheduler', owner: 'Claude 2', subsystem: 'SCHEDULER', status: 'planned', tickOrder: 40, handles: ['RUN_MULTIPLE', 'HEAVY_CPU', 'CONTEXT_SWITCH'] },
  { id: 'memory', owner: 'Claude 3', subsystem: 'MEMORY', status: 'planned', tickOrder: 50, handles: ['MEMORY_PRESSURE', 'PAGE_FAULT'] },
  { id: 'resource', owner: 'Claude 3', subsystem: 'KERNEL', status: 'planned', tickOrder: 60, handles: ['CREATE_DEADLOCK'] },
  { id: 'io', owner: 'Claude 4', subsystem: 'IO', status: 'planned', tickOrder: 15, handles: ['IO_REQUEST', 'HARDWARE_INTERRUPT'] },
  { id: 'kernel', owner: 'Claude 4', subsystem: 'KERNEL', status: 'planned', tickOrder: 10, handles: ['SYSTEM_CALL', 'SHUTDOWN'] },
];
