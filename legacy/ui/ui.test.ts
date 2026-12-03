import { describe, it, expect, beforeEach } from 'vitest';
import { useStore } from '../store';
import { coreHistory, eventNode, flows, focusNode, inspect, memHistory } from './inspect';
import { keyToCommand } from './keys';

const st = () => useStore.getState();
const runTo = (n: number) => { for (let i = 0; i < n; i++) st().step(); };
beforeEach(() => st().configure({ cores: 2, seed: 42 }));

describe('selection and inspectors', () => {
  it('process click opens its PCB', () => {
    st().act('START_PROCESS'); runTo(6);
    const pid = st().sim.processes[0].pid;
    st().setFocus({ kind: 'pid', id: pid });
    const v = inspect(st().sim, st().focus);
    expect(v.title).toContain(`PID ${pid}`);
    expect(v.rows.find(r => r[0] === 'State')?.[1]).toBe('RUNNING');
    expect(focusNode(st().sim, st().focus)).toBe('procs');
  });
  it('core click shows the running process', () => {
    st().act('START_PROCESS'); runTo(6);
    const v = inspect(st().sim, { kind: 'core', id: 0 });
    expect(v.rows[0]).toEqual(['Running', `PID ${st().sim.processes[0].pid}`]);
    expect(inspect(st().sim, { kind: 'core', id: 1 }).rows[0][1]).toBe('nothing');
  });
  it('frame click shows owner or free', () => {
    st().act('START_PROCESS'); runTo(3);
    const pid = st().sim.processes[0].pid, owned = st().sim.memory.frames.indexOf(pid), free = st().sim.memory.frames.indexOf(null);
    expect(inspect(st().sim, { kind: 'frame', id: owned }).rows[1][1]).toBe(`PID ${pid}`);
    expect(inspect(st().sim, { kind: 'frame', id: free }).subtitle).toBe('free');
  });
  it('node click describes the right component', () => {
    expect(inspect(st().sim, { kind: 'node', id: 'sched' }).title).toBe('CPU scheduler');
    expect(inspect(st().sim, { kind: 'node', id: 'iomgr' }).subtitle).toContain('planned');
  });
  it('event click highlights the related component', () => {
    st().act('START_PROCESS');
    const ev = (k: string) => st().sim.events.find(e => e.kind === k)!;
    expect(focusNode(st().sim, { kind: 'event', id: ev('REQUEST').id })).toBe('apps');
    expect(focusNode(st().sim, { kind: 'event', id: ev('PID_ALLOC').id })).toBe('procmgr');
    expect(eventNode(ev('SYSCALL'))).toBe('syscall');
  });
  it('tick inspector lists that tick', () => {
    st().act('START_PROCESS');
    expect(inspect(st().sim, { kind: 'tick', id: 0 }).rows[0][1]).toBe(String(st().sim.events.filter(e => e.tick === 0).length));
  });
});
describe('live derivations', () => {
  it('flows follow START_PROCESS through the system', () => {
    st().act('START_PROCESS');
    const f = flows(st().sim).map(x => `${x.a}>${x.b}`);
    expect(f).toContain('apps>syscall'); expect(f).toContain('syscall>procmgr');
  });
  it('core and memory history replay from events', () => {
    st().act('START_PROCESS'); runTo(10);
    expect(coreHistory(st().sim, 0).filter(x => x !== null).length).toBeGreaterThan(0);
    expect(Math.max(...memHistory(st().sim))).toBeGreaterThan(0);
    runTo(30);
    expect(memHistory(st().sim).at(-1)).toBe(0);
  });
});
describe('controls', () => {
  it('run, pause, step, speed, reset', () => {
    st().command('toggle'); expect(st().sim.clock.running).toBe(true);
    st().auto(); expect(st().sim.clock.tick).toBe(1);
    st().command('toggle'); st().auto(); expect(st().sim.clock.tick).toBe(1);
    st().command('step'); expect(st().sim.clock.tick).toBe(2);
    st().command('faster'); expect(st().sim.clock.speed).toBe(2);
    st().command('slower'); st().command('slower'); expect(st().sim.clock.speed).toBe(0.5);
    st().command('reset'); expect(st().sim.clock.tick).toBe(0);
  });
  it('START PROCESS still works from the console and keys', () => {
    expect(keyToCommand('n')).toBe('start'); st().command('start'); st().startMany(2);
    expect(st().sim.processes).toHaveLength(3);
    expect(new Set(st().sim.processes.map(p => p.pid)).size).toBe(3);
  });
  it('core count is configurable', () => { st().configure({ cores: 4 }); expect(st().sim.cores).toHaveLength(4); });
  it('escape clears selection', () => { st().setFocus({ kind: 'node', id: 'cpu' }); st().command('clear'); expect(st().focus).toBeNull(); });
});
