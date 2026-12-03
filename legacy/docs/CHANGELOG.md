# Changelog
## 0.3.0
- New UI derivation layer `src/ui/` (inspect, colors, keys) and UI-only store state (focus, config, bottomH).
- `createInitialState(seed, coreCount)`; `setProcState` extra data; EXEC and STATE events carry `data.core`.
- Topology rebuilt (13 nodes, three layers, event-path particles, click-to-inspect). Panels split into Panels.tsx and Tables.tsx; console with categories; interactive CPU, memory, resource, process, log and timeline panels; keyboard shortcuts; resizable bottom area; larger type.
- Tests: `src/ui/ui.test.ts` added for selection, inspectors, flows, histories, controls, keys, config.
## 0.2.0
Module registry, validated transitions, richer lifecycle events.
## 0.1.0
Initial foundation.
