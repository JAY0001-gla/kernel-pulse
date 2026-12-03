# Architecture
One state (`VirtualSystemState`), one clock (`state.clock`), one pure engine (`src/sim/engine.ts`). Three layers that must stay separate:
1. **Simulation** (`src/sim/*`): pure, deterministic, no React. Changed only via engine functions (`dispatch`, `tick`, `advance`, `setRunning`, `setSpeed`, `createInitialState`, `runScenario`).
2. **Derivation** (`src/ui/inspect.ts`, `colors.ts`, `keys.ts`): pure read-only functions that turn state and events into inspector views, flows, histories and node highlights.
3. **Presentation** (`src/components/*`, `src/store.ts`, `App.tsx`): React. The store holds `sim` plus UI-only state (`focus`, `config`, `bottomH`). Components never mutate `sim`; they call store actions.
The only timer is the interval in `App.tsx`, which calls `advance` (a no-op while paused).

## Modules (unchanged contract)
Features are `SimModule`s registered via `registerModule` in `kernelApi.ts`. Planned modules in `modules/planned.ts` reserve ids and owners; registering the same id with `status: 'implemented'` replaces the placeholder, then import your file in `modules/index.ts`. Rules: use `setProcState`, `emit`, `rand`; no timers or `Math.random` in `src/sim`; modules import only `kernelApi.ts` and `types.ts`.

## How the dashboard reflects events (important for Claude 2-4)
- `eventPath(event)` in `inspect.ts` maps an event to the route it takes through the 13 topology nodes (switch on `kind`, fallback on `subsystem`). **New event kinds should be added there**, plus an `EXPLAIN` entry, or they fall back to the subsystem's node.
- `flows()` turns events from the last 2 ticks into animated particles and active edges; `activeNodes()` lights nodes. Nothing animates without an event.
- `coreHistory` and `memHistory` replay events (`EXEC`/`STATE` with `data.core`, `MEM_ALLOC`/`MEM_FREE` with `data.frames`). Keep emitting those fields. Context switches will count events of kind `CTX_SWITCH` with `data.core`.
- Node `live`/`planned` status is `NODE_INFO[id].live`; flip it when a module lands. The console's live/planned badge comes from the module registry automatically.
- `Focus` (node, pid, core, frame, event, tick, resource) drives the inspector and topology highlight.
