// Pure, read-only derivations from VirtualSystemState for the dashboard. No React, no mutation.
import type { Subsystem, SystemEvent, VirtualSystemState } from '../sim/types';

export type NodeId = 'apps' | 'procs' | 'syscall' | 'procmgr' | 'sched' | 'memmgr' | 'resmgr' | 'iomgr' | 'intr' | 'cpu' | 'ram' | 'storage' | 'devices';
export type Focus =
  | { kind: 'node'; id: NodeId } | { kind: 'pid'; id: number } | { kind: 'core'; id: number } | { kind: 'frame'; id: number }
  | { kind: 'event'; id: number } | { kind: 'tick'; id: number } | { kind: 'resource'; id: string } | null;

export interface InspectView { title: string; subtitle?: string; rows: [string, string][]; notes: string[] }

export const NODE_INFO: Record<NodeId, { label: string; layer: 'USER' | 'KERNEL' | 'HARDWARE'; role: string; owner: string; live: boolean }> = {
  apps: { label: 'User applications', layer: 'USER', role: 'Programs that ask the OS for services by making requests.', owner: 'Claude 1', live: true },
  procs: { label: 'Running processes', layer: 'USER', role: 'Every process the kernel currently tracks, coloured by state.', owner: 'Claude 1', live: true },
  syscall: { label: 'System call interface', layer: 'KERNEL', role: 'The only door from user mode into kernel mode.', owner: 'Claude 4', live: true },
  procmgr: { label: 'Process manager', layer: 'KERNEL', role: 'Creates processes, assigns PIDs, builds PCBs and tracks termination.', owner: 'Claude 2', live: true },
  sched: { label: 'CPU scheduler', layer: 'KERNEL', role: 'Chooses which READY process runs on which core.', owner: 'Claude 2', live: true },
  memmgr: { label: 'Memory manager', layer: 'KERNEL', role: 'Allocates and releases physical frames. Paging and faults are planned.', owner: 'Claude 3', live: true },
  resmgr: { label: 'Resource manager', layer: 'KERNEL', role: 'Tracks resource ownership and waiting processes. Deadlock logic is planned.', owner: 'Claude 3', live: false },
  iomgr: { label: 'I/O manager', layer: 'KERNEL', role: 'Queues device requests and wakes waiting processes. Planned.', owner: 'Claude 4', live: false },
  intr: { label: 'Interrupt handler', layer: 'KERNEL', role: 'Handles hardware interrupts and timer ticks. Planned.', owner: 'Claude 4', live: false },
  cpu: { label: 'CPU cores', layer: 'HARDWARE', role: 'Execute the running process; the program counter advances every tick.', owner: 'Claude 1', live: true },
  ram: { label: 'Physical RAM', layer: 'HARDWARE', role: 'Fixed-size frames, each owned by one process or free.', owner: 'Claude 1', live: true },
  storage: { label: 'Storage', layer: 'HARDWARE', role: 'Disk. Used later for swapping and file I/O. Planned.', owner: 'Claude 4', live: false },
  devices: { label: 'I/O devices', layer: 'HARDWARE', role: 'Keyboard, network and other devices. Planned.', owner: 'Claude 4', live: false },
};
export const EDGES: [NodeId, NodeId][] = [['apps', 'procs'], ['apps', 'syscall'], ['syscall', 'procmgr'], ['procmgr', 'sched'], ['procmgr', 'memmgr'],
  ['procmgr', 'resmgr'], ['sched', 'cpu'], ['cpu', 'procmgr'], ['memmgr', 'ram'], ['cpu', 'ram'], ['syscall', 'iomgr'], ['iomgr', 'storage'],
  ['iomgr', 'devices'], ['intr', 'cpu'], ['intr', 'iomgr'], ['resmgr', 'iomgr']];

const SUB_NODE: Record<Subsystem, NodeId> = { USER: 'apps', SYSCALL: 'syscall', KERNEL: 'procmgr', SCHEDULER: 'sched', CPU: 'cpu', MEMORY: 'memmgr', IO: 'iomgr', DISK: 'storage' };

/** The route an operation takes through the system, derived from the event itself. */
export function eventPath(e: SystemEvent): NodeId[] {
  switch (e.kind) {
    case 'REQUEST': return ['apps'];
    case 'SYSCALL': return ['apps', 'syscall'];
    case 'PID_ALLOC': return ['syscall', 'procmgr'];
    case 'PCB_INIT': return ['procmgr'];
    case 'MEM_ALLOC': case 'MEM_FREE': return ['procmgr', 'memmgr', 'ram'];
    case 'MEM_FAIL': return ['memmgr'];
    case 'DISPATCH': return ['sched'];
    case 'EXEC': return ['sched', 'cpu'];
    case 'CLOCK': return [];
    case 'STATE':
      if (e.data?.to === 'READY') return ['procmgr', 'sched'];
      if (e.data?.to === 'RUNNING') return ['sched', 'cpu'];
      if (e.data?.from === 'RUNNING') return ['cpu', 'procmgr'];
      return ['procmgr'];
    default: return [SUB_NODE[e.subsystem]];
  }
}
export const eventNode = (e: SystemEvent): NodeId | null => { const p = eventPath(e); return p.length ? p[p.length - 1] : null; };

