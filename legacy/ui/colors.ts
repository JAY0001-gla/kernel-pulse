import type { ProcState, Subsystem } from '../sim/types';
export const pidColor = (pid: number) => `hsl(${(pid * 47) % 360} 80% 60%)`;
export const STATE_COLOR: Record<ProcState, string> = { NEW: '#22d3ee', READY: '#facc15', RUNNING: '#4ade80', WAITING: '#ef4444', TERMINATED: '#6b6785' };
export const SUBCOLOR: Record<Subsystem, string> = { USER: '#22d3ee', SYSCALL: '#a78bfa', KERNEL: '#c084fc', SCHEDULER: '#facc15', CPU: '#4ade80', MEMORY: '#38bdf8', IO: '#fb923c', DISK: '#f87171' };
