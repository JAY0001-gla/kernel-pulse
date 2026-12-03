import { useState } from 'react';
import { useStore } from '../store';
import { STATE_COLOR, SUBCOLOR, pidColor } from '../ui/colors';
import { NODE_INFO, eventNode } from '../ui/inspect';
import type { ProcState, Subsystem } from '../sim/types';

type SortKey = 'pid' | 'state' | 'pri' | 'progress';
export function ProcessTable() {
  const { sim, focus, setFocus } = useStore();
  const [filter, setFilter] = useState<'ALL' | ProcState>('ALL'), [key, setKey] = useState<SortKey>('pid'), [desc, setDesc] = useState(false);
  const val = (p: (typeof sim.processes)[number]) => key === 'pid' ? p.pid : key === 'state' ? p.pcb.state : key === 'pri' ? p.pcb.priority : p.pcb.pc / Math.max(1, p.pcb.pc + p.pcb.burstRemaining);
  const rows = sim.processes.filter(p => filter === 'ALL' || p.pcb.state === filter).sort((a, b) => (val(a) < val(b) ? -1 : val(a) > val(b) ? 1 : 0) * (desc ? -1 : 1));
  const th = (k: SortKey, l: string) => <th onClick={() => { if (key === k) setDesc(!desc); else { setKey(k); setDesc(false); } }} className="sortable">{l}{key === k ? (desc ? ' ▾' : ' ▴') : ''}</th>;
  return (
    <section className="panel table"><div className="phead"><h3>Processes ({rows.length})</h3>
      <select value={filter} onChange={e => setFilter(e.target.value as 'ALL' | ProcState)}>{['ALL', 'NEW', 'READY', 'RUNNING', 'WAITING', 'TERMINATED'].map(s => <option key={s}>{s}</option>)}</select></div>
      <table><thead><tr>{th('pid', 'PID')}<th>Name</th>{th('state', 'State')}<th>Core</th>{th('pri', 'Pri')}<th>PC</th>{th('progress', 'Progress')}<th>Frames</th></tr></thead>
        <tbody>{rows.length === 0 && <tr><td colSpan={8} className="dim">No processes. Press N or use the console.</td></tr>}
          {rows.map(p => {
            const core = sim.cores.find(c => c.runningPid === p.pid), total = p.pcb.pc + p.pcb.burstRemaining;
            const flash = sim.events.some(e => e.kind === 'STATE' && e.pid === p.pid && sim.clock.tick - e.tick <= 1);
            const frames = sim.memory.frames.filter(f => f === p.pid).length;
            return <tr key={p.pid} className={(focus?.kind === 'pid' && focus.id === p.pid ? 'sel ' : '') + (flash ? 'flash' : '')} onClick={() => setFocus({ kind: 'pid', id: p.pid })}>
              <td><i className="dot" style={{ background: pidColor(p.pid) }} />{p.pid}</td><td>{p.name}</td>
              <td><span className="badge" style={{ color: STATE_COLOR[p.pcb.state] }}>{p.pcb.state}</span></td><td>{core ? core.id : '-'}</td><td>{p.pcb.priority}</td><td>{p.pcb.pc}</td>
              <td><div className="meter"><div style={{ width: `${total ? (p.pcb.pc / total) * 100 : 0}%`, background: STATE_COLOR[p.pcb.state] }} /></div></td><td>{frames}</td></tr>;
          })}</tbody></table>
    </section>
  );
}

export function EventLog() {
  const { sim, focus, setFocus } = useStore();
  const [sub, setSub] = useState<'ALL' | Subsystem>('ALL'), [kind, setKind] = useState('ALL');
  const kinds = ['ALL', ...Array.from(new Set(sim.events.map(e => e.kind)))];
  const evs = sim.events.filter(e => (sub === 'ALL' || e.subsystem === sub) && (kind === 'ALL' || e.kind === kind)).slice(-200).reverse();
  return (
    <section className="panel log"><div className="phead"><h3>Kernel log</h3>
      <select value={sub} onChange={e => setSub(e.target.value as 'ALL' | Subsystem)}>{['ALL', ...Object.keys(SUBCOLOR)].map(s => <option key={s}>{s}</option>)}</select>
      <select value={kind} onChange={e => setKind(e.target.value)}>{kinds.map(s => <option key={s}>{s}</option>)}</select></div>
      {evs.map(e => <div key={e.id} className={'ev ' + e.level + (focus?.kind === 'event' && focus.id === e.id ? ' sel' : '')} onClick={() => setFocus({ kind: 'event', id: e.id })}
        title={eventNode(e) ? `Component: ${NODE_INFO[eventNode(e)!].label}` : ''}>
        <span className="dim">#{e.id}</span><span className="dim">t{e.tick}</span><b style={{ color: SUBCOLOR[e.subsystem] }}>{e.subsystem}</b><span>{e.message}</span></div>)}
    </section>
  );
}

export function Timeline() {
  const { sim, focus, setFocus } = useStore();
  const from = Math.max(0, sim.clock.tick - 39);
  const cols = Array.from({ length: sim.clock.tick - from + 1 }, (_, i) => from + i);
  return (
    <div className="timeline" aria-label="Simulation timeline">
      {cols.map(t => (
        <button key={t} className={'tcol' + (focus?.kind === 'tick' && focus.id === t ? ' sel' : '')} onClick={() => setFocus({ kind: 'tick', id: t })} title={`tick ${t}`}>
          <div className="tdots">{sim.events.filter(e => e.tick === t).map(e => <i key={e.id} className={e.kind === 'STATE' ? 'big' : ''} style={{ background: e.level === 'info' ? SUBCOLOR[e.subsystem] : '#ef4444' }} />)}</div>
          <span>{t}</span></button>))}
    </div>
  );
}
