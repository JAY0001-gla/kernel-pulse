# KERNEL PULSE

### See what your computer never shows you.

**An interactive operating system observatory — built for students, educators and curious developers.**

![Version 1.0.0](https://img.shields.io/badge/version-1.0.0-8b5cf6) ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white) ![Browser based](https://img.shields.io/badge/browser--based-06b6d4) ![Tests](https://img.shields.io/badge/release%20tests-70%2F70-success)

## Creator

Kernel Pulse is an educational operating system simulator created by **[Jay Sharma](https://github.com/JAY0001-gla)** using AI-assisted development.

[Live interactive simulator](https://kernel-pulse-omega.vercel.app/) · [GitHub profile](https://github.com/JAY0001-gla) · [Project repository](https://github.com/JAY0001-gla/kernel-pulse)

## About

Operating systems are often taught through static diagrams, formulas and textbooks. KERNEL PULSE takes a different approach: a living, interactive dashboard that makes the invisible operations inside a computer observable.

Start a process, overload the CPU, trigger a page fault or create a deadlock. Watch the affected components respond through animated data paths, live queues, memory maps, execution timelines and kernel events.

**One action. An interconnected system reacts.**

No login, backend, API keys or runtime dependencies are required. Everything runs inside your browser.

VISIT -- https://kernel-pulse-omega.vercel.app/

## Features

| Lab | What you can explore |
| --- | --- |
| System Observatory | Live OS topology, process queues, CPU cores, RAM, event stream and interactive inspectors |
| CPU & Processes | Eight scheduling algorithms, multicore execution, PCB inspection, registers, context switching, custom workloads and Gantt charts |
| Memory | Physical frames, virtual memory, page tables, TLB, address translation, demand paging and page replacement |
| Resources & Deadlocks | Resource ownership, waiting relationships, circular-wait detection, recovery and race versus mutex demonstrations |
| Hardware & I/O | Boot and shutdown, system calls, interrupts, device queues, DMA and virtual disk/file operations |
| Algorithm Experiments | Page replacement, memory allocation, Banker's algorithm, disk scheduling and segmentation |

### Supported algorithms

- **CPU scheduling:** FCFS, SJF, SRTF, non-preemptive priority, preemptive priority, Round Robin, MLQ and MLFQ.
- **Page replacement:** FIFO, LRU, Clock and Optimal (Optimal is available in the independent experiment).
- **Memory allocation:** First Fit, Best Fit, Worst Fit and Next Fit.
- **Disk scheduling:** FCFS, SSTF, SCAN and C-SCAN.
- **Resource safety:** Banker's algorithm.

## Getting started

Open `index.html` directly in a modern browser. No installation is necessary for the prebuilt release.

The simulator starts with a demonstration workload. Try these activities:

1. **Start Process:** follow a process from creation to execution and memory release.
2. **Heavy CPU Load:** observe scheduling, queue buildup and context switches.
3. **Page Fault:** inspect virtual-to-physical translation and process blocking.
4. **Create Deadlock:** examine resource dependencies and recover the system.
5. **Boot / Restart:** follow modeled startup stages.
6. **Experiments:** change inputs and compare algorithms step by step.

Use Run, Pause, Step, Back and the speed control to explore at your own pace. Back restores up to 80 recent checkpoints. The main system views share the same virtual computer; standalone algorithm experiments are independent.

## Built for learning

KERNEL PULSE is intended for computer science and engineering students studying operating systems, instructors demonstrating algorithms in class, and anyone interested in computer internals. It complements lectures and practical labs rather than replacing textbooks or real operating-system experiments.

## Technology

- TypeScript simulation engine with a deterministic virtual clock and shared event system.
- HTML, CSS, SVG and browser DOM for the interactive frontend.
- Static, client-side architecture with no runtime dependencies.
- Node.js built-in test runner for development verification.

## Deployment

### GitHub + Vercel (prebuilt website)

1. Upload `index.html` and this `README.md` to the root of a GitHub repository.
2. Import the repository into Vercel.
3. Choose the **Other** framework preset, leave the build command empty and use `.` as the output directory if requested.
4. Deploy. No environment variables are needed.

GitHub Pages can also serve the prebuilt website from the repository root.

### Development from the full source distribution

Requires Node.js 20+ and npm. These commands apply to the complete source project, not the deployment-only package.

```bash
npm install
npm run build
npm test
npm run dev
```

Open `http://127.0.0.1:4173`. The production build generates `index.html` and `dist/index.html`. For source-based Vercel deployment, use `npm run build` and output directory `dist`.

## Verification

The version 1.0.0 release passed 70 automated engine and algorithm tests, TypeScript production compilation and Chromium interaction smoke tests. These are recorded release results, not a guarantee that every browser or possible workload is error-free. Full cross-browser and accessibility audits remain outstanding.

The full source distribution includes `TEST_REPORT.md`, `SIMULATION_MODEL.md` and `DEPLOYMENT.md` for further details.

## Privacy and limitations

The application does not require an account, send simulation data to a backend or include analytics. Simulation state is held in the current browser tab; reloading starts a fresh demonstration. Hosting providers may maintain their own access logs.

KERNEL PULSE is an educational simulation, not a real operating system or hardware emulator. CPU instructions, memory, boot stages, device timing and file operations are simplified models. It does not access real system memory or modify host files. Full thread runtimes, real networking, advanced hardware emulation and persistent saved sessions are outside this release's scope.

The interface is desktop-first, with scrollable layouts for smaller screens.

## Feedback

Found a bug or have an idea for a better visualization? Use this repository's Issues tab (if enabled) to report it. Include your browser, the scenario you used, steps to reproduce the issue and a screenshot if possible.

## License

No software license is declared in this README. See the repository's LICENSE file if one is provided.

---

**KERNEL PULSE — Don't just study the operating system. Watch it work.**
