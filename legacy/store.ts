import { create } from 'zustand';
import { advance, createInitialState, dispatch, runScenario, setRunning, setSpeed, tick, SCENARIOS } from './sim/engine';
import type { ActionType, VirtualSystemState } from './sim/types';
import type { Focus } from './ui/inspect';
import type { Command } from './ui/keys';

export const SPEEDS = [0.5, 1, 2, 4, 8];
interface Store {
  sim: VirtualSystemState;            // simulation state: changed ONLY through engine functions
  focus: Focus; config: { cores: number; seed: number }; bottomH: number;   // UI state: never read by the engine
  act: (a: ActionType) => void; startMany: (n: number) => void; step: () => void; auto: () => void; toggleRun: () => void;
  setSpeed: (n: number) => void; reset: () => void; scenario: (id: string) => void;
  configure: (c: Partial<{ cores: number; seed: number }>) => void;
  setFocus: (f: Focus) => void; setBottomH: (h: number) => void; command: (c: Command) => void;
}
export const useStore = create<Store>((set, get) => ({
  sim: createInitialState(), focus: null, config: { cores: 2, seed: 42 }, bottomH: 300,
  act: a => set(st => ({ sim: dispatch(st.sim, a) })),
  startMany: n => set(st => { let s = st.sim; for (let i = 0; i < n; i++) s = dispatch(s, 'START_PROCESS'); return { sim: s }; }),
  step: () => set(st => ({ sim: tick(st.sim) })),
  auto: () => set(st => ({ sim: advance(st.sim) })),
  toggleRun: () => set(st => ({ sim: setRunning(st.sim, !st.sim.clock.running) })),
  setSpeed: n => set(st => ({ sim: setSpeed(st.sim, n) })),
  reset: () => set(st => ({ sim: createInitialState(st.config.seed, st.config.cores), focus: null })),
  configure: c => set(st => { const config = { ...st.config, ...c }; return { config, sim: createInitialState(config.seed, config.cores), focus: null }; }),
  scenario: id => { const sc = SCENARIOS.find(x => x.id === id); if (sc) set(st => ({ sim: runScenario(sc, st.config.seed, st.config.cores), focus: null })); },
  setFocus: f => set({ focus: f }),
  setBottomH: h => set({ bottomH: Math.min(560, Math.max(160, h)) }),
  command: c => {
    const st = get();
    if (c === 'toggle') st.toggleRun(); else if (c === 'step') st.step(); else if (c === 'reset') st.reset();
    else if (c === 'start') st.act('START_PROCESS'); else if (c === 'clear') st.setFocus(null);
    else { const i = SPEEDS.indexOf(st.sim.clock.speed); const j = Math.min(SPEEDS.length - 1, Math.max(0, (i < 0 ? 1 : i) + (c === 'faster' ? 1 : -1))); st.setSpeed(SPEEDS[j]); }
  },
}));
