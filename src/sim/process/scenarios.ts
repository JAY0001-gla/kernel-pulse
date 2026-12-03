// Scenario presets (A-K). Each is data fed to the REAL engine: arrivals, scripted steps and configuration. No playback.
import type { ProcessSpec, SimulationScenario } from '../types';

const P = (name: string, arrival: number, burst: number, priority = 3, memPages = 2): ProcessSpec & { arrival: number } => ({ name, arrival, burst, priority, memPages });
export const PRESETS: SimulationScenario[] = [
  { id: 'multi', name: 'Multiprocess (FCFS)', description: 'Five processes with different arrival and burst times on two cores.', actions: [], hint: 'Try switching to SJF or SRTF while it runs.',
    setup: { algorithm: 'FCFS', cores: 2, ctxOverhead: 1, processes: [P('P1', 0, 8), P('P2', 1, 4), P('P3', 2, 9), P('P4', 4, 5), P('P5', 6, 3)] } },
  { id: 'heavy', name: 'Heavy CPU load', description: '24 seeded-random processes contend for 2 cores; watch the ready queue build up.', actions: [], hint: 'Add cores live and compare waiting time.',
    setup: { algorithm: 'RR', quantum: 4, cores: 2, ctxOverhead: 1, processes: [], generate: { count: 24, burstMin: 8, burstMax: 24, arrivalSpread: 10, memMax: 2, prioMax: 5 } } },
  { id: 'rr', name: 'Round Robin (quantum 3)', description: 'Four processes share one core; the quantum expires and forces repeated context switches.', actions: [], hint: 'Change the quantum to 1 or 8 and compare switch counts.',
    setup: { algorithm: 'RR', quantum: 3, cores: 1, ctxOverhead: 1, processes: [P('P1', 0, 7), P('P2', 0, 5), P('P3', 0, 9), P('P4', 0, 4)] } },
  { id: 'prio', name: 'Priority preemption', description: 'A long low-priority job is preempted when an urgent process arrives at t=4.', actions: [], hint: 'Switch to non-preemptive priority to see the difference.',
    setup: { algorithm: 'PRIORITY_P', cores: 1, ctxOverhead: 1, processes: [P('Low', 0, 12, 5), P('Mid', 2, 5, 3), P('Urgent', 4, 4, 1)] } },
  { id: 'multicore', name: 'Multicore comparison', description: 'Eight equal jobs on 4 cores. Change cores to 1, 2 or 8 and compare in the Performance Lab.', actions: [], hint: 'Use the Performance Lab comparison table.',
    setup: { algorithm: 'FCFS', cores: 4, ctxOverhead: 1, processes: Array.from({ length: 8 }, (_, i) => P(`W${i + 1}`, 0, 6 + (i % 3) * 2, 3, 2)) } },
  { id: 'starve', name: 'Starvation demo', description: 'Priority scheduling with a steady stream of urgent jobs starves the low-priority process.', actions: [], hint: 'Turn on aging (every 4 ticks) and watch it finally run.',
    setup: { algorithm: 'PRIORITY_P', cores: 1, ctxOverhead: 0, aging: 0, processes: [P('Starved', 0, 5, 6, 1), ...Array.from({ length: 10 }, (_, i) => P(`Hot${i + 1}`, i * 3, 4, 1 + (i % 2), 1))] } },
  { id: 'kill', name: 'Process termination', description: 'P2 is killed while RUNNING (t=5) and P3 while READY (t=7); watch memory release and rescheduling.', actions: [], hint: 'Click a frame to see its owner disappear.',
    setup: { algorithm: 'RR', quantum: 3, cores: 1, ctxOverhead: 1, processes: [P('P1', 0, 9), P('P2', 0, 8, 3, 3), P('P3', 0, 7, 3, 4), P('P4', 0, 6)], script: [{ at: 5, op: 'terminate', target: 'P2' }, { at: 7, op: 'terminate', target: 'P3' }] } },
  { id: 'suspend', name: 'Suspend and resume', description: 'P1 is suspended at t=3 and resumed at t=14; other work continues in the meantime.', actions: [], hint: 'Suspended time is counted separately from READY waiting time.',
    setup: { algorithm: 'FCFS', cores: 1, ctxOverhead: 1, processes: [P('P1', 0, 8), P('P2', 0, 5), P('P3', 1, 4)], script: [{ at: 3, op: 'suspend', target: 'P1' }, { at: 14, op: 'resume', target: 'P1' }] } },
  { id: 'idle', name: 'CPU idle demonstration', description: 'Nothing runs until t=6: both cores idle, then short jobs arrive and the cores go idle again.', actions: [], hint: 'Watch CORE_IDLE events and the grey Gantt gaps.',
    setup: { algorithm: 'FCFS', cores: 2, ctxOverhead: 1, processes: [P('Late1', 6, 4), P('Late2', 7, 3), P('Late3', 20, 3)] } },
  { id: 'io', name: 'Blocking (I/O wait)', description: 'P1 blocks for 5 ticks at t=3; blocked time is separate from ready-queue waiting.', actions: [], hint: 'Minimal hook: Claude 4 will drive real device completion.',
    setup: { algorithm: 'RR', quantum: 4, cores: 1, ctxOverhead: 0, processes: [P('P1', 0, 9), P('P2', 0, 6), P('P3', 2, 5)], script: [{ at: 3, op: 'block', target: 'P1', value: 5 }] } },
];
export const EMPTY_CUSTOM: (ProcessSpec & { arrival: number })[] = [P('A', 0, 6), P('B', 1, 4, 2), P('C', 2, 8, 4)];
