import { useState } from 'react';
import { SPEEDS, useStore } from '../store';
import { SCENARIOS } from '../sim/engine';
import { isImplemented, moduleFor } from '../sim/kernelApi';
import type { ActionType } from '../sim/types';
import { coreHistory, inspect, memHistory } from '../ui/inspect';
import { pidColor } from '../ui/colors';

const Chip = ({ label, value, color }: { label: string; value: string; color: string }) =>
  <span className="chip"><i style={{ background: color }} />{label}<b>{value}</b></span>;

export function StatusBar() {
  const { sim, toggleRun, step, setSpeed, reset } = useStore();
  const busy = sim.cores.filter(c => c.runningPid !== null).length, used = sim.memory.frames.filter(f => f !== null).length;
  const live = sim.processes.filter(p => p.pcb.state !== 'TERMINATED').length, ready = sim.processes.filter(p => p.pcb.state === 'READY').length;
  const run = sim.clock.running;
  return (
    <header className="bar">
      <b className="brand">KERNEL PULSE</b>
      <Chip label="uptime" value={`t${sim.clock.tick}`} color="#a855f7" />
      <Chip label="clock" value={run ? 'running' : 'paused'} color={run ? '#4ade80' : '#facc15'} />
      <Chip label="cores" value={`${busy}/${sim.cores.length} busy`} color="#4ade80" />
      <Chip label="ram" value={`${used}/${sim.memory.totalFrames} (${Math.round((used / sim.memory.totalFrames) * 100)}%)`} color="#38bdf8" />
      <Chip label="procs" value={`${live} live · ${ready} ready`} color="#c084fc" />
      <span className="grow" />
      <button className="primary" onClick={toggleRun} title="Space">{run ? 'Pause' : sim.clock.tick ? 'Resume' : 'Run'}</button>
      <button onClick={step} title="S">Step</button>
      <label className="dim">speed <select value={sim.clock.speed} onChange={e => setSpeed(Number(e.target.value))} title="+ / -">{SPEEDS.map(n => <option key={n} value={n}>{n}x</option>)}</select></label>
      <button onClick={reset} title="R">Reset</button>
    </header>
  );
}

interface Item { label: string; action?: ActionType; owner?: string }
const CATS: { name: string; items: Item[] }[] = [
  { name: 'Process management', items: [{ label: 'Start process', action: 'START_PROCESS' }, { label: 'Terminate process', action: 'TERMINATE_PROCESS' }, { label: 'Suspend / resume', owner: 'Claude 2' }] },
  { name: 'CPU management', items: [{ label: 'Heavy CPU load', action: 'HEAVY_CPU' }, { label: 'Context switch', action: 'CONTEXT_SWITCH' }, { label: 'Scheduling demo', action: 'RUN_MULTIPLE' }, { label: 'CPU idle demo', owner: 'Claude 2' }] },
  { name: 'Memory management', items: [{ label: 'Memory pressure', action: 'MEMORY_PRESSURE' }, { label: 'Page fault', action: 'PAGE_FAULT' }, { label: 'Allocate / release', owner: 'Claude 3' }] },
  { name: 'Resource management', items: [{ label: 'Create deadlock', action: 'CREATE_DEADLOCK' }, { label: 'Request / release', owner: 'Claude 3' }, { label: 'Deadlock detection', owner: 'Claude 3' }] },
  { name: 'Kernel and hardware', items: [{ label: 'System call', action: 'SYSTEM_CALL' }, { label: 'Hardware interrupt', action: 'HARDWARE_INTERRUPT' }, { label: 'I/O request', action: 'IO_REQUEST' }, { label: 'Device activity', owner: 'Claude 4' }, { label: 'Boot sequence', owner: 'Claude 4' }, { label: 'Shut down', action: 'SHUTDOWN' }] },
];

