import { createInitialState, dispatch, tick, setRunning, runScenario, SCENARIOS } from '../sim/engine.js';
import { ALGORITHMS, orderedReady } from '../sim/process/scheduler.js';
import { decode } from '../sim/process/program.js';
import { computeMetrics } from '../sim/metrics.js';
import { compareAlgorithms } from '../sim/compare.js';
import { BOOT_STAGES, PAGE_SIZE } from '../sim/modules/system.js';
import { replacement, allocation, banker, diskSchedule } from '../sim/labs.js';
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '—').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const palette = ['#a99aff', '#43d9e8', '#a3e868', '#ff9c65', '#f47eb7', '#68a4ff', '#f5d76e', '#d5a5ff'];
const color = (p) => palette[((p - 100) % palette.length + palette.length) % palette.length];
const fmt = (n) => Number.isFinite(n) ? n.toFixed(1) : '—';
let s = setRunning(dispatch(dispatch(createInitialState(42, 4), 'SET_TRACE', { value: 1 }), 'RUN_MULTIPLE', { count: 6 }), true), view = 'overview', selected = null, focus = { kind: 'system', id: '' }, speed = 1, filter = 'ALL', procFilter = 'ALL', logFilter = 'ALL', eventId = -1, notice = '', history = [];
let timer;
let lab = 'pages', labStep = 0, labResult = null, labInput = { refs: '7,0,1,2,0,3,0,4,2,3,0,3,2', frames: 3, policy: 'LRU', blocks: '100,500,200,300,600', requests: '212,417,112,426', available: '3,3,2', alloc: '0,1,0;2,0,0;3,0,2;2,1,1;0,0,2', max: '7,5,3;3,2,2;9,0,2;2,2,2;4,3,3', disk: '98,183,37,122,14,124,65,67', head: 53, segments: '0,2048;4096,1024;8192,4096;16384,2048', segment: 1, offset: 128 };
const icons = { overview: '◈', cpu: '▥', memory: '▦', resources: '⌘', hardware: '⊞', labs: '∿' };
const views = [['overview', 'System'], ['cpu', 'CPU & processes'], ['memory', 'Memory'], ['resources', 'Resources'], ['hardware', 'Hardware & I/O'], ['labs', 'Experiments']];
const stateColor = { NEW: '#69a8ff', READY: '#f6c968', RUNNING: '#76e6a1', WAITING: '#fa8091', TERMINATED: '#8290a9' };
const active = () => s.processes.filter(p => p.pcb.state !== 'TERMINATED');
const proc = () => s.processes.find(p => p.pid === selected);
const resident = () => s.memory.frames.filter(x => x !== null).length;
function btn(label, action, cls = '', title = '') { return `<button class="${cls}" data-do="${esc(action)}" ${title ? `title="${esc(title)}"` : ''}>${label}</button>`; }
function select(id, items, value) { return `<select id="${id}" aria-label="${id}">${items.map(([v, l]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`; }
function field(id, label, value, type = 'number', min = 0, max = 99) { return `<label class="field">${label}<input id="${id}" type="${type}" value="${esc(value)}" ${type === 'number' ? `min="${min}" max="${max}"` : ''}></label>`; }
function panel(title, body, right = '', cls = '') { return `<section class="panel ${cls}"><header><h2>${title}</h2><span>${right}</span></header><div class="panelbody">${body}</div></section>`; }
function token(pid, label) { const p = s.processes.find(x => x.pid === pid); return `<button class="token ${selected === pid ? 'chosen' : ''}" style="--p:${color(pid)}" data-do="pid:${pid}" title="${esc(p?.name ?? 'Process')} · P${pid}"><i></i>${esc(label ?? 'P' + pid)}</button>`; }
function bar(n, c = 'var(--cyan)') { return `<div class="bar"><b style="width:${Math.max(0, Math.min(100, n))}%;background:${c}"></b></div>`; }
function spark(values, max = 1, c = 'var(--cyan)') { const a = values.slice(-48); const pts = a.map((v, i) => `${i * 120 / Math.max(1, a.length - 1)},${28 - 25 * Math.min(1, v / Math.max(1e-9, max))}`).join(' '); return `<svg viewBox="0 0 120 30" preserveAspectRatio="none" class="spark"><path d="M0 28H120" stroke="var(--line)"/><polyline points="${pts || '0,28 120,28'}" fill="none" stroke="${c}" stroke-width="1.7" vector-effect="non-scaling-stroke"/></svg>`; }
function shell() { $('app').innerHTML = `<header class="top"><div class="brand"><div class="mark"><svg viewBox="0 0 44 44"><path d="M3 23h9l6-14 8 26 5-12h10" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg></div><div><strong>KERNEL<span>PULSE</span></strong><small>OS / LIVE SIMULATION LAB</small></div></div><div id="topmetrics" class="topmetrics"></div><div class="transport"><button id="run" data-do="run" class="primary">▶ Run</button>${btn('↦ Step', 'step')}${btn('↶ Back', 'back')} ${select('speed', [['0.5', '0.5×'], ['1', '1×'], ['2', '2×'], ['4', '4×'], ['8', '8×']], String(speed))}${btn('⟲ Reset', 'reset')}${btn('⛶', 'fullscreen', '', 'Fullscreen')}</div></header><div class="nav"><div class="tabs">${views.map(([v, t]) => btn(`${icons[v]} <span>${t}</span>`, `view:${v}`, v === view ? 'current' : '')).join('')}</div><div class="navright"><span class="dot"></span> LOCAL / NO SERVER <button data-do="help" title="Help">?</button></div></div><div class="workspace"><aside id="actions" class="sidebar"></aside><main id="main" tabindex="-1"></main><aside id="inspector" class="inspector"></aside></div><footer><span id="statusline"></span><span>SPACE run/pause · N new process · S step · R reset</span></footer><dialog id="dialog"></dialog>`; renderActions(); render(); }
function renderActions() { $('actions').innerHTML = `<div class="asidehead"><small>01 / CONTROL</small><h2>Trigger an event</h2><p>One action. A whole system reacts.</p></div><div class="actiongroup"><h3>POWER & LOAD</h3>${btn('⏻ <span>Boot / restart</span>', 'boot', 'action')}${btn('◉ <span>Start process</span>', 'start', 'action major')}${btn('▦ <span>Multiple processes</span>', 'multi', 'action')}${btn('↯ <span>Heavy CPU load</span>', 'heavy', 'action')}${btn('⇄ <span>Context switch</span>', 'switch', 'action')}</div><div class="actiongroup"><h3>MEMORY & LOCKS</h3>${btn('▤ <span>Memory pressure</span>', 'pressure', 'action')}${btn('↳ <span>Page fault</span>', 'fault', 'action')}${btn('⌘ <span>Create deadlock</span>', 'deadlock', 'action danger')}${btn('⊘ <span>Resolve deadlock</span>', 'resolve', 'action')}</div><div class="actiongroup"><h3>KERNEL & HARDWARE</h3>${btn('⇥ <span>System call</span>', 'syscall', 'action')}${btn('⇆ <span>I/O request</span>', 'io', 'action')}${btn('ϟ <span>Hardware interrupt</span>', 'irq', 'action')}${btn('⏼ <span>Shut down</span>', 'shutdown', 'action')}</div><div class="actiongroup presets"><h3>LOAD A SCENARIO</h3>${select('preset', SCENARIOS.map(x => [x.id, x.name]), 'rr')}${btn('▶ Load preset', 'preset', 'wide')}${btn('＋ Custom workload', 'custom', 'wide')}</div><div class="asidefoot"><span class="dot"></span> deterministic virtual clock</div>`; }
function metrics() { const m = computeMetrics(s); $('topmetrics').innerHTML = `<div class="metric"><small>POWER</small><b class="${s.ext.power === 'ON' ? 'green' : s.ext.power === 'OFF' ? 'red' : 'yellow'}">${s.ext.power}</b></div><div class="metric"><small>CLOCK</small><b>t${String(s.clock.tick).padStart(3, '0')}</b></div><div class="metric"><small>CPU NOW</small><b>${Math.round(s.cores.filter(c => c.runningPid !== null).length / s.cores.length * 100)}<em>%</em></b></div><div class="metric"><small>RAM</small><b>${resident()}<em>/${s.memory.totalFrames}</em></b></div><div class="metric"><small>READY</small><b>${s.sched.ready.length}</b></div><div class="metric"><small>FAULTS</small><b>${s.ext.faults}</b></div><div class="metric"><small>LOCK</small><b class="${s.ext.deadlocked.length ? 'red' : 'green'}">${s.ext.deadlocked.length ? 'DEADLOCK' : 'CLEAR'}</b></div>`; $('run').innerHTML = s.clock.running ? 'Ⅱ Pause' : '▶ Run'; $('statusline').innerHTML = `<span class="dot ${s.clock.running ? 'live' : ''}"></span> ${s.clock.running ? 'RUNNING' : 'PAUSED'} · ${esc(notice || s.events.at(-1)?.message || 'Ready')} · ${m.completed} completed`; $('statusline').title = notice || s.events.at(-1)?.message || ''; }
function render() { metrics(); const main = $('main'); const oldScroll = main.scrollTop; const log = document.querySelector('.eventlist'); const logScroll = log?.scrollTop ?? 0; main.innerHTML = view === 'overview' ? overview() : view === 'cpu' ? cpuView() : view === 'memory' ? memoryView() : view === 'resources' ? resourcesView() : view === 'hardware' ? hardwareView() : labView(); main.scrollTop = oldScroll; const newLog = document.querySelector('.eventlist'); if (newLog)
    newLog.scrollTop = logScroll; const insp = $('inspector'), insScroll = insp.scrollTop; insp.innerHTML = inspector(); insp.scrollTop = insScroll; document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('current', b.dataset.do === `view:${view}`)); }
