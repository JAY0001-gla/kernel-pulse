import { useStore } from '../store';
import { EDGES, NODE_INFO, activeNodes, flows, focusNode } from '../ui/inspect';
import type { NodeId } from '../ui/inspect';
import { STATE_COLOR, pidColor } from '../ui/colors';

interface G { x: number; y: number; w: number; h: number; color: string }
const G: Record<NodeId, G> = {
  apps: { x: 40, y: 48, w: 230, h: 76, color: '#22d3ee' }, procs: { x: 300, y: 48, w: 660, h: 76, color: '#22d3ee' },
  syscall: { x: 40, y: 200, w: 200, h: 84, color: '#a78bfa' }, procmgr: { x: 270, y: 200, w: 200, h: 84, color: '#c084fc' },
  sched: { x: 500, y: 200, w: 200, h: 84, color: '#facc15' }, memmgr: { x: 730, y: 200, w: 230, h: 84, color: '#38bdf8' },
  resmgr: { x: 40, y: 320, w: 200, h: 84, color: '#f472b6' }, iomgr: { x: 270, y: 320, w: 200, h: 84, color: '#fb923c' },
  intr: { x: 500, y: 320, w: 200, h: 84, color: '#f59e0b' }, cpu: { x: 40, y: 472, w: 430, h: 112, color: '#4ade80' },
  ram: { x: 500, y: 472, w: 460, h: 112, color: '#38bdf8' }, storage: { x: 730, y: 320, w: 110, h: 84, color: '#f87171' },
  devices: { x: 850, y: 320, w: 110, h: 84, color: '#f87171' },
};
const mid = (n: NodeId) => [G[n].x + G[n].w / 2, G[n].y + G[n].h / 2];
function path(a: NodeId, b: NodeId) {
  const [x1, y1] = mid(a), [x2, y2] = mid(b);
  return Math.abs(y1 - y2) < 20 ? `M${x1},${y1} Q${(x1 + x2) / 2},${y1 - 70} ${x2},${y2}` : `M${x1},${y1} L${x2},${y2}`;
}

