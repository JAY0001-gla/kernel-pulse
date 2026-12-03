# Known issues
- Never run in a browser. Layout, topology geometry (fixed 1000x640 viewBox; some straight edges cross node boxes), text sizes and contrast are unreviewed. On screens narrower than about 1400px the SVG text scales down.
- `npm install`, Vitest, `tsc` over TSX and `vite build` have not been run (sandbox had no network). Run `npm install && npm test && npm run build` first and fix whatever fails. Commit package-lock.json.
- Tests are logic-level (store plus pure functions). No DOM or component tests, because @testing-library is not installed; clicks are tested as the store/focus actions the components call.
- Particles use SMIL animateMotion and ignore prefers-reduced-motion; only the dashed-edge animation respects it.
- History is replayed from the 400-event buffer, so long runs lose early history. Timeline shows 40 ticks.
- Replay, suspend/resume, burst/priority/memory configuration, algorithm selection and panel drag-and-drop are not implemented.
- `lifecycle` is still a demo module. Planned operations dispatch NOT_IMPLEMENTED warnings and simulate nothing.