export interface Flow { a: NodeId; b: NodeId; eventId: number }
const recent = (s: VirtualSystemState, w: number) => s.events.filter(e => s.clock.tick - e.tick <= w);
export function flows(s: VirtualSystemState, window = 2): Flow[] {
  const out: Flow[] = [];
  for (const e of recent(s, window)) { const p = eventPath(e); for (let i = 1; i < p.length; i++) out.push({ a: p[i - 1], b: p[i], eventId: e.id }); }
  return out;
}
export function activeNodes(s: VirtualSystemState, window = 2) {
  const active = new Set<NodeId>(), warn = new Set<NodeId>();
  for (const e of recent(s, window)) for (const n of eventPath(e)) { active.add(n); if (e.level !== 'info') warn.add(n); }
  return { active, warn };
}
export function focusNode(s: VirtualSystemState, f: Focus): NodeId | null {
  if (!f) return null;
  switch (f.kind) {
    case 'node': return f.id; case 'pid': return 'procs'; case 'core': return 'cpu'; case 'frame': return 'ram'; case 'resource': return 'resmgr';
    case 'event': { const e = s.events.find(x => x.id === f.id); return e ? eventNode(e) : null; }
    default: return null;
  }
}

/** Per-tick occupant of a core (pid or null) for the last n ticks, replayed from events. */
export function coreHistory(s: VirtualSystemState, core: number, n = 30): (number | null)[] {
  const changes: { from: number; pid: number | null }[] = [];
  for (const e of s.events) {
    if (e.data?.core !== core) continue;
    if (e.kind === 'EXEC' && e.pid !== undefined) changes.push({ from: e.tick, pid: e.pid });
    if (e.kind === 'STATE' && e.data.from === 'RUNNING' && e.data.to === 'TERMINATED') changes.push({ from: e.tick + 1, pid: null });
  }
  const start = Math.max(0, s.clock.tick - n + 1);
  return Array.from({ length: s.clock.tick - start + 1 }, (_, i) => {
    const t = start + i; let pid: number | null = null;
    for (const c of changes) if (c.from <= t) pid = c.pid;
    return pid;
  });
}
/** Frames in use at each of the last n ticks, replayed from MEM_ALLOC / MEM_FREE events. */
export function memHistory(s: VirtualSystemState, n = 40): number[] {
  const start = Math.max(0, s.clock.tick - n + 1);
  return Array.from({ length: s.clock.tick - start + 1 }, (_, i) => {
    const t = start + i; let used = 0;
    for (const e of s.events) if (e.tick <= t) { if (e.kind === 'MEM_ALLOC') used += Number(e.data?.frames ?? 0); if (e.kind === 'MEM_FREE') used -= Number(e.data?.frames ?? 0); }
    return used;
  });
}

export const EXPLAIN: Record<string, string> = {
  BOOT: 'A subsystem initialised during boot.', CLOCK: 'The virtual clock was paused or resumed.',
  REQUEST: 'A user program asks the OS to create a process.',
  SYSCALL: 'The request crosses from user mode into kernel mode through a system call trap.',
  PID_ALLOC: 'The process manager assigns a unique process ID.',
  PCB_INIT: 'The kernel builds the Process Control Block that stores state, registers, program counter and priority.',
  MEM_ALLOC: 'The memory manager reserves physical frames for the process.', MEM_FAIL: 'Not enough free frames; the process cannot start.',
  STATE: 'A process changed state. Only legal transitions are allowed (for example NEW to READY, READY to RUNNING).',
  DISPATCH: 'The scheduler picks a READY process and assigns it to a free core.',
  EXEC: 'The core starts executing the process; its program counter advances every tick.',
  MEM_FREE: 'The terminated process returns its frames to the free pool.',
  NOT_IMPLEMENTED: 'This operation belongs to a later developer. Nothing was simulated.',
};

const recentFor = (s: VirtualSystemState, pred: (e: SystemEvent) => boolean, n = 5) => s.events.filter(pred).slice(-n).reverse().map(e => `t${e.tick} ${e.message}`);

