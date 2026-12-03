import { useEffect } from 'react';
import { useStore } from './store';
import { keyToCommand } from './ui/keys';
import Topology from './components/Topology';
import { StatusBar, Console, Inspector, CoreMonitor, MemoryMonitor, ResourceMonitor } from './components/Panels';
import { ProcessTable, EventLog, Timeline } from './components/Tables';

export default function App() {
  const running = useStore(s => s.sim.clock.running);
  const speed = useStore(s => s.sim.clock.speed);
  const bottomH = useStore(s => s.bottomH);
  const { auto, command, setBottomH } = useStore.getState();
  // The only timer: advances the virtual clock. Everything else renders from simulation state.
  useEffect(() => {
    if (!running) return;
    const id = setInterval(auto, 900 / speed);
    return () => clearInterval(id);
  }, [running, speed, auto]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(t.tagName) || e.ctrlKey || e.metaKey) return;
      const c = keyToCommand(e.key); if (c) { e.preventDefault(); command(c); }
    };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, [command]);
  const drag = (e: React.PointerEvent) => {
    const y0 = e.clientY, h0 = bottomH;
    const move = (m: PointerEvent) => setBottomH(h0 - (m.clientY - y0));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  return (
    <div className="app" style={{ ['--bottom' as string]: `${bottomH}px` }}>
      <StatusBar />
      <Console />
      <main className="center"><Topology /><Timeline /></main>
      <div className="right"><Inspector /><CoreMonitor /><MemoryMonitor /><ResourceMonitor /></div>
      <div className="split" onPointerDown={drag} title="Drag to resize" />
      <div className="bottom"><ProcessTable /><EventLog /></div>
    </div>
  );
}
