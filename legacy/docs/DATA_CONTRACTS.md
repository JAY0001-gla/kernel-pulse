# Data contracts
Source of truth: `src/sim/types.ts`. Additive changes only; record them in CHANGELOG.md.
- `SystemEvent {id, tick, subsystem, level, kind, message, pid?, data?}`. Kinds: BOOT, CLOCK, REQUEST, SYSCALL, PID_ALLOC, PCB_INIT, MEM_ALLOC (data.frames), MEM_FAIL, STATE (data.from, data.to, data.core when relevant), DISPATCH, EXEC (data.core), MEM_FREE (data.frames), NOT_IMPLEMENTED. Reserved for Claude 2: CTX_SWITCH (data.core). Do not rename existing kinds.
- START_PROCESS order per PID: REQUEST, SYSCALL, PID_ALLOC, PCB_INIT, MEM_ALLOC, STATE(NEW to READY), DISPATCH, STATE(READY to RUNNING), EXEC, STATE(RUNNING to TERMINATED), MEM_FREE.
- `setProcState(s, p, next, subsystem, message, extra?)`: `extra` is merged into `data`.
- `createInitialState(seed = 42, coreCount = 2)`; `runScenario(sc, seed, cores)`.
- UI contracts (`src/ui/inspect.ts`): `NodeId`, `Focus`, `InspectView`, `NODE_INFO`, `EDGES`, `eventPath`, `flows`, `inspect`, `coreHistory`, `memHistory`. `Command` in `ui/keys.ts`.
- Frames: `memory.frames[i]` is the owning PID or null. Cores: `cores[i].runningPid`.
