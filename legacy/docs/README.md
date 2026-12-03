# KERNEL PULSE
Frontend-only OS simulation dashboard (React, TypeScript, Vite, Zustand, SVG, Vitest).

## Run
    npm install
    npm run dev      # development
    npm test         # engine + UI-logic tests (Vitest)
    npm run build    # type-check + production build (deploy dist/ to Vercel)

## Layout
- `src/sim/types.ts` shared contracts
- `src/sim/engine.ts` deterministic engine: `createInitialState`, `dispatch`, `tick`
- `src/store.ts` Zustand store wrapping the engine
- `src/components/` Topology (SVG) and panels; all derive from simulation state/events

Status: see PROJECT_STATE.md and KNOWN_ISSUES.md. This foundation has NOT been build-tested.