function heading(kicker, title, desc) { return `<div class="viewhead"><div><small>${kicker}</small><h1>${title}</h1><p>${desc}</p></div><span class="livepill"><i class="dot ${s.clock.running ? 'live' : ''}"></i>${s.clock.running ? 'LIVE' : 'PAUSED'} / t${s.clock.tick}</span></div>`; }
const nodes = [{ id: 'user', x: 24, y: 58, w: 126, h: 85, title: 'USER SPACE', sub: () => `${active().length} active apps`, c: '#43d9e8', symbol: '▧' }, { id: 'sys', x: 188, y: 58, w: 128, h: 85, title: 'SYSCALL', sub: () => s.ext.mode === 'KERNEL' ? 'trap active' : 'user → kernel', c: '#9f91ff', symbol: '⇥' }, { id: 'kernel', x: 355, y: 46, w: 153, h: 108, title: 'KERNEL', sub: () => `${s.ext.mode.toLowerCase()} mode`, c: '#a99aff', symbol: '◈' }, { id: 'pcb', x: 188, y: 207, w: 128, h: 83, title: 'PROCESS / PCB', sub: () => `${s.processes.length} records`, c: '#f5c86d', symbol: '▤' }, { id: 'sched', x: 355, y: 207, w: 153, h: 83, title: 'SCHEDULER', sub: () => `${s.sched.algorithm} · Q${s.sched.ready.length}`, c: '#f5c86d', symbol: '⇄' }, { id: 'cpu', x: 565, y: 52, w: 178, h: 106, title: 'CPU CORES', sub: () => `${s.cores.filter(c => c.runningPid !== null).length}/${s.cores.length} busy`, c: '#75e4a7', symbol: '▥' }, { id: 'mmu', x: 355, y: 345, w: 153, h: 75, title: 'MMU / TLB', sub: () => `${s.ext.tlbHits} hits · ${s.ext.faults} faults`, c: '#43d9e8', symbol: '⌗' }, { id: 'ram', x: 565, y: 207, w: 178, h: 100, title: 'PHYSICAL RAM', sub: () => `${resident()}/${s.memory.totalFrames} frames`, c: '#43d9e8', symbol: '▦' }, { id: 'locks', x: 24, y: 345, w: 126, h: 75, title: 'RESOURCES', sub: () => s.ext.deadlocked.length ? 'circular wait' : `${s.resources.filter(r => r.heldBy !== null).length} locks held`, c: '#f47e99', symbol: '⌘' }, { id: 'io', x: 188, y: 345, w: 128, h: 75, title: 'I/O MANAGER', sub: () => `${s.ext.jobs.length} requests`, c: '#ff9c65', symbol: '⇆' }, { id: 'disk', x: 565, y: 355, w: 178, h: 65, title: 'DISK / DEVICES', sub: () => `${s.ext.ioDone} completed`, c: '#ff9c65', symbol: '▱' }];
const paths = [['user', 'sys', 'M150 100H188'], ['sys', 'kernel', 'M316 100H355'], ['kernel', 'pcb', 'M386 154V177H252V207'], ['pcb', 'sched', 'M316 248H355'], ['sched', 'cpu', 'M508 248H540V105H565'], ['kernel', 'sched', 'M433 154V207'], ['cpu', 'mmu', 'M653 158V180H535V382H508'], ['mmu', 'ram', 'M508 382H548V257H565'], ['kernel', 'io', 'M365 154V318H252V345'], ['io', 'disk', 'M316 400H565'], ['kernel', 'locks', 'M355 122H167V382H150'], ['ram', 'disk', 'M654 307V355'], ['locks', 'pcb', 'M87 345V248H188'], ['pcb', 'mmu', 'M252 290V308H433V345']];
function topology() { const e = s.events.filter(e => e.tick >= s.clock.tick - 1); const hot = new Set(), hotPaths = new Set(); const eventRoute = (e) => { const k = e.kind; const path = (a, b) => { hot.add(a); hot.add(b); hotPaths.add(a + ':' + b); }; if (k === 'REQUEST')
    path('user', 'sys');
else if (e.subsystem === 'SYSCALL')
    path('sys', 'kernel');
else if (k === 'PID_ALLOC' || k === 'PCB_INIT')
    path('kernel', 'pcb');
else if (k === 'STATE') {
    if (e.data?.to === 'READY')
        path('pcb', 'sched');
    else if (e.data?.to === 'RUNNING')
        path('sched', 'cpu');
    else if (e.data?.to === 'WAITING')
        hot.add('pcb');
    else
        hot.add('pcb');
}
else if (k === 'DISPATCH' || k === 'CTX_SWITCH' || k === 'PREEMPT')
    path('sched', 'cpu');
else if (e.subsystem === 'CPU')
    hot.add('cpu');
else if (k === 'MEM_ALLOC' || k === 'MEM_FREE' || k === 'MEM_FAIL') {
    path('pcb', 'mmu');
    path('mmu', 'ram');
}
else if (e.subsystem === 'MEMORY') {
    path('cpu', 'mmu');
    path('mmu', 'ram');
    if (['PAGE_FAULT', 'PAGE_IN', 'EVICT', 'WRITEBACK'].includes(k))
        path('ram', 'disk');
}
else if (e.subsystem === 'IO' || e.subsystem === 'DISK') {
    path('kernel', 'io');
    path('io', 'disk');
}
else if (k.startsWith('RESOURCE') || k.startsWith('DEADLOCK')) {
    path('kernel', 'locks');
    path('locks', 'pcb');
}
else if (e.subsystem === 'SCHEDULER')
    hot.add('sched');
else if (k !== 'CLOCK')
    hot.add('kernel'); }; e.forEach(eventRoute); const chosen = focus.kind === 'node' ? focus.id : ''; const selectedEvent = s.events.find(x => x.id === eventId); if (selectedEvent)
    eventRoute(selectedEvent); return `<div class="topology ${s.clock.running ? 'moving' : ''}"><svg viewBox="0 0 770 452" role="img" aria-label="Interactive OS architecture map"><defs><pattern id="dotgrid" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".8" fill="#303649"/></pattern><filter id="glow"><feGaussianBlur stdDeviation="3" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter><marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" fill="#69728c"/></marker></defs><rect width="770" height="452" fill="url(#dotgrid)" opacity=".45"/><text x="24" y="26" class="zone">01 · USER</text><text x="188" y="26" class="zone">02 · KERNEL SPACE</text><text x="565" y="26" class="zone">03 · HARDWARE</text><path d="M169 35V430M550 35V430" class="zoneLine"/>${paths.map(([a, b, d], i) => { const on = hotPaths.has(a + ':' + b) && s.ext.power === 'ON'; const c = nodes.find(n => n.id === b).c; return `<path d="${d}" id="edge${i}" fill="none" stroke="${on ? c : '#333d55'}" stroke-width="${on ? 2 : 1.3}" marker-end="url(#arr)" ${on ? 'class="hotedge"' : ''}/>${on && s.clock.running ? `<circle r="3.5" fill="${c}" filter="url(#glow)">${s.clock.running ? `<animateMotion dur="${(.56 + i % 3 * .07) / speed}s" repeatCount="indefinite" path="${d}"/>` : ''}</circle>` : ''}`; }).join('')}${nodes.map(n => { const on = hot.has(n.id) && s.ext.power === 'ON'; return `<g data-do="node:${n.id}" class="mapnode ${on ? 'hot' : ''} ${chosen === n.id ? 'picked' : ''}" tabindex="0" role="button" aria-label="Inspect ${n.title}" style="--node:${n.c}"><rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="11" class="nodebox"/><circle cx="${n.x + 12}" cy="${n.y + 13}" r="3" fill="${on ? n.c : '#3d475c'}"/><text x="${n.x + 23}" y="${n.y + 17}" class="nodetitle">${n.title}</text><text x="${n.x + 12}" y="${n.y + 42}" fill="${n.c}" class="nodesymbol">${n.symbol}</text><text x="${n.x + 38}" y="${n.y + 40}" class="nodesub">${esc(n.sub())}</text>${n.id === 'cpu' ? s.cores.map((c, i) => `<rect x="${n.x + 12 + i * (154 / s.cores.length)}" y="${n.y + 61}" width="${154 / s.cores.length - 4}" height="27" rx="4" fill="${c.runningPid !== null ? color(c.runningPid) : '#293147'}" opacity="${c.runningPid !== null ? '.95' : '.5'}"/>`).join('') : n.id === 'ram' ? s.memory.frames.slice(0, 64).map((p, i) => `<rect x="${n.x + 12 + (i % 16) * 9.6}" y="${n.y + 56 + Math.floor(i / 16) * 7}" width="7" height="5" rx="1" fill="${p === null ? '#2c354d' : color(p)}"/>`).join('') : n.id === 'pcb' || n.id === 'user' || n.id === 'sched' ? active().filter(p => n.id !== 'sched' || p.pcb.state === 'READY').slice(0, 9).map((p, i) => `<circle cx="${n.x + 15 + i * 11}" cy="${n.y + 62}" r="4" fill="${color(p.pid)}"/>`).join('') : ''}</g>`; }).join('')}</svg>${s.ext.power !== 'ON' ? `<div class="poweroverlay"><b>${s.ext.power === 'OFF' ? 'SYSTEM OFF' : esc(BOOT_STAGES[s.ext.bootStage])}</b>${s.ext.power === 'OFF' ? btn('⏻ Power on', 'boot', 'primary') : bar((s.ext.bootStage + 1) / 7 * 100)}</div>` : ''}</div><div class="mapfoot"><span><i class="legenddot" style="background:var(--violet)"></i> Kernel</span><span><i class="legenddot" style="background:var(--cyan)"></i> Memory</span><span><i class="legenddot" style="background:var(--green)"></i> CPU</span><span><i class="legenddot" style="background:var(--orange)"></i> I/O</span><span class="muted">Click a component to inspect</span></div>`; }