export default function Topology() {
  const { sim, focus, setFocus } = useStore();
  const { active, warn } = activeNodes(sim);
  const fl = flows(sim), activePairs = new Set(fl.map(f => [f.a, f.b].sort().join()));
  const hi = focusNode(sim, focus);
  const live = sim.processes.filter(p => p.pcb.state !== 'TERMINATED');
  const cnt = (k: string) => sim.events.filter(e => e.kind === k).length;
  const used = sim.memory.frames.filter(f => f !== null).length;
  const ready = sim.processes.filter(p => p.pcb.state === 'READY');
  const last = sim.events[sim.events.length - 1];
  const sub: Partial<Record<NodeId, string>> = {
    apps: `${cnt('REQUEST')} requests so far`, syscall: `${cnt('SYSCALL')} syscalls`, procmgr: `${sim.processes.length} PCBs · ${live.length} live`,
    sched: `ready queue: ${ready.length}`, memmgr: `${used} used · ${sim.memory.totalFrames - used} free`,
    resmgr: `${sim.resources.length} resources (planned)`, iomgr: 'planned', intr: 'planned', storage: 'planned', devices: 'planned',
  };
  return (
    <svg viewBox="0 0 1000 640" className="topo" role="img" aria-label="Operating system architecture">
      <defs><filter id="glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="5" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter></defs>
      {[['USER SPACE', 20, 144], ['KERNEL SPACE', 170, 252], ['HARDWARE', 440, 168]].map(([l, y, h]) => (
        <g key={String(l)}><rect x="8" y={Number(y)} width="984" height={Number(h)} rx="14" className="layerbox" /><text x="24" y={Number(y) + 18} className="layer">{l}</text></g>))}
      {EDGES.map(([a, b]) => {
        const on = activePairs.has([a, b].sort().join());
        return <path key={a + b} d={path(a, b)} className={on ? 'edge on' : 'edge'} fill="none" />;
      })}
      {fl.map(f => (
        <circle key={`${f.eventId}-${f.a}-${f.b}`} r="6" fill="#fff" filter="url(#glow)">
          <animateMotion dur="1.2s" repeatCount="2" path={path(f.a, f.b)} />
        </circle>))}
      {(Object.keys(G) as NodeId[]).filter(n => G[n].w > 0).map(id => {
        const g = G[id], info = NODE_INFO[id], on = active.has(id), c = warn.has(id) ? '#ef4444' : g.color;
        const sel = hi === id;
        return (
          <g key={id} transform={`translate(${g.x},${g.y})`} className={'node' + (on ? ' on' : '') + (info.live ? '' : ' planned')} onClick={() => setFocus({ kind: 'node', id })} tabIndex={0}
            onKeyDown={e => { if (e.key === 'Enter') setFocus({ kind: 'node', id }); }}>
            <title>{`${info.label}: ${info.role}`}</title>
            <rect width={g.w} height={g.h} rx="12" className="nbox" stroke={c} strokeWidth={on || sel ? 3 : 1.4} strokeDasharray={sel ? '7 4' : undefined} filter={on ? 'url(#glow)' : undefined} />
            <circle cx={g.w - 16} cy="16" r="5" fill={on ? '#4ade80' : info.live ? '#3f7a58' : '#555070'} />
            <text x="14" y="25" className="nt" fill={c}>{info.label}</text>
            {sub[id] && <text x="14" y="50" className="ns">{sub[id]}</text>}
            {id === 'cpu' && sim.cores.map((core, i) => {
              const w = Math.min(100, (g.w - 28) / sim.cores.length - 8), col = core.runningPid ? pidColor(core.runningPid) : '#2a2a45';
              return <g key={core.id} transform={`translate(${14 + i * (w + 8)},40)`} onClick={e => { e.stopPropagation(); setFocus({ kind: 'core', id: core.id }); }} className="cell">
                <rect width={w} height="56" rx="8" fill={core.runningPid ? col + '33' : '#10101c'} stroke={col} strokeWidth={focus?.kind === 'core' && focus.id === core.id ? 3 : 1.3} />
                <text x="8" y="22" className="ns">core {core.id}</text><text x="8" y="44" className="nt" fill="#e6e3f5">{core.runningPid ? `PID ${core.runningPid}` : 'idle'}</text></g>;
            })}
            {id === 'ram' && <g transform="translate(14,44)">{sim.memory.frames.map((f, i) => (
              <rect key={i} className="cell" x={(i % 32) * 14} y={Math.floor(i / 32) * 22 + 8} width="12" height="18" rx="2" fill={f === null ? '#1a1a2e' : pidColor(f)}
                stroke={focus?.kind === 'frame' && focus.id === i ? '#fff' : 'none'} strokeWidth="2"
                onClick={e => { e.stopPropagation(); setFocus({ kind: 'frame', id: i }); }}><title>{f === null ? `frame ${i}: free` : `frame ${i}: PID ${f}`}</title></rect>))}</g>}
            {id === 'procs' && live.slice(0, 16).map((p, i) => (
              <g key={p.pid} transform={`translate(${130 + i * 34},50)`} className="cell" onClick={e => { e.stopPropagation(); setFocus({ kind: 'pid', id: p.pid }); }}>
                <circle r="13" fill={pidColor(p.pid) + '44'} stroke={STATE_COLOR[p.pcb.state]} strokeWidth={focus?.kind === 'pid' && focus.id === p.pid ? 4 : 2.5} />
                <text y="4" textAnchor="middle" className="ns" fill="#fff">{String(p.pid).slice(-2)}</text><title>{`PID ${p.pid} ${p.pcb.state}`}</title></g>))}
            {id === 'sched' && ready.slice(0, 7).map((p, i) => <circle key={p.pid} cx={22 + i * 26} cy={68} r="8" fill={pidColor(p.pid)} stroke={STATE_COLOR.READY} strokeWidth="2" onClick={e => { e.stopPropagation(); setFocus({ kind: 'pid', id: p.pid }); }} className="cell"><title>{`PID ${p.pid} READY`}</title></circle>)}
          </g>);
      })}
      {last && <text x="20" y="632" className="now" fill={last.level === 'info' ? '#c4b5fd' : '#facc15'}>t{last.tick}  {last.message}</text>}
    </svg>
  );
}
