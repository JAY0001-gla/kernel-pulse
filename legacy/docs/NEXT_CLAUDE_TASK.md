# Task for Claude 2: process manager, scheduler, CPU, context switching
## First
`npm install && npm test && npm run build`. Fix any breakage (this code was never built or viewed in a browser) and note it in CHANGELOG.md. Keep every test in `src/sim/engine.test.ts` and `src/ui/ui.test.ts` passing.
## Already implemented
Engine, clock, module registry, START_PROCESS lifecycle, the full dashboard (see PROJECT_STATE.md) and the derivation layer. Read ARCHITECTURE.md ("How the dashboard reflects events") before coding.
## Your responsibility (only this)
Modules `process` (TERMINATE_PROCESS, suspend/resume via WAITING) and `scheduler` (RUN_MULTIPLE, HEAVY_CPU, CONTEXT_SWITCH): ready queue, FCFS, Round Robin with quantum, Priority; context switch saving and restoring `pcb.registers`/`pc`; multi-core dispatch.
## How
1. Create `src/sim/process/*.ts`; call `registerModule({ id: 'scheduler', status: 'implemented', ... })`; import it in `src/sim/modules/index.ts`.
2. Move DISPATCH and core execution out of `modules/lifecycle.ts`. Keep the START_PROCESS event kinds and order unchanged (a test enforces it).
3. Emit `CTX_SWITCH` events with `data: { core, from, to }` so the CPU inspector counts them. Keep `data.core` on EXEC and STATE events.
4. Add state fields additively in types.ts (e.g. `readyQueue`, `quantum`, `algorithm`), initialise them in `createInitialState`, document them in DATA_CONTRACTS.md.
5. Dashboard hooks (small edits only): add new kinds to `eventPath` and `EXPLAIN` in `src/ui/inspect.ts`; render a ready-queue view and an algorithm/quantum/burst/priority selector in `Panels.tsx` Console, wired through new store actions that call engine functions. WAITING processes already show red in the topology.
6. Tests in new files (e.g. `src/sim/process/scheduler.test.ts`): round-robin order, context-switch event order, determinism.
## Files you may extend
`types.ts` (additive), `modules/index.ts`, `modules/lifecycle.ts` (slimming), `ui/inspect.ts` (new kinds), `Panels.tsx` Console section, `store.ts` (new actions).
## Avoid rewriting
`engine.ts` public API, `kernelApi.ts`, `Topology.tsx` layout, `Tables.tsx`, existing tests. Do not implement memory, resource, I/O or kernel logic (Claude 3 and 4).
## Handoff
Update the five docs and write NEXT_CLAUDE_TASK.md for Claude 3.
