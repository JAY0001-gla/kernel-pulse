import type { SystemExtra } from './systemTypes';
// SHARED CONTRACTS. Additive changes only; see DATA_CONTRACTS.md.
export type ProcState = 'NEW' | 'READY' | 'RUNNING' | 'WAITING' | 'TERMINATED';
export type Subsystem = 'USER' | 'SYSCALL' | 'KERNEL' | 'SCHEDULER' | 'CPU' | 'MEMORY' | 'IO' | 'DISK';
export type ActionType =
  | 'START_PROCESS' | 'RUN_MULTIPLE' | 'HEAVY_CPU' | 'CONTEXT_SWITCH' | 'MEMORY_PRESSURE'
  | 'PAGE_FAULT' | 'CREATE_DEADLOCK' | 'IO_REQUEST' | 'HARDWARE_INTERRUPT' | 'SYSTEM_CALL'
  | 'TERMINATE_PROCESS' | 'SHUTDOWN'
  // Added by Claude 2 (process / CPU). All take optional ActionParams.
  | 'SUSPEND_PROCESS' | 'RESUME_PROCESS' | 'BLOCK_PROCESS' | 'UNBLOCK_PROCESS' | 'FORK_PROCESS' | 'CREATE_PROCESS'
  | 'BOOT' | 'SET_TRACE' | 'MEM_ACCESS' | 'SET_PAGE_POLICY' | 'REQUEST_RESOURCE' | 'RELEASE_RESOURCE' | 'RESOLVE_DEADLOCK' | 'FILE_CREATE' | 'FILE_DELETE' | 'FILE_READ' | 'SYNC_DEMO'
  | 'SET_ALGORITHM' | 'SET_QUANTUM' | 'SET_CORES' | 'SET_CTX_OVERHEAD' | 'SET_AGING' | 'SET_PRIORITY';

/** Scheduling algorithms. Priority numbers: LOWER = MORE URGENT (1 is highest). */
export type Algorithm = 'FCFS' | 'SJF' | 'SRTF' | 'PRIORITY_NP' | 'PRIORITY_P' | 'RR' | 'MLQ' | 'MLFQ';
export type WaitReason = 'SUSPEND' | 'IO' | 'MEM' | 'RESOURCE' | 'DEADLOCK' | 'OTHER';
export type CorePhase = 'IDLE' | 'SWITCH' | 'RUN';

export interface SavedContext { tick: number; core: number; pc: number; registers: Record<string, number>; reason: string }
export interface ProcessControlBlock {
  pid: number; state: ProcState; priority: number; pc: number;
  /** Saved register context. While RUNNING the live values are on the core (CPUCore.regs); this copy is refreshed on every switch-out. */
  registers: Record<string, number>; burstRemaining: number;
  memBase: number; memPages: number; createdAt: number;
  // ---- Claude 2 additions ----
  ppid: number;                 // parent PID (0 = created by the user / init)
  burst: number;                // total CPU burst (= program length in instructions)
  arrival: number;              // tick at which the process first entered READY (-1 before that)
  firstRun: number;             // tick of the first dispatch (-1 before that)
  completedAt: number;          // tick of termination (-1 while alive)
  core: number | null;          // core currently holding the process
  lastCore: number | null;
  cpuTime: number; waitTime: number;       // waitTime = ticks spent in the READY queue
  blockedTime: number; suspendedTime: number; ctxTime: number; // WAITING (I/O etc.), WAITING (suspended), switch-in overhead
  switchIns: number; preemptions: number;
  readySince: number; readySeq: number;    // when / in which order it last entered the ready queue
  level: number;                // MLFQ level (0 = top)
  runPriority: number;          // priority held while on a core (= effective priority at dispatch, so aging boosts survive being dispatched)
  waitReason: WaitReason | null; wakeAt: number; // wakeAt >= 0: demo auto-unblock tick (hook for I/O; -1 = none)
  exit: 'completed' | 'killed' | 'alloc-failed' | null;
  owns: string[];               // resource ids held (Claude 3 fills this)
  saved: SavedContext | null;   // context written at the last switch-out
  touched: Record<string, number>; // field -> tick of last change (UI highlight)
}
export interface Process { pid: number; name: string; pcb: ProcessControlBlock }
export interface CPUCore {
  id: number; runningPid: number | null; utilization: number;
  // ---- Claude 2 additions ----
  phase: CorePhase; ctxLeft: number; sliceUsed: number; lastPid: number | null;
  regs: Record<string, number>; ir: string; changed: string[];   // live register file, last executed instruction, registers it changed
  busyTicks: number; idleTicks: number; ctxTicks: number; ctxCount: number;
}
export interface MemoryState { totalFrames: number; frames: (number | null)[]; pageFaults: number }
export interface Resource { id: string; name: string; heldBy: number | null; waiting: number[] }
export interface SystemEvent {
  id: number; tick: number; subsystem: Subsystem; level: 'info' | 'warn' | 'error';
  /** Machine-readable event type, e.g. REQUEST, PID_ALLOC, PCB_INIT, MEM_ALLOC, STATE, DISPATCH, EXEC, MEM_FREE, CTX_SWITCH, PREEMPT, NOT_IMPLEMENTED, CLOCK */
  kind: string;
  message: string; pid?: number; data?: Record<string, string | number>;
}
export interface SimulationClock { tick: number; running: boolean; speed: number; rng: number }
export interface PendingStep { at: number; pid: number; stage: 'PCB' | 'MEM' | 'READY' | 'DISPATCH' }

