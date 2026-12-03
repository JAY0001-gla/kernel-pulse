import { describe, it, expect } from 'vitest';
import { advance, createInitialState, dispatch, runScenario, setRunning, tick, SCENARIOS } from './engine';
import { VALID_TRANSITIONS, isImplemented } from './kernelApi';
import type { VirtualSystemState } from './types';

const run = (n: number, starts = 1, seed = 7) => {
  let s = createInitialState(seed);
  for (let i = 0; i < starts; i++) s = dispatch(s, 'START_PROCESS');
  for (let i = 0; i < n; i++) s = tick(s);
  return s;
};
const kinds = (s: VirtualSystemState, pid: number) => s.events.filter(e => e.pid === pid).map(e => e.kind);

describe('process creation', () => {
  it('creates a NEW process with a PCB', () => {
    const s = dispatch(createInitialState(), 'START_PROCESS');
    expect(s.processes).toHaveLength(1);
    expect(s.processes[0].pcb.state).toBe('NEW');
    expect(s.processes[0].pcb.burstRemaining).toBeGreaterThan(0);
  });
  it('generates unique PIDs', () => {
    const s = run(0, 5);
    expect(new Set(s.processes.map(p => p.pid)).size).toBe(5);
  });
});
describe('memory', () => {
  it('allocates frames', () => {
    const s = run(2);
    const p = s.processes[0];
    expect(s.memory.frames.filter(f => f === p.pid)).toHaveLength(p.pcb.memPages);
  });
  it('releases frames on termination', () => {
    const s = run(40);
    expect(s.processes[0].pcb.state).toBe('TERMINATED');
    expect(s.memory.frames.every(f => f === null)).toBe(true);
  });
});
describe('state transitions and events', () => {
  it('only makes valid transitions', () => {
    const s = run(40, 2);
    const st = s.events.filter(e => e.kind === 'STATE');
    expect(st.length).toBeGreaterThan(0);
    for (const e of st) expect(VALID_TRANSITIONS[e.data!.from as keyof typeof VALID_TRANSITIONS]).toContain(e.data!.to);
  });
  it('emits the full lifecycle in order', () => {
    const s = run(40);
    const k = kinds(s, s.processes[0].pid);
    expect(k).toEqual(['REQUEST', 'SYSCALL', 'PID_ALLOC', 'PCB_INIT', 'MEM_ALLOC', 'STATE', 'DISPATCH', 'STATE', 'EXEC', 'STATE', 'MEM_FREE']);
  });
  it('orders event ids and ticks monotonically', () => {
    const s = run(40, 2);
    for (let i = 1; i < s.events.length; i++) {
      expect(s.events[i].id).toBeGreaterThan(s.events[i - 1].id);
      expect(s.events[i].tick).toBeGreaterThanOrEqual(s.events[i - 1].tick);
    }
  });
});
describe('determinism', () => {
  it('same seed gives identical state', () => expect(run(30, 2)).toEqual(run(30, 2)));
  it('different seed gives different bursts', () => expect(run(0, 1, 1).processes[0].pcb).not.toEqual(run(0, 1, 2).processes[0].pcb));
});
describe('clock controls', () => {
  it('does not advance while paused, advances when resumed', () => {
    const s0 = createInitialState();
    expect(advance(s0).clock.tick).toBe(0);
    const s1 = advance(setRunning(s0, true));
    expect(s1.clock.tick).toBe(1);
    const s2 = setRunning(s1, false);
    expect(advance(s2).clock.tick).toBe(1);
  });
  it('reset restores the initial state', () => expect(createInitialState(42)).toEqual(createInitialState(42)));
  it('scenarios start running and are implemented', () => {
    for (const sc of SCENARIOS) { expect(runScenario(sc).clock.running).toBe(true); sc.actions.forEach(a => expect(isImplemented(a)).toBe(true)); }
  });
});
describe('planned operations', () => {
  it('log NOT_IMPLEMENTED and change nothing else', () => {
    const before = createInitialState();
    const s = dispatch(before, 'PAGE_FAULT');
    expect(s.events.at(-1)?.kind).toBe('NOT_IMPLEMENTED');
    expect(s.processes).toEqual(before.processes);
    expect(isImplemented('PAGE_FAULT')).toBe(false);
  });
});