export function inspect(s: VirtualSystemState, f: Focus): InspectView {
  if (!f) return { title: 'Nothing selected', rows: [], notes: ['Click a node, core, frame, process, event or tick to inspect it.'] };
  switch (f.kind) {
    case 'pid': {
      const p = s.processes.find(x => x.pid === f.id);
      if (!p) return { title: `PID ${f.id}`, rows: [], notes: ['Process not found.'] };
      const total = p.pcb.pc + p.pcb.burstRemaining, frames = s.memory.frames.map((x, i) => (x === p.pid ? i : -1)).filter(i => i >= 0);
      return { title: `PID ${p.pid} · ${p.name}`, subtitle: p.pcb.state, notes: recentFor(s, e => e.pid === p.pid),
        rows: [['State', p.pcb.state], ['Priority', String(p.pcb.priority)], ['Program counter', String(p.pcb.pc)],
          ['Progress', `${p.pcb.pc} / ${total} (${total ? Math.round((p.pcb.pc / total) * 100) : 0}%)`], ['Burst left', String(p.pcb.burstRemaining)],
          ['Registers', Object.entries(p.pcb.registers).map(([k, v]) => `${k}=${v}`).join('  ')],
          ['Memory', frames.length ? `${frames.length} frames: ${frames.join(', ')}` : p.pcb.state === 'TERMINATED' ? 'released' : 'not yet allocated'],
          ['Created', `t${p.pcb.createdAt}`]] };
    }
    case 'core': {
      const c = s.cores.find(x => x.id === f.id); if (!c) return { title: `Core ${f.id}`, rows: [], notes: ['No such core.'] };
      const h = coreHistory(s, c.id), busy = h.filter(x => x !== null).length, ctx = s.events.filter(e => e.kind === 'CTX_SWITCH' && e.data?.core === c.id).length;
      return { title: `Core ${c.id}`, subtitle: c.runningPid ? 'busy' : 'idle', notes: recentFor(s, e => e.data?.core === c.id),
        rows: [['Running', c.runningPid ? `PID ${c.runningPid}` : 'nothing'], ['Utilization now', `${Math.round(c.utilization * 100)}%`],
          [`Busy ticks (last ${h.length})`, `${busy} (${h.length ? Math.round((busy / h.length) * 100) : 0}%)`], ['Context switches', ctx ? String(ctx) : '0 (context switching is planned)']] };
    }
    case 'frame': {
      const owner = s.memory.frames[f.id]; if (owner === undefined) return { title: `Frame ${f.id}`, rows: [], notes: ['No such frame.'] };
      const alloc = owner === null ? undefined : [...s.events].reverse().find(e => e.kind === 'MEM_ALLOC' && e.pid === owner);
      return { title: `Frame ${f.id}`, subtitle: owner === null ? 'free' : 'allocated', notes: alloc ? [`Allocated at t${alloc.tick}: ${alloc.message}`] : [],
        rows: [['Status', owner === null ? 'free' : 'allocated'], ['Owner', owner === null ? 'none' : `PID ${owner}`], ['Page faults (system)', `${s.memory.pageFaults} (paging is planned)`]] };
    }
    case 'node': {
      const i = NODE_INFO[f.id];
      const links = EDGES.filter(([a, b]) => a === f.id || b === f.id).map(([a, b]) => NODE_INFO[a === f.id ? b : a].label);
      const mine = (e: SystemEvent) => eventPath(e).includes(f.id);
      return { title: i.label, subtitle: `${i.layer} · ${i.live ? 'live' : 'planned'}`, notes: recentFor(s, mine, 6),
        rows: [['Role', i.role], ['Status', i.live ? 'implemented' : `planned (${i.owner})`], ['Connected to', links.join(', ')], ['Events touching it', String(s.events.filter(mine).length)]] };
    }
    case 'event': {
      const e = s.events.find(x => x.id === f.id); if (!e) return { title: `Event ${f.id}`, rows: [], notes: ['Event no longer in the buffer.'] };
      return { title: `${e.kind} · #${e.id}`, subtitle: e.message, notes: [EXPLAIN[e.kind] ?? 'No explanation registered for this event kind.'],
        rows: [['Tick', `t${e.tick}`], ['Subsystem', e.subsystem], ['Level', e.level], ['PID', e.pid === undefined ? '-' : String(e.pid)],
          ['Path', eventPath(e).map(n => NODE_INFO[n].label).join(' → ') || '-']] };
    }
    case 'tick': {
      const ev = s.events.filter(e => e.tick === f.id), tr = ev.filter(e => e.kind === 'STATE');
      return { title: `Tick t${f.id}`, subtitle: `${ev.length} events`, notes: ev.map(e => `${e.kind}: ${e.message}`),
        rows: [['Events', String(ev.length)], ['State transitions', tr.length ? tr.map(e => `PID ${e.pid} ${e.data?.from}→${e.data?.to}`).join('; ') : 'none'], ['Note', 'Inspection only; the simulation is not rewound.']] };
    }
    case 'resource': {
      const r = s.resources.find(x => x.id === f.id); if (!r) return { title: f.id, rows: [], notes: ['No such resource.'] };
      return { title: `${r.name} (${r.id})`, subtitle: r.heldBy ? 'held' : 'free', notes: ['Resource graph and deadlock detection are planned (Claude 3).'],
        rows: [['Holder', r.heldBy ? `PID ${r.heldBy}` : 'none'], ['Waiting', r.waiting.length ? r.waiting.map(p => `PID ${p}`).join(', ') : 'none']] };
    }
  }
}