function cores() { return `<div class="cores">${s.cores.map(c => { const p = s.processes.find(p => p.pid === c.runningPid); return `<button data-do="core:${c.id}" class="core ${p ? 'busy' : ''} ${p && selected === p.pid ? 'chosen' : ''}" style="--p:${p ? color(p.pid) : '#526078'}"><div><small>CORE ${String(c.id).padStart(2, '0')}</small><b>${c.phase}</b></div><strong>${p ? 'P' + p.pid : '—'}</strong><div class="instruction">${esc(c.ir || 'waiting for work')}</div>${bar(p ? 100 * (p.pcb.burst - p.pcb.burstRemaining) / p.pcb.burst : 0, 'var(--p)')}<div class="corefoot"><span>PC ${p?.pcb.pc ?? 0}</span><span>${c.busyTicks} exec</span></div></button>`; }).join('')}</div>`; }
function ram() { return `<div class="memorytop"><b>${resident()} / ${s.memory.totalFrames} frames</b><span>${PAGE_SIZE} B / frame</span></div>${bar(resident() / s.memory.totalFrames * 100)}<div class="ramgrid">${s.memory.frames.map((pid, i) => `<button data-do="frame:${i}" class="frame ${pid !== null ? 'occupied' : ''} ${s.events.some(e => e.tick === s.clock.tick && e.data?.frame === i) ? 'fresh' : ''} ${pid !== null && selected === pid ? 'selected' : ''}" style="--p:${pid === null ? '#222b40' : color(pid)}" title="Frame ${i}: ${pid === null ? 'free' : 'P' + pid}">${String(i).padStart(2, '0')}</button>`).join('')}</div><div class="minirow"><span>FREE <b>${s.memory.totalFrames - resident()}</b></span><span>FAULTS <b>${s.ext.faults}</b></span><span>TLB <b>${s.ext.tlbHits}/${s.ext.accesses}</b></span></div>`; }
function queues() { const groups = [['NEW', s.processes.filter(p => p.pcb.state === 'NEW')], ['READY', orderedReady(s)], ['RUNNING', s.processes.filter(p => p.pcb.state === 'RUNNING')], ['WAITING', s.processes.filter(p => p.pcb.state === 'WAITING')], ['TERMINATED', s.processes.filter(p => p.pcb.state === 'TERMINATED')]]; return `<div class="queues">${groups.map(([st, ps]) => `<div class="queue"><div><i class="legenddot" style="background:${stateColor[st]}"></i>${st}<b>${ps.length}</b></div><div class="tokens">${ps.slice(-12).map(p => token(p.pid)).join('') || '<span class="muted">empty</span>'}${ps.length > 12 ? `<small>+${ps.length - 12}</small>` : ''}</div></div>`).join('')}</div>`; }
function gantt() { const end = Math.max(20, s.clock.tick), start = Math.max(0, end - 32), span = end - start; return `<div class="gantt"><div class="ganttaxis"><span></span><div>${Array.from({ length: 9 }, (_, i) => `<span>${Math.round(start + span * i / 8)}</span>`).join('')}</div></div>${s.cores.map(c => `<div class="ganttrow"><span>C${c.id}</span><div class="track">${s.gantt.filter(g => g.core === c.id && g.end > start).map(g => `<button data-do="${g.pid >= 0 ? 'pid:' + g.pid : 'core:' + c.id}" style="left:${(Math.max(start, g.start) - start) / span * 100}%;width:${(g.end - Math.max(start, g.start)) / span * 100}%;background:${g.kind === 'RUN' ? color(g.pid) : g.kind === 'CTX' ? '#dca75d' : '#31394d'}" title="${g.kind} ${g.pid >= 0 ? 'P' + g.pid : ''} [${g.start}, ${g.end})">${g.kind === 'RUN' && g.end - g.start >= 2 ? 'P' + g.pid : g.kind === 'CTX' ? '↔' : ''}</button>`).join('')}</div></div>`).join('')}</div>`; }
function events() { const list = s.events.filter(e => logFilter === 'ALL' || e.subsystem === logFilter).slice(-70).reverse(); return `<div class="eventlist">${list.map(e => `<button class="event ${e.level === 'error' ? 'error' : ''} ${eventId === e.id ? 'chosen' : ''}" data-do="event:${e.id}"><time>t${e.tick}</time><b class="sub-${e.subsystem}">${e.subsystem}</b><span>${esc(e.message)}</span></button>`).join('')}</div>`; }
function graphMini() { return `<div class="resource-mini">${s.resources.map(r => `<button data-do="resource:${r.id}"><span class="resourceicon">⌘</span><span><b>${esc(r.name)}</b><small>${r.heldBy === null ? 'Available' : 'Held by P' + r.heldBy}</small></span><strong class="${r.waiting.length ? 'red' : 'green'}">${r.waiting.length} wait</strong></button>`).join('')}</div>`; }
function overview() { return heading('01 / SYSTEM OBSERVATORY', 'Inside the machine', 'Explore the virtual computer in motion.') + `<div class="overviewgrid">${panel('System topology', topology(), '<span class="tag">EVENT DRIVEN</span>', 'topomap')}${panel('CPU fabric', cores() + `<div class="overviewchart"><small>CORE UTILIZATION · LAST 48 TICKS</small>${spark(s.history.map(x => x.util), 1, 'var(--green)')}</div>`, btn('Open ↗', 'view:cpu', 'tiny'), 'corepanel')}${panel('Physical memory', ram() + `<div class="overviewchart"><small>FRAME OCCUPANCY</small>${spark(s.ext.memoryHistory.map(x => x.used), s.memory.totalFrames)}</div>`, btn('Open ↗', 'view:memory', 'tiny'), 'ramPanel')}${panel('Process state flow', queues(), btn('Inspect ↗', 'view:cpu', 'tiny'), 'queuePanel')}${panel('Execution timeline', gantt(), '<span class="tag">PER CORE / TICKS</span>', 'ganttPanel')}${panel('Resource bus', graphMini(), btn('Graph ↗', 'view:resources', 'tiny'), 'resPanel')}${panel('Kernel event stream', events(), btn('Filter', 'logdialog', 'tiny'), 'logPanel')}</div>`; }
function processTable() { let ps = s.processes.filter(p => procFilter === 'ALL' || p.pcb.state === procFilter).slice(-80); return `<div class="filters">${['ALL', 'NEW', 'READY', 'RUNNING', 'WAITING', 'TERMINATED'].map(x => btn(x, 'procfilter:' + x, procFilter === x ? 'current tiny' : 'tiny')).join('')}</div><div class="tablewrap"><table><thead><tr><th>PID / NAME</th><th>STATE</th><th>CORE</th><th>PRI</th><th>BURST</th><th>WAIT</th><th>FRAMES</th></tr></thead><tbody>${ps.map(p => `<tr data-do="pid:${p.pid}" tabindex="0" class="${selected === p.pid ? 'chosen' : ''}"><td><i class="legenddot" style="background:${color(p.pid)}"></i><b>P${p.pid}</b> ${esc(p.name)}</td><td style="color:${stateColor[p.pcb.state]}">${p.pcb.state}${p.pcb.waitReason ? ' / ' + p.pcb.waitReason : ''}</td><td>${p.pcb.core ?? '—'}</td><td>${p.pcb.priority}</td><td>${p.pcb.burstRemaining}/${p.pcb.burst}${bar((1 - p.pcb.burstRemaining / p.pcb.burst) * 100, color(p.pid))}</td><td>${p.pcb.waitTime}</td><td>${s.memory.frames.filter(x => x === p.pid).length}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No processes. Start one or load a scenario.</td></tr>'}</tbody></table></div>`; }
function cpuView() { const m = computeMetrics(s); return heading('02 / PROCESSOR LAB', 'CPU & process scheduling', 'Follow dispatch, execution and context switching.') + `<div class="labgrid">${panel('Scheduler controls', `<div class="controlrow">${select('algorithm', ALGORITHMS.map(a => [a.id, a.name]), s.sched.algorithm)}${select('corecount', [1, 2, 4, 8].map(n => [String(n), n + ' cores']), String(s.cores.length))}${select('quantum', [1, 2, 3, 4, 5, 6, 8, 10, 20].map(n => [String(n), 'q = ' + n]), String(s.sched.quantum))}${select('overhead', [0, 1, 2, 3, 4, 5].map(n => [String(n), 'switch ' + n + 't']), String(s.sched.ctxOverhead))}${select('aging', [0, 2, 4, 8, 16].map(n => [String(n), n ? 'aging ' + n + 't' : 'aging off']), String(s.sched.aging))}</div><div class="hint">${esc(ALGORITHMS.find(a => a.id === s.sched.algorithm)?.rule)}</div><div class="controlrow">${btn('＋ New process', 'new', 'primary')}${btn('Compare algorithms', 'compare')}${btn('Context switch', 'switch')}</div>`, '', 'span2')}${panel('CPU fabric', cores(), '', 'span2')}${panel('Process queues', queues(), '', 'span2')}${panel('Gantt / execution history', gantt(), '', 'span2')}${panel('Process table', processTable(), '', 'span2')}${panel('Instruction datapath', `<div class="pipelinegrid">${s.cores.map(c => { const p = s.processes.find(p => p.pid === c.runningPid); const next = p ? decode(p.pid, p.pcb.pc, p.pcb.burst).text : '—'; return `<button data-do="core:${c.id}" class="pipeline"><small>CORE ${c.id}</small><div><span><small>NEXT FETCH</small><b>${esc(next)}</b></span><i>→</i><span><small>LAST RETIRED</small><b>${esc(c.ir || '—')}</b></span><i>→</i><span><small>REGISTER FILE</small><b>${c.changed.join(' · ') || '—'}</b></span></div></button>`; }).join('')}</div><div class="hint">One modeled instruction retires per execution tick; no overlapping hardware pipeline is simulated.</div>`, '', 'span2')}${panel('Scheduling decisions', `<div class="decisionlist">${s.sched.decisions.slice(-8).reverse().map(d => `<button data-do="pid:${d.pid}"><small>t${d.tick} · CORE ${d.core}</small><b>P${d.pid}</b><span>${esc(d.reason)}</span></button>`).join('') || '<div class="empty">No scheduling decisions yet.</div>'}</div>`)}${panel('Performance', `<div class="stats"><div><small>UTILIZATION</small><b>${fmt(m.cpuUtil * 100)}%</b>${spark(s.history.map(x => x.util), 1, 'var(--green)')}</div><div><small>READY QUEUE</small><b>${m.readyLen}</b>${spark(s.history.map(x => x.queue), Math.max(1, ...s.history.map(x => x.queue)), 'var(--yellow)')}</div><div><small>AVG WAIT</small><b>${fmt(m.avgWaiting)}t</b></div><div><small>AVG TURNAROUND</small><b>${fmt(m.avgTurnaround)}t</b></div><div><small>CONTEXT SWITCHES</small><b>${m.ctxSwitches}</b></div><div><small>COMPLETED</small><b>${m.completed}</b></div></div>`)}${panel('Kernel event stream', events(), '', 'span2')}</div>`; }
function memoryView() { const t = s.ext.lastTranslation; const p = proc(); const pages = s.ext.pages.filter(x => !p || x.pid === p.pid); return heading('03 / MEMORY LAB', 'Memory & address translation', 'Inspect physical frames, page mappings and faults.') + `<div class="labgrid">${panel('Virtual address path', `<div class="translation"><div><small>VIRTUAL ADDRESS</small><b>${t?.address ?? '—'}</b><span>${t ? 'P' + t.pid : 'Select process'}</span></div><i>→</i><div><small>MMU</small><b>${t?.vpn ?? '—'} : ${t?.offset ?? '—'}</b><span>page : offset</span></div><i>→</i><div><small>TLB / TABLE</small><b>${t ? esc(t.outcome) : '—'}</b><span>${s.ext.tlbHits} hits · ${s.ext.tlbMisses} misses</span></div><i>→</i><div><small>PHYSICAL ADDRESS</small><b>${t?.frame != null ? t.frame * PAGE_SIZE + t.offset : '—'}</b><span>${t?.frame != null ? 'frame ' + t.frame + ' · word ' + (t.value ?? '—') : 'not resident'}</span></div></div><div class="controlrow">${btn('Read address', 'address', 'primary')}${btn('Write address', 'writeaddress')}${btn('Force page fault', 'fault') + btn(s.ext.traceInstructions ? 'Auto trace: ON' : 'Auto trace: OFF', 'trace', s.ext.traceInstructions ? 'current' : '')}${select('policy', [['FIFO', 'FIFO'], ['LRU', 'LRU'], ['CLOCK', 'Clock']], s.ext.policy)}</div>`, '', 'span2')}${panel('Physical RAM', ram(), '', 'span2')}${panel('Page table', `<div class="tablewrap"><table><thead><tr><th>PID</th><th>VPN</th><th>FRAME</th><th>RESIDENT</th><th>DIRTY</th><th>LAST</th></tr></thead><tbody>${pages.map(p => `<tr data-do="page:${p.pid}:${p.vpn}" tabindex="0"><td style="color:${color(p.pid)}">P${p.pid}</td><td>${p.vpn}</td><td>${p.frame ?? '—'}</td><td class="${p.frame !== null ? 'green' : 'yellow'}">${p.frame !== null ? 'YES' : 'NO'}</td><td>${p.dirty ? '1' : '0'}</td><td>t${p.accessed}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Create a process to allocate pages.</td></tr>'}</tbody></table></div>`, btn('All pages', 'allpages', 'tiny'))}${panel('Translation lookaside buffer', `<div class="tlbgrid">${Array.from({ length: 8 }, (_, i) => { const e = s.ext.tlb[i]; return `<button data-do="${e ? 'page:' + e.pid + ':' + e.vpn : 'node:mmu'}" class="tlbcell ${e ? 'occupied' : ''}"><small>ENTRY ${i}</small><b>${e ? 'P' + e.pid + ' : ' + e.vpn : 'EMPTY'}</b><span>${e ? '→ F' + e.frame : '—'}</span></button>`; }).join('')}</div><div class="minirow"><span>HITS <b>${s.ext.tlbHits}</b></span><span>MISS <b>${s.ext.tlbMisses}</b></span><span>RATE <b>${s.ext.accesses ? Math.round(s.ext.tlbHits / s.ext.accesses * 100) : 0}%</b></span></div>`)}${panel('Paging pressure', `<div class="stats"><div><small>RESIDENT FRAMES</small><b>${resident()}</b>${spark(s.ext.memoryHistory.map(x => x.used), s.memory.totalFrames)}</div><div><small>PAGE FAULTS</small><b>${s.ext.faults}</b>${spark(s.ext.memoryHistory.map(x => x.faults), Math.max(1, s.ext.faults), 'var(--orange)')}</div><div><small>EVICTIONS</small><b>${s.ext.evictions}</b></div><div><small>DIRTY WRITEBACKS</small><b>${s.ext.writebacks}</b></div></div><div class="controlrow">${btn('Memory pressure', 'pressure', 'primary')}${btn('Replacement experiment', 'lab:pages')}</div>`)}${panel('Backing store / transfer queue', jobs())}${panel('Kernel event stream', events(), '', 'span2')}</div>`; }
function resourceGraph() { const involved = [...new Set(s.resources.flatMap(r => [...(r.heldBy === null ? [] : [r.heldBy]), ...r.waiting]))]; const pos = new Map(involved.map((p, i) => [p, { x: 65 + i * 560 / Math.max(1, involved.length - 1), y: 70 }])); const rx = (i) => 200 + i * 280; return `<svg class="resourcegraph" viewBox="0 0 690 310" role="img" aria-label="Resource allocation graph"><defs><marker id="grantarrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10Z" fill="#75e4a7"/></marker><marker id="waitarrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10Z" fill="#fa8091"/></marker></defs>${s.resources.map((r, i) => { const x = rx(i); return `${r.heldBy !== null && pos.has(r.heldBy) ? `<path d="M${x - 14} 219Q${x - 55} 145 ${pos.get(r.heldBy).x} 97" stroke="#75e4a7" fill="none" stroke-width="2" marker-end="url(#grantarrow)"/>` : ''}${r.waiting.map(p => `<path d="M${pos.get(p).x} 99Q${x + 70} 145 ${x + 14} 220" stroke="#fa8091" fill="none" stroke-width="2.6" stroke-dasharray="6 5" marker-end="url(#waitarrow)" class="${s.clock.running ? 'hotedge' : ''}"/>`).join('')}<g data-do="resource:${r.id}" tabindex="0" role="button"><rect x="${x - 66}" y="222" width="132" height="62" rx="10" fill="#181f31" stroke="${r.waiting.length ? '#fa8091' : '#52617c'}"/><text x="${x}" y="246" text-anchor="middle" fill="#e4e9f7" font-size="13">${esc(r.name)}</text><text x="${x}" y="266" text-anchor="middle" fill="#aab6ce" font-size="11">${r.heldBy === null ? 'FREE' : 'P' + r.heldBy}</text></g>`; }).join('')}${involved.map(p => { const x = pos.get(p).x; return `<g data-do="pid:${p}" tabindex="0" role="button"><circle cx="${x}" cy="70" r="30" fill="#151b2c" stroke="${s.ext.deadlocked.includes(p) ? '#fa8091' : color(p)}" stroke-width="3"/><text x="${x}" y="75" text-anchor="middle" fill="${color(p)}" font-size="13">P${p}</text></g>`; }).join('')}${!involved.length ? '<text x="345" y="85" text-anchor="middle" fill="#8290a9" font-size="14">Request a resource or create a deadlock</text>' : ''}</svg>`; }
function resourcesView() { return heading('04 / RESOURCE LAB', 'Locks & deadlocks', 'Inspect ownership, circular wait and recovery.') + `<div class="labgrid">${panel('Resource allocation graph', `<div class="deadbanner ${s.ext.deadlocked.length ? 'bad' : ''}"><b>${s.ext.deadlocked.length ? 'DEADLOCK DETECTED' : 'NO CIRCULAR WAIT'}</b><span>${s.ext.deadlocked.map(p => 'P' + p).join(' ↔ ') || 'Single-instance resource model'}</span></div>${resourceGraph()}<div class="mapfoot"><span class="green">→ allocation</span><span class="red">⇢ request</span><span>click nodes to inspect</span></div><div class="controlrow">${btn('Create deadlock', 'deadlock', 'danger')}${btn('Recover by terminating', 'resolve', 'primary')}${btn('Request resource', 'request')}${btn('Release resource', 'release')}</div>`, '', 'span2')}${panel('Resource ownership', graphMini())}${panel('Deadlock conditions', `<div class="conditionlist">${['Mutual exclusion', 'Hold and wait', 'No preemption', 'Circular wait'].map((x, i) => `<div><span>${x}</span><b class="${(i === 0 || i === 2 || i === 1 && s.resources.some(r => r.waiting.some(pid => s.resources.some(q => q.heldBy === pid))) || i === 3 && s.ext.deadlocked.length) ? 'yellow' : 'muted'}">${i === 0 || i === 2 ? 'MODEL RULE' : i === 3 ? s.ext.deadlocked.length ? 'PRESENT' : 'ABSENT' : s.resources.some(r => r.waiting.some(pid => s.resources.some(q => q.heldBy === pid))) ? 'PRESENT' : 'ABSENT'}</b></div>`).join('')}</div>${btn('Banker’s safety experiment', 'lab:banker', 'wide')}`)}${panel('Process state flow', queues(), '', 'span2')}${panel('Synchronization / race conditions', syncPanel(), '', 'span2')}${panel('Kernel events', events(), '', 'span2')}</div>`; }
function jobs() { return `<div class="joblist">${s.ext.jobs.map(j => `<button data-do="pid:${j.pid}"><span><b>${esc(j.device)}</b> · ${esc(j.operation)}</span><small>P${j.pid} / t${j.end}</small>${bar((s.clock.tick - j.start) / (j.end - j.start) * 100, 'var(--orange)')}</button>`).join('') || '<div class="empty">No pending transfers</div>'}</div><div class="minirow"><span>COMPLETED <b>${s.ext.ioDone}</b></span><span>IRQ <b>${s.ext.interrupts}</b></span></div>`; }
function syncPanel() { const z = s.ext.sync; return `<div class="syncdiagram"><div><small>THREAD A</small><b>${z.reads[0]}</b></div><i>⇄</i><div class="counter"><small>SHARED COUNTER</small><b>${z.counter}</b></div><i>⇄</i><div><small>THREAD B</small><b>${z.reads[1]}</b></div></div><div class="hint">${esc(z.result)} · ${z.locked ? 'mutex protected' : 'no mutex'} · step ${z.stage}/4</div><div class="controlrow">${btn('Race condition', 'race', 'danger')}${btn('With mutex', 'mutex', 'primary')}</div>`; }
function hardwareView() { return heading('05 / HARDWARE LAB', 'Boot, interrupts & storage', 'Follow device requests from syscall to completion.') + `<div class="labgrid">${panel('Computer startup', `<div class="bootsteps">${BOOT_STAGES.map((b, i) => `<div class="${s.ext.bootStage >= i ? 'done' : ''} ${s.ext.bootStage === i ? 'now' : ''}"><b>${i + 1}</b><span>${esc(b)}</span></div>`).join('')}</div><div class="controlrow">${btn('Power on', 'boot', 'primary')}${btn('Shut down', 'shutdown')}</div>`, '', 'span2')}${panel('Kernel mode & interrupt path', `<div class="translation"><div><small>USER</small><b>APP</b></div><i>→</i><div><small>TRAP / IRQ</small><b>${s.ext.interrupts}</b></div><i>→</i><div><small>PRIVILEGE</small><b>${s.ext.mode}</b></div></div><div class="hint">Last interrupt: ${esc(s.ext.lastInterrupt)}</div><div class="controlrow">${btn('getpid()', 'syscall')}${btn('Keyboard IRQ', 'irq', 'primary')}</div>`)}${panel('Device queues / DMA', jobs() + `<div class="controlrow">${btn('Disk request', 'device:Disk')}${btn('Printer request', 'device:Printer')}${btn('Keyboard request', 'device:Keyboard')}</div>`)}${panel('Virtual disk blocks', `<div class="memorytop"><b>${s.ext.disk.filter(x => x !== null).length}/48 blocks</b><span>1 KiB / block</span></div><div class="diskgrid">${s.ext.disk.map((f, i) => `<button data-do="disk:${i}" style="--p:${f ? palette[s.ext.files.findIndex(x => x.name === f) % palette.length] : '#242d40'}" class="frame ${f ? 'occupied' : ''}" title="${esc(f ?? 'Free')} · block ${i}">${i}</button>`).join('')}</div><div class="minirow"><span>HEAD <b>${s.ext.diskHead}</b></span><span>MOVEMENT <b>${s.ext.diskMoves}</b></span></div>${spark(s.ext.diskHistory, 48, 'var(--orange)')}`)}${panel('Virtual filesystem', `<div class="filelist">${s.ext.files.map(f => `<div><button data-do="file:${f.name}">▤ ${esc(f.name)} <small>${f.bytes / 1024} KiB</small></button>${btn('Read', 'readfile:' + f.name, 'tiny')}${btn('Delete', 'deletefile:' + f.name, 'tiny')}</div>`).join('') || '<div class="empty">No virtual files. Create one to see its allocated blocks.</div>'}</div><div class="controlrow">${btn('＋ Create file', 'newfile', 'primary')}${btn('Disk scheduling lab', 'lab:disk')}</div>`)}${panel('Kernel event stream', events(), '', 'span2')}</div>`; }
function inspector() { const p = proc(), kind = focus.kind, id = focus.id; let title = 'System inspector', body = ''; const kv = (rows) => `<dl class="kv">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`; if (kind === 'pid' && p) {
    const b = p.pcb, c = s.cores.find(c => c.id === b.core);
    title = `P${p.pid} / ${p.name}`;
    body = `<div class="inspecthero" style="--p:${color(p.pid)}"><small>PROCESS CONTROL BLOCK</small><b style="color:${stateColor[b.state]}">${b.state}</b><span>${b.waitReason ?? (b.core !== null ? 'Core ' + b.core : 'Not executing')}</span>${bar(100 * (b.burst - b.burstRemaining) / b.burst, color(p.pid))}</div>${kv([['Parent', b.ppid], ['Priority', b.priority], ['PC', b.pc], ['CPU time', b.cpuTime], ['Burst left', b.burstRemaining], ['Ready wait', b.waitTime], ['Blocked', b.blockedTime], ['Resident frames', s.memory.frames.filter(x => x === p.pid).length], ['Locks', b.owns.join(', ') || '—']])}<h3>REGISTERS</h3><div class="registers">${Object.entries(c?.regs ?? b.registers).map(([k, v]) => `<div class="${c?.changed.includes(k) ? 'changed' : ''}"><small>${k.toUpperCase()}</small><b>${v.toString(16).padStart(4, '0')}</b></div>`).join('')}</div><div class="inspectactions">${btn('Suspend', 'suspend')}${btn('Resume', 'resume')}${btn('Fork child', 'fork')}${btn('Terminate', 'kill', 'danger')}${btn('Set priority', 'priority')}${btn('Memory map', 'view:memory')}${btn('Request lock', 'request')}${btn('I/O request', 'io')}</div>`;
}
else if (kind === 'core') {
    const c = s.cores[Number(id)];
    title = `CPU core ${id}`;
    if (c) {
        body = `<div class="inspecthero"><small>EXECUTION UNIT</small><b>${c.phase}</b><span>${esc(c.ir || 'Idle')}</span></div>${kv([['Current PID', c.runningPid ?? '—'], ['Execution ticks', c.busyTicks], ['Idle ticks', c.idleTicks], ['Switch ticks', c.ctxTicks], ['Switch count', c.ctxCount], ['Quantum used', c.sliceUsed]])}<div class="registers">${Object.entries(c.regs).map(([k, v]) => `<div><small>${k}</small><b>${v.toString(16)}</b></div>`).join('')}</div>${c.runningPid !== null ? token(c.runningPid) : ''}${btn('Switch context', 'switch', 'wide')}`;
    }
}
else if (kind === 'frame' || kind === 'page') {
    const f = kind === 'frame' ? Number(id) : s.ext.pages.find(x => `${x.pid}:${x.vpn}` === id)?.frame;
    const pg = kind === 'page' ? s.ext.pages.find(x => `${x.pid}:${x.vpn}` === id) : s.ext.pages.find(x => x.frame === f);
    title = kind === 'frame' ? `RAM frame ${id}` : `Virtual page ${id}`;
    body = `<div class="inspecthero"><small>MEMORY LOCATION</small><b>${pg?.frame != null ? 'RESIDENT' : pg ? 'NONRESIDENT' : 'FREE'}</b><span>${pg ? 'P' + pg.pid : 'No owner'}</span></div>${kv([['Frame', pg?.frame ?? f ?? '—'], ['Address', f != null ? f * PAGE_SIZE : '—'], ['VPN', pg?.vpn ?? '—'], ['Dirty', pg?.dirty ? 'Yes' : 'No'], ['Referenced', pg?.ref ? 'Yes' : 'No'], ['Loaded at', pg?.loaded ?? '—'], ['Accessed at', pg?.accessed ?? '—'], ['Stored words', pg ? Object.entries(pg.words).map(([o, v]) => o + ':' + v).join(', ') || '—' : '—']])}${pg ? token(pg.pid) : ''}${btn('Open memory lab', 'view:memory', 'wide')}`;
}
else if (kind === 'resource') {
    const r = s.resources.find(x => x.id === id);
    title = r?.name ?? 'Resource';
    if (r)
        body = `<div class="inspecthero"><small>EXCLUSIVE LOCK</small><b>${r.heldBy === null ? 'FREE' : 'OWNED'}</b></div>${kv([['Owner', r.heldBy ?? '—'], ['Waiters', r.waiting.length]])}<div class="tokens">${r.heldBy !== null ? token(r.heldBy) : ''}${r.waiting.map(p => token(p)).join('')}</div>${btn('Request', 'request', 'wide')}${btn('Release', 'release', 'wide')}`;
}
else if (kind === 'event') {
    const e = s.events.find(x => x.id === Number(id));
    title = 'Event detail';
    if (e)
        body = `<div class="inspecthero"><small>${esc(e.subsystem)} / t${e.tick}</small><b>${esc(e.kind)}</b><span>${esc(e.message)}</span></div>${kv(Object.entries(e.data ?? {}))}${e.pid !== undefined ? token(e.pid) : ''}`;
}
else if (kind === 'file' || kind === 'disk') {
    const name = kind === 'disk' ? s.ext.disk[Number(id)] : id;
    const f = s.ext.files.find(x => x.name === name);
    title = kind === 'disk' ? `Disk block ${id}` : 'File metadata';
    body = f ? kv([['Name', f.name], ['Size', f.bytes + ' B'], ['Blocks', f.blocks.join(', ')], ['Owner', f.owner]]) : '<div class="empty">Unallocated disk block.</div>';
}
else if (kind === 'node') {
    const n = nodes.find(n => n.id === id);
    title = n?.title ?? 'System component';
    const details = { user: 'Applications request kernel services and execute on scheduled cores.', sys: 'A modeled trap enters privileged mode; the kernel returns control to user mode.', kernel: 'Coordinates processes, memory, devices, and resources using a single virtual clock.', pcb: 'The process control block stores the process state, saved registers and accounting.', sched: 'Chooses eligible processes according to the selected scheduling algorithm.', cpu: 'Each core retires one modeled instruction per tick when executing.', mmu: 'Splits virtual addresses and consults the TLB and per-process page tables.', ram: 'Physical frames hold resident pages and record ownership.', locks: 'Exclusive resources can block a process until their current owner releases them.', io: 'A request blocks the process; completion raises a modeled interrupt.', disk: 'Virtual storage tracks allocated blocks and simulated transfers.' };
    body = `<div class="inspecthero"><small>COMPONENT</small><b style="color:${n?.c}">${esc(n?.sub())}</b><span>${esc(details[id])}</span></div>${btn('Explore subsystem', `view:${['cpu', 'sched', 'pcb', 'user'].includes(id) ? 'cpu' : ['mmu', 'ram'].includes(id) ? 'memory' : id === 'locks' ? 'resources' : 'hardware'}`, 'wide')}`;
}
else {
    body = `<div class="inspecthero"><small>VIRTUAL COMPUTER</small><b>${s.ext.power}</b><span>${s.cores.length} cores · ${s.memory.totalFrames} frames</span></div>${kv([['Active processes', active().length], ['Ready queue', s.sched.ready.length], ['Waiting', s.processes.filter(p => p.pcb.state === 'WAITING').length], ['Page faults', s.ext.faults], ['I/O complete', s.ext.ioDone], ['Interrupts', s.ext.interrupts]])}<div class="inspectactivity"><small>CPU · EXECUTION ACTIVITY</small>${spark(s.history.map(h => h.util), 1, 'var(--green)')}<small>READY QUEUE DEPTH</small>${spark(s.history.map(h => h.queue), Math.max(1, ...s.history.map(h => h.queue)), 'var(--yellow)')}</div><div class="hint">Click a node, process, core, frame or event to inspect.</div>${btn('Start a custom process', 'new', 'wide primary')}`;
} return `<div class="asidehead"><small>03 / INSPECT</small><h2>${esc(title)}</h2></div><div class="inspectbody">${body}</div><div class="inspectorbottom"><h3>RECENT SIGNALS</h3>${s.events.slice(-5).reverse().map(e => `<button data-do="event:${e.id}"><i class="legenddot" style="background:${e.level === 'error' ? 'var(--red)' : 'var(--violet)'}"></i><span>${esc(e.kind)}</span><time>t${e.tick}</time></button>`).join('')}${btn('Reset selection', 'clear', 'wide')}</div>`; }
function numbers(v, max = 200) { const a = v.split(',').map(x => x.trim()).map(x => x === '' ? NaN : Number(x)); if (!a.length || a.length > max || a.some(x => !Number.isInteger(x) || x < 0 || x > 100000))
    throw Error('Enter comma-separated nonnegative integers'); return a; }
function computeLab() { const n = labInput; labStep = 0; if (lab === 'pages') {
    const a = numbers(n.refs, 60);
    if (!Number.isInteger(n.frames) || n.frames < 1 || n.frames > 12)
        throw Error('Frames must be 1–12');
    labResult = replacement(a, n.frames, n.policy);
}
else if (lab === 'allocation')
    labResult = { ...allocation(numbers(n.blocks, 30), numbers(n.requests, 30), n.policy), blocks: numbers(n.blocks, 30) };
else if (lab === 'banker')
    labResult = banker(numbers(n.available, 10), n.alloc.split(';').map(x => numbers(x, 10)), n.max.split(';').map(x => numbers(x, 10)));
else if (lab === 'segments') {
    const segs = n.segments.split(';').map(x => numbers(x, 2));
    if (segs.some(x => x.length !== 2 || x[1] < 1) || !Number.isInteger(n.segment) || n.segment < 0 || n.segment >= segs.length || !Number.isInteger(n.offset) || n.offset < 0)
        throw Error('Invalid segment or offset');
    const [base, limit] = segs[n.segment];
    labResult = { segs, base, limit, valid: n.offset < limit, physical: base + n.offset };
}
else {
    const req = numbers(n.disk, 60);
    if (req.some(x => x > 199) || n.head < 0 || n.head > 199 || !Number.isInteger(n.head))
        throw Error('Use cylinders 0–199');
    labResult = diskSchedule(req, n.head, n.policy);
} }
function labView() { const n = labInput; let body = ''; const r = labResult; if (lab === 'pages') {
    body = `<div class="labforms">${field('refs', 'Reference string', n.refs, 'text')}${field('frames', 'Frames', n.frames, 'number', 1, 12)}${select('labpolicy', ['FIFO', 'LRU', 'OPT', 'CLOCK'].map(x => [x, x]), n.policy)}</div>${r ? `<div class="stats"><div><small>FAULTS / TOTAL</small><b>${r.faults}</b></div><div><small>HITS / TOTAL</small><b>${r.hits}</b></div></div><div class="refgrid">${r.steps.map((x, i) => `<button data-do="labstep:${i}" class="refcol ${i === labStep ? 'chosen' : ''}"><b>${x.page}</b>${x.frames.map((f) => `<span>${f ?? '–'}</span>`).join('')}<small class="${x.hit ? 'green' : 'red'}">${x.hit ? 'HIT' : 'FAULT'}</small></button>`).join('')}</div><div class="hint">Step ${labStep + 1}: page ${r.steps[labStep]?.page} · ${r.steps[labStep]?.hit ? 'hit' : 'fault'} · victim ${r.steps[labStep]?.victim ?? 'none'}</div>` : ''}`;
}
else if (lab === 'allocation') {
    const step = r?.steps[labStep];
    body = `<div class="labforms">${field('blocks', 'Free block sizes', n.blocks, 'text')}${field('requests', 'Allocation requests', n.requests, 'text')}${select('labpolicy', ['FIRST', 'BEST', 'WORST', 'NEXT'].map(x => [x, x + ' fit']), n.policy)}</div>${step ? `<div class="allocbars">${step.free.map((v, i) => `<div><span>Block ${i + 1} · ${v} free</span>${bar(v / Math.max(1, r.blocks[i]) * 100, step.at === i ? 'var(--yellow)' : 'var(--cyan)')}</div>`).join('')}</div><div class="hint">Request ${step.n} → ${step.at < 0 ? 'allocation failed' : 'block ' + (step.at + 1)}</div>` : ''}`;
}
else if (lab === 'banker') {
    body = `<div class="labforms">${field('available', 'Available vector', n.available, 'text')}${field('alloc', 'Allocation rows (; separated)', n.alloc, 'text')}${field('max', 'Maximum demand rows', n.max, 'text')}</div>${r ? `<div class="deadbanner ${r.safe ? '' : 'bad'}"><b>${r.safe ? 'SAFE STATE' : 'UNSAFE STATE'}</b><span>${r.sequence.map((p) => 'P' + p).join(' → ') || 'No safe sequence'}</span></div><div class="tablewrap"><table><thead><tr><th>PROCESS</th><th>NEED</th><th>FINISHED BY THIS STEP</th></tr></thead><tbody>${r.need.map((row, i) => `<tr><td>P${i}</td><td>${row.join(' / ')}</td><td>${r.sequence.slice(0, labStep + 1).includes(i) ? 'YES' : 'NO'}</td></tr>`).join('')}</tbody></table></div><div class="hint">Work vector: ${r.steps[labStep]?.work.join(', ') ?? n.available} · unsafe does not necessarily mean deadlocked.</div>` : ''}`;
}
else if (lab === 'segments') {
    body = `<div class="labforms">${field('segments', 'Segments: base,limit; ...', n.segments, 'text')}${field('segment', 'Segment number', n.segment, 'number', 0, 20)}${field('offset', 'Byte offset', n.offset, 'number', 0, 100000)}</div>${r ? `<div class="translation"><div><small>LOGICAL</small><b>${n.segment}:${n.offset}</b></div><i>→</i><div><small>BOUNDS CHECK</small><b>${r.valid ? 'PASS' : 'FAULT'}</b><span>offset &lt; ${r.limit}</span></div><i>→</i><div><small>PHYSICAL ADDRESS</small><b>${r.valid ? r.physical : 'DENIED'}</b><span>base ${r.base} + offset</span></div></div><div class="allocbars">${r.segs.map((x, i) => `<div><span>Segment ${i} · base ${x[0]} · limit ${x[1]}</span>${bar(x[1] / Math.max(...r.segs.map((v) => v[1])) * 100, i === n.segment ? 'var(--yellow)' : 'var(--cyan)')}</div>`).join('')}</div>` : ''}`;
}
else {
    const order = r ? [n.head, ...r.order] : [];
    body = `<div class="labforms">${field('disk', 'Request cylinders', n.disk, 'text')}${field('head', 'Initial head', n.head, 'number', 0, 199)}${select('labpolicy', ['FCFS', 'SSTF', 'SCAN', 'CSCAN'].map(x => [x, x]), n.policy)}</div>${r ? `<div class="stats"><div><small>TOTAL SEEK DISTANCE</small><b>${r.distance}</b></div><div><small>HEAD POSITION</small><b>${order[Math.min(labStep + 1, order.length - 1)]}</b></div></div><svg class="diskplot" viewBox="0 0 650 240"><path d="M35 20V215H630" stroke="#46516a" fill="none"/>${[0, 50, 100, 150, 199].map(v => `<text x="${35 + v / 199 * 590}" y="233" text-anchor="middle" fill="#9aa8c0" font-size="12">${v}</text>`).join('')}<polyline points="${order.map((v, i) => `${35 + v / 199 * 590},${20 + i * 190 / Math.max(1, order.length - 1)}`).join(' ')}" fill="none" stroke="#495574" stroke-width="2"/><polyline points="${order.slice(0, labStep + 2).map((v, i) => `${35 + v / 199 * 590},${20 + i * 190 / Math.max(1, order.length - 1)}`).join(' ')}" fill="none" stroke="#43d9e8" stroke-width="3"/>${order.map((v, i) => `<circle cx="${35 + v / 199 * 590}" cy="${20 + i * 190 / Math.max(1, order.length - 1)}" r="4" fill="${i <= labStep + 1 ? '#43d9e8' : '#495574'}"/>`).join('')}</svg>` : ''}`;
} return heading('06 / ALGORITHM LAB', 'Experiments', 'Independent, step-by-step algorithm sandboxes.') + `<div class="labgrid">${panel('Choose experiment', `<div class="controlrow">${[['pages', 'Page replacement'], ['allocation', 'Memory allocation'], ['banker', 'Banker’s algorithm'], ['disk', 'Disk scheduling'], ['segments', 'Segmentation']].map(([v, t]) => btn(t, 'lab:' + v, lab === v ? 'current' : '')).join('')}</div><p class="hint">These experiments use independent data and do not mutate the live operating system.</p>`, '', 'span2')}${panel('Interactive experiment', body + `<div class="controlrow">${btn('Calculate', 'labcalc', 'primary')}${lab !== 'segments' ? btn('← Previous', 'labprev') + btn('Next step →', 'labnext') : ''}</div>`, '', 'span2')}${panel('Model notes', '<div class="hint">Page replacement: OPT uses known future references. Allocation: variable-size free blocks, no compaction. Banker: safety test with multiple resource instances. Disk: cylinders 0–199, upward initial direction. Segmentation: separate base/limit model, not combined with paging.</div>', '', 'span2')}</div>`; }
function save() { history.push(structuredClone(s)); if (history.length > 80)
    history.shift(); }
function perform(a, p, auto = true) { save(); s = dispatch(s, a, p); notice = ''; const last = s.events.at(-1); if (last?.kind === 'REJECTED')
    notice = last.message;
else if (auto && s.ext.power !== 'OFF')
    s = setRunning(s, true); if (a === 'SHUTDOWN')
    s = setRunning(s, false); render(); scheduleTimer(); }
function step() { save(); s = tick(s); notice = ''; render(); }
function scheduleTimer() { if (timer !== undefined)
    window.clearInterval(timer); timer = undefined; if (s.clock.running)
    timer = window.setInterval(() => { if (view === 'labs' || $('dialog').open || ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName ?? ''))
        return; step(); if (s.ext.power === 'ON' && !active().length && !s.arrivals.length && !s.pending.length && !s.ext.jobs.length && !s.ext.sync.active) {
        s = setRunning(s, false);
        render();
        scheduleTimer();
    } }, Math.round(850 / speed)); }
function choose(pid) { selected = pid; focus = { kind: 'pid', id: String(pid) }; }
function changeView(v) { if (v === 'labs') {
    s = setRunning(s, false);
    scheduleTimer();
} view = v; eventId = -1; $('main').scrollTop = 0; render(); }
function dialog(title, html, submit, fn) { const d = $('dialog'); d.innerHTML = `<form id="modalform"><div class="dialoghead"><h2>${esc(title)}</h2><button type="button" data-do="close">×</button></div><div class="dialogbody">${html}</div><div class="dialogfoot"><button type="button" data-do="close">Cancel</button><button class="primary" type="submit">${esc(submit)}</button></div></form>`; d.querySelectorAll('input,select,textarea').forEach(el => { if (el.id)
    el.setAttribute('name', el.id); }); d.showModal(); $('modalform').addEventListener('submit', e => { e.preventDefault(); try {
    fn(new FormData(e.target));
    d.close();
}
catch (err) {
    let x = d.querySelector('.modalerror');
    if (!x) {
        x = document.createElement('p');
        x.className = 'modalerror';
        d.querySelector('.dialogbody').appendChild(x);
    }
    x.textContent = err.message;
} }); }
function getPid(f) { const n = Number(f.get('pid')); if (!s.processes.some(p => p.pid === n && p.pcb.state !== 'TERMINATED'))
    throw Error('Choose a live process'); return n; }
function pidSelect() { return select('pid', active().map(p => [String(p.pid), `P${p.pid} · ${p.name} · ${p.pcb.state}`]), String(selected ?? active()[0]?.pid ?? '')); }
function newProcess() { dialog('Create a process', field('name', 'Process name', 'App-' + s.nextPid, 'text') + field('burst', 'CPU burst / ticks', 18, 'number', 2, 99) + field('priority', 'Priority / 1 = highest', 3, 'number', 1, 9) + field('pages', 'Initial resident pages', 4, 'number', 1, 16), 'Start process', f => { perform('START_PROCESS', { spec: { name: String(f.get('name')), burst: Number(f.get('burst')), priority: Number(f.get('priority')), memPages: Number(f.get('pages')) } }); }); }
function doAction(a) { const [k, ...parts] = a.split(':'), id = parts.join(':'); if (k === 'view') {
    changeView(id);
    return;
} if (k === 'pid') {
    choose(Number(id));
    render();
    return;
} if (k === 'node' || k === 'core' || k === 'frame' || k === 'page' || k === 'resource' || k === 'event' || k === 'file' || k === 'disk') {
    focus = { kind: k, id };
    if (k === 'core') {
        const p = s.cores[Number(id)]?.runningPid;
        if (p != null)
            selected = p;
    }
    if (k === 'frame') {
        selected = s.memory.frames[Number(id)] ?? null;
    }
    if (k === 'page')
        selected = Number(parts[0]);
    if (k === 'event') {
        eventId = Number(id);
        const e = s.events.find(x => x.id === eventId);
        if (e?.pid !== undefined)
            selected = e.pid;
    }
    render();
    return;
} if (k === 'procfilter') {
    procFilter = id;
    render();
    return;
} if (k === 'log') {
    logFilter = id;
    render();
    return;
} if (k === 'logdialog') {
    dialog('Filter events', select('subsystem', ['ALL', 'USER', 'SYSCALL', 'KERNEL', 'SCHEDULER', 'CPU', 'MEMORY', 'IO', 'DISK'].map(x => [x, x]), logFilter), 'Apply', f => { logFilter = String(f.get('subsystem')); render(); });
    return;
} if (k === 'lab') {
    lab = id;
    labInput.policy = id === 'pages' ? 'LRU' : id === 'allocation' ? 'FIRST' : id === 'disk' ? 'SSTF' : '';
    computeLab();
    changeView('labs');
    return;
} if (k === 'labstep') {
    labStep = Number(id);
    render();
    return;
} if (k === 'labcalc') {
    try {
        computeLab();
        notice = 'Experiment calculated';
    }
    catch (e) {
        notice = e.message;
    }
    render();
    return;
} if (k === 'labprev' || k === 'labnext') {
    const max = lab === 'disk' ? (labResult?.order.length ?? 1) - 1 : (labResult?.steps.length ?? 1) - 1;
    labStep = Math.max(0, Math.min(max, labStep + (k === 'labnext' ? 1 : -1)));
    render();
    return;
} if (k === 'trace') {
    perform('SET_TRACE', { value: s.ext.traceInstructions ? 0 : 1 }, false);
    return;
} if (k === 'run') {
    s = setRunning(s, !s.clock.running);
    render();
    scheduleTimer();
    return;
} if (k === 'step') {
    s = setRunning(s, false);
    step();
    scheduleTimer();
    return;
} if (k === 'back') {
    if (history.length) {
        s = history.pop();
        s = setRunning(s, false);
        selected = null;
        focus = { kind: 'system', id: '' };
        notice = 'Restored previous simulation checkpoint';
    }
    render();
    scheduleTimer();
    return;
} if (k === 'reset') {
    save();
    s = dispatch(createInitialState(42, s.cores.length), 'SET_TRACE', { value: 1 });
    selected = null;
    focus = { kind: 'system', id: '' };
    eventId = -1;
    notice = 'Fresh virtual machine';
    render();
    scheduleTimer();
    return;
} if (k === 'fullscreen') {
    if (document.fullscreenElement)
        void document.exitFullscreen();
    else
        void document.documentElement.requestFullscreen().catch(() => { });
    return;
} if (k === 'clear' || k === 'allpages') {
    selected = null;
    eventId = -1;
    focus = { kind: 'system', id: '' };
    render();
    return;
} if (k === 'close') {
    $('dialog').close();
    return;
} if (k === 'help') {
    dialog('How to use Kernel Pulse', '<p>Start a process or load a preset. Click any process, core, frame, resource, event or topology node to inspect it. Switch labs without resetting the virtual machine.</p><p>Run/Pause controls time. Step advances one tick. Back restores one of the last 80 checkpoints. Experiments are independent from the main simulation.</p><p>This is a deterministic educational model, not a real kernel. File contents, hardware registers and device transfers are simplified. No network requests or host OS access are required.</p>', 'Close', () => { });
    return;
} if (k === 'new') {
    newProcess();
    return;
} if (k === 'custom') {
    dialog('Custom workload', '<p>One process per line: name, arrival, burst, priority, resident pages.</p><textarea id="workload" rows="6">Editor,0,14,3,4\nBrowser,2,18,2,5\nCompiler,4,20,4,3</textarea>', 'Load workload', f => { const rows = String(f.get('workload')).trim().split('\n').map(line => { const [name, a, b, p, m] = line.split(',').map(x => x.trim()); const vals = [a, b, p, m].map(Number); if (!/^[\w.-]{1,14}$/.test(name) || vals.some(x => !Number.isInteger(x)) || vals[0] < 0 || vals[0] > 300 || vals[1] < 2 || vals[1] > 99 || vals[2] < 1 || vals[2] > 9 || vals[3] < 1 || vals[3] > 16)
        throw Error('Invalid workload row: ' + line); return { name, arrival: vals[0], burst: vals[1], priority: vals[2], memPages: vals[3] }; }); if (rows.length > 40)
        throw Error('Maximum 40 processes'); save(); s = runScenario({ id: 'custom', name: 'Custom', description: '', actions: [], setup: { processes: rows, cores: s.cores.length, algorithm: s.sched.algorithm, quantum: s.sched.quantum, ctxOverhead: s.sched.ctxOverhead } }, 42); s = dispatch(s, 'SET_TRACE', { value: 1 }); selected = null; focus = { kind: 'system', id: '' }; changeView('cpu'); scheduleTimer(); });
    return;
} if (k === 'preset') {
    const sc = SCENARIOS.find(x => x.id === $('preset').value);
    if (sc) {
        save();
        s = dispatch(runScenario(sc, 42, s.cores.length), 'SET_TRACE', { value: 1 });
        selected = null;
        focus = { kind: 'system', id: '' };
        render();
        scheduleTimer();
    }
    return;
} if (k === 'compare') {
    if (!s.processes.some(p => p.pcb.arrival >= 0)) {
        notice = 'Load a CPU workload first';
        render();
        return;
    }
    const rows = compareAlgorithms(s);
    dialog('Scheduling comparison', '<p>Same admitted workload, isolated CPU-only runs.</p><div class="tablewrap"><table><thead><tr><th>ALGORITHM</th><th>WAIT</th><th>TURNAROUND</th><th>SWITCHES</th><th>MAKESPAN</th></tr></thead><tbody>' + rows.map(r => `<tr><td>${esc(r.label)}</td><td>${fmt(r.avgWait)}</td><td>${fmt(r.avgTurn)}</td><td>${r.ctx}</td><td>${r.finished ? r.makespan : 'limit'}</td></tr>`).join('') + '</tbody></table></div>', 'Close', () => { });
    return;
} if (k === 'address' || k === 'writeaddress') {
    if (!active().length) {
        notice = 'Start a process first';
        render();
        return;
    }
    dialog(k === 'address' ? 'Read virtual address' : 'Write virtual address', pidSelect() + field('address', 'Virtual byte address', 0, 'number', 0, 20479), 'Translate', f => { const pid = getPid(f); choose(pid); perform('MEM_ACCESS', { pid, address: Number(f.get('address')), write: k === 'writeaddress' }); });
    return;
} if (k === 'request' || k === 'release') {
    dialog(k === 'request' ? 'Request resource' : 'Release resource', pidSelect() + select('resource', s.resources.map(r => [r.id, r.name]), focus.kind === 'resource' ? focus.id : 'R1'), k === 'request' ? 'Request' : 'Release', f => perform(k === 'request' ? 'REQUEST_RESOURCE' : 'RELEASE_RESOURCE', { pid: getPid(f), resource: String(f.get('resource')) }));
    return;
} if (k === 'priority') {
    dialog('Change priority', pidSelect() + field('priority', 'Priority', 3, 'number', 1, 9), 'Apply', f => perform('SET_PRIORITY', { pid: getPid(f), value: Number(f.get('priority')) }, false));
    return;
} if (k === 'newfile') {
    dialog('Create virtual file', field('file', 'File name', 'notes-' + (s.ext.files.length + 1) + '.txt', 'text') + field('size', 'Size in blocks', 3, 'number', 1, 12), 'Allocate blocks', f => perform('FILE_CREATE', { file: String(f.get('file')), value: Number(f.get('size')) }));
    return;
} if (k === 'readfile' || k === 'deletefile') {
    perform(k === 'readfile' ? 'FILE_READ' : 'FILE_DELETE', { file: id });
    return;
} if (k === 'device') {
    perform('IO_REQUEST', { device: id });
    return;
} if (k === 'boot') {
    if (s.ext.power === 'ON') {
        dialog('Restart virtual computer', '<p>Terminate active processes, release RAM and locks, and run the boot sequence. Virtual files are retained.</p>', 'Restart', () => { save(); s = dispatch(s, 'SHUTDOWN'); perform('BOOT'); });
    }
    else
        perform('BOOT');
    return;
} const map = { start: 'START_PROCESS', multi: 'RUN_MULTIPLE', heavy: 'HEAVY_CPU', switch: 'CONTEXT_SWITCH', pressure: 'MEMORY_PRESSURE', fault: 'PAGE_FAULT', deadlock: 'CREATE_DEADLOCK', resolve: 'RESOLVE_DEADLOCK', syscall: 'SYSTEM_CALL', io: 'IO_REQUEST', irq: 'HARDWARE_INTERRUPT', shutdown: 'SHUTDOWN', suspend: 'SUSPEND_PROCESS', resume: 'RESUME_PROCESS', kill: 'TERMINATE_PROCESS', fork: 'FORK_PROCESS', race: 'SYNC_DEMO', mutex: 'SYNC_DEMO' }; if (map[k]) {
    const p = {};
    if (['suspend', 'resume', 'kill', 'fork', 'resolve'].includes(k) && selected !== null)
        p.pid = selected;
    if (['io', 'fault', 'syscall'].includes(k) && selected !== null && ['RUNNING', 'READY'].includes(proc()?.pcb.state ?? ''))
        p.pid = selected;
    if (k === 'switch' && focus.kind === 'core')
        p.value = Number(focus.id);
    if (k === 'race' || k === 'mutex')
        p.locked = k === 'mutex';
    if (k === 'deadlock')
        view = 'resources';
    if (k === 'pressure' || k === 'fault')
        view = 'memory';
    perform(map[k], p);
} }
$('app').addEventListener('click', e => { const target = e.target.closest('[data-do]'); if (target) {
    e.preventDefault();
    doAction(target.dataset.do);
} });
$('app').addEventListener('change', e => { const el = e.target; const id = el.id, v = el.value; if (id === 'speed') {
    speed = Number(v);
    scheduleTimer();
    return;
} const actions = { algorithm: ['SET_ALGORITHM', { algorithm: v }], corecount: ['SET_CORES', { cores: Number(v) }], quantum: ['SET_QUANTUM', { quantum: Number(v) }], overhead: ['SET_CTX_OVERHEAD', { value: Number(v) }], aging: ['SET_AGING', { value: Number(v) }], policy: ['SET_PAGE_POLICY', { policy: v }] }; if (actions[id]) {
    perform(...actions[id], false);
    return;
} if (id === 'labpolicy')
    labInput.policy = v;
else if (id in labInput)
    labInput[id] = ['frames', 'head', 'segment', 'offset'].includes(id) ? Number(v) : v; });
$('app').addEventListener('input', e => { const el = e.target; if (el.id in labInput)
    labInput[el.id] = ['frames', 'head', 'segment', 'offset'].includes(el.id) ? Number(el.value) : el.value; });
window.addEventListener('keydown', e => { const el = e.target; if (['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(el.tagName) || $('dialog').open)
    return; if ((e.key === 'Enter' || e.key === ' ') && el.dataset?.do) {
    e.preventDefault();
    doAction(el.dataset.do);
    return;
} const key = { ' ': 'run', 's': 'step', 'n': 'start', 'r': 'reset' }; if (key[e.key.toLowerCase()]) {
    e.preventDefault();
    doAction(key[e.key.toLowerCase()]);
} });
computeLab();
shell();
scheduleTimer();