export interface ProcessSpec { name?: string; burst: number; priority: number; memPages: number; ppid?: number }
export interface Arrival { at: number; spec: ProcessSpec }
export type ScriptOp = 'terminate' | 'suspend' | 'resume' | 'block' | 'algorithm' | 'quantum' | 'cores' | 'spawn';
export interface ScriptStep { at: number; op: ScriptOp; target?: string; value?: number | string; spec?: ProcessSpec }
export interface WorkloadSetup {
  algorithm?: Algorithm; quantum?: number; ctxOverhead?: number; aging?: number; cores?: number;
  processes: (ProcessSpec & { arrival: number })[]; script?: ScriptStep[];
  /** Seeded random workload expanded with the simulation PRNG (reproducible). */
  generate?: { count: number; burstMin: number; burstMax: number; arrivalSpread: number; memMax: number; prioMax: number };
}
export interface SimulationScenario { id: string; name: string; description: string; actions: ActionType[]; setup?: WorkloadSetup; hint?: string }
export interface ActionParams {
  pid?: number; spec?: Partial<ProcessSpec>; count?: number; algorithm?: Algorithm; quantum?: number; cores?: number;
  ticks?: number; value?: number; reason?: WaitReason; address?:number; write?:boolean; policy?:'FIFO'|'LRU'|'CLOCK'; resource?:string; device?:string; file?:string; locked?:boolean;
}

export interface Decision { tick: number; core: number; pid: number; algo: Algorithm; reason: string; queue: number[] }
export interface SwitchRecord {
  id: number; tick: number; core: number; from: number; to: number; reason: string; overhead: number;
  savedPc: number; restoredPc: number; saved: Record<string, number>; restored: Record<string, number>;
}
export interface GanttSeg { core: number; start: number; end: number; kind: 'RUN' | 'CTX' | 'IDLE'; pid: number }
export interface HistPoint { t: number; util: number; queue: number; done: number; ctx: number; running: number; blocked: number }
export interface SchedState {
  algorithm: Algorithm; quantum: number; ctxOverhead: number;
  /** Priority aging: every `aging` ticks spent READY improves effective priority by 1 (0 = off). */
  aging: number;
  ready: number[];        // ready queue (PIDs, insertion order)
  seq: number;            // monotonically increasing enqueue counter
  decisions: Decision[];  // last 24 scheduling decisions
  switches: SwitchRecord[]; // last 24 context switches
  unitBusy: number;       // cores that were non-idle in the last executed unit
  nextSwitchId: number;
}
export interface VirtualSystemState {
  ext: SystemExtra;
  clock: SimulationClock; processes: Process[]; cores: CPUCore[]; memory: MemoryState;
  resources: Resource[]; events: SystemEvent[]; pending: PendingStep[];
  nextPid: number; nextEventId: number; booted: boolean;
  // ---- Claude 2 additions ----
  sched: SchedState; gantt: GanttSeg[]; history: HistPoint[]; arrivals: Arrival[]; script: ScriptStep[];
}

/** Module contract. A module mutates the draft state it is handed; it never owns state or a clock. */
export type ModuleId = 'lifecycle' | 'process' | 'scheduler' | 'memory' | 'resource' | 'kernel' | 'io' | 'scenario';
export interface SimModule {
  id: ModuleId; owner: string; subsystem: Subsystem;
  status: 'implemented' | 'planned';
  /** Lower runs first on each tick. */
  tickOrder: number;
  handles: ActionType[];
  onAction?: (s: VirtualSystemState, action: ActionType, params?: ActionParams) => void;
  onTick?: (s: VirtualSystemState) => void;
  /** Runs (in tickOrder) after every dispatched action and after scenario loading, WITHOUT advancing the clock. Must be idempotent. */
  onSettle?: (s: VirtualSystemState) => void;
}