export function Console() {
  const { act, startMany, scenario, config, configure } = useStore();
  const [n, setN] = useState(3), [open, setOpen] = useState<string>('Process management');
  return (
    <aside className="panel console">
      <h3>Scenarios</h3>
      {SCENARIOS.map(sc => <button key={sc.id} className="act scn" title={sc.description} onClick={() => scenario(sc.id)}><span>{sc.name}</span><em>run</em></button>)}
      <h3>Configuration</h3>
      <label className="cfg">CPU cores <select value={config.cores} onChange={e => configure({ cores: Number(e.target.value) })}>{[1, 2, 4, 8].map(c => <option key={c}>{c}</option>)}</select></label>
      <label className="cfg">Random seed <input type="number" value={config.seed} onChange={e => configure({ seed: Number(e.target.value) || 0 })} /></label>
      <p className="dim small">Changing these resets the system. Burst, priority, memory size and algorithm selection arrive with Claude 2 and 3.</p>
      <h3>Operations</h3>
      {CATS.map(c => (
        <div key={c.name} className="cat">
          <button className="catbtn" onClick={() => setOpen(open === c.name ? '' : c.name)}>{open === c.name ? '▾' : '▸'} {c.name}</button>
          {open === c.name && <div>
            {c.name === 'Process management' && <div className="act multi"><span>Start</span><input type="number" min={1} max={8} value={n} onChange={e => setN(Math.min(8, Math.max(1, Number(e.target.value) || 1)))} /><button onClick={() => startMany(n)}>processes</button></div>}
            {c.items.map(i => {
              const ok = i.action ? isImplemented(i.action) : false;
              if (!i.action) return <button key={i.label} className="act planned" disabled><span>{i.label}</span><em>{i.owner}</em></button>;
              return <button key={i.label} className={ok ? 'act' : 'act planned'} onClick={() => act(i.action!)} title={ok ? '' : 'Planned: logs a NOT_IMPLEMENTED event only'}><span>{i.label}</span><em>{ok ? 'live' : moduleFor(i.action)?.owner}</em></button>;
            })}</div>}
        </div>))}
      <p className="dim small">Keys: Space run/pause · S step · N start · R reset · + / - speed · Esc clear</p>
    </aside>
  );
}

function Spark({ data, max, color }: { data: number[]; max: number; color: string }) {
  const w = 300, h = 44, pts = data.map((v, i) => `${(i / Math.max(1, data.length - 1)) * w},${h - (v / Math.max(1, max)) * (h - 4) - 2}`).join(' ');
  return <svg viewBox={`0 0 ${w} ${h}`} className="spark" preserveAspectRatio="none"><polyline points={pts} fill="none" stroke={color} strokeWidth="2" /></svg>;
}

export function CoreMonitor() {
  const { sim, focus, setFocus } = useStore();
  return (
    <section className="panel"><h3>CPU cores</h3>
      <div className="cores">{sim.cores.map(c => {
        const h = coreHistory(sim, c.id, 30), sel = focus?.kind === 'core' && focus.id === c.id;
        return <button key={c.id} className={'core' + (sel ? ' sel' : '')} onClick={() => setFocus({ kind: 'core', id: c.id })}>
          <div className="coretop"><b>Core {c.id}</b><span className={c.runningPid ? 'ok' : 'dim'}>{c.runningPid ? `PID ${c.runningPid}` : 'idle'}</span></div>
          <div className="strip">{h.map((p, i) => <i key={i} style={{ background: p === null ? '#1a1a2e' : pidColor(p) }} />)}</div></button>;
      })}</div>
    </section>
  );
}

export function MemoryMonitor() {
  const { sim, focus, setFocus } = useStore();
  const m = sim.memory, used = m.frames.filter(f => f !== null).length;
  return (
    <section className="panel"><h3>Memory · {used}/{m.totalFrames} frames</h3>
      <Spark data={memHistory(sim, 40)} max={m.totalFrames} color="#38bdf8" />
      <div className="frames">{m.frames.map((f, i) => <i key={i} className={'fr' + (focus?.kind === 'frame' && focus.id === i ? ' sel' : '')} onClick={() => setFocus({ kind: 'frame', id: i })}
        title={f === null ? `frame ${i}: free` : `frame ${i}: PID ${f}`} style={{ background: f === null ? '#1a1630' : pidColor(f) }} />)}</div>
      <div className="dim small">Page faults: {m.pageFaults} (paging planned)</div>
    </section>
  );
}

export function ResourceMonitor() {
  const { sim, focus, setFocus } = useStore();
  return (
    <section className="panel"><h3>Resources</h3>
      {sim.resources.map(r => <button key={r.id} className={'res' + (focus?.kind === 'resource' && focus.id === r.id ? ' sel' : '')} onClick={() => setFocus({ kind: 'resource', id: r.id })}>
        <b>{r.name}</b><span className={r.heldBy ? 'warn' : 'ok'}>{r.heldBy ? `held by PID ${r.heldBy}` : 'free'}</span><span className="dim">{r.waiting.length} waiting</span></button>)}
    </section>
  );
}

export function Inspector() {
  const { sim, focus } = useStore();
  const v = inspect(sim, focus);
  return (
    <section className="panel inspector"><h3>Inspector</h3>
      <div className="ititle">{v.title}</div>{v.subtitle && <div className="isub">{v.subtitle}</div>}
      <table className="kv"><tbody>{v.rows.map(([k, val]) => <tr key={k}><td>{k}</td><td>{val}</td></tr>)}</tbody></table>
      {v.notes.map((n, i) => <p key={i} className="note">{n}</p>)}
    </section>
  );
}
