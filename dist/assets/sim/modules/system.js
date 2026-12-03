import { registerModule, emit, findProc } from '../kernelApi.js';
import { blockProcess, unblockProcess, spawnProcess, terminateProcess, reject } from '../process/processApi.js';
import { newCore } from '../process/cpu.js';
export const PAGE_SIZE = 1024;
export const BOOT_STAGES = ['Power / firmware', 'POST · hardware check', 'Boot device / loader', 'Load kernel image', 'Initialize MMU & drivers', 'Start system services', 'System ready'];
const live = (s, pid) => pid !== undefined ? findProc(s, pid) : s.processes.find(p => p.pcb.state === 'RUNNING') ?? s.processes.find(p => p.pcb.state === 'READY');
const eligible = (p) => p && (p.pcb.state === 'RUNNING' || p.pcb.state === 'READY');
const log = (s, kind, msg, pid, data) => emit(s, 'MEMORY', kind, msg, { pid, data });
function addTlb(s, p) { if (p.frame === null)
    return; s.ext.tlb = s.ext.tlb.filter(x => x.pid !== p.pid || x.vpn !== p.vpn); if (s.ext.tlb.length >= 8)
    s.ext.tlb.shift(); s.ext.tlb.push({ pid: p.pid, vpn: p.vpn, frame: p.frame, accessed: s.clock.tick }); }
function queue(s, pid, device, operation, duration, extra = {}) { const start = Math.max(s.clock.tick, ...s.ext.jobs.filter(j => j.device === device).map(j => j.end)); const j = { id: s.ext.jobId++, pid, device, operation, start, end: start + duration, ...extra }; s.ext.jobs.push(j); emit(s, 'IO', 'IO_QUEUE', `${device}: ${operation} queued`, { pid, data: { device, job: j.id } }); return j; }
function trap(s, kind, message, pid) { s.ext.mode = 'KERNEL'; s.ext.kernelUntil = s.clock.tick + 1; emit(s, 'SYSCALL', kind, message, { pid }); }
export function access(s, a = {}, force = false) {
    let p = live(s, a.pid);
    if (!p && a.pid === undefined)
        p = spawnProcess(s, { name: 'MemoryApp', burst: 32, priority: 3, memPages: 3 }) ?? undefined;
    if (!eligible(p) || !p)
        return reject(s, 'Select a READY or RUNNING process');
    let address = a.address ?? (force ? (s.ext.pages.find(x => x.pid === p.pid && x.frame === null)?.vpn ?? -1) * PAGE_SIZE : 0);
    if (force && address < 0)
        return reject(s, "All virtual pages are resident; choose another process or create memory pressure", p.pid);
    if (!Number.isInteger(address) || address < 0 || address >= (p.pcb.memPages + 4) * PAGE_SIZE)
        return reject(s, 'Address outside modeled virtual address space', p.pid);
    let vpn = Math.floor(address / PAGE_SIZE), offset = address % PAGE_SIZE;
    let page = s.ext.pages.find(x => x.pid === p.pid && x.vpn === vpn);
    s.ext.accesses++;
    const hit = s.ext.tlb.find(x => x.pid === p.pid && x.vpn === vpn);
    s.ext.lastTranslation = { pid: p.pid, address, vpn, offset, frame: page?.frame ?? null, outcome: hit ? 'TLB HIT' : page?.frame != null ? 'TABLE HIT' : 'PAGE FAULT' };
    log(s, 'MMU', `VA ${address} → page ${vpn} + ${offset}`, p.pid, { vpn, address });
    if (hit) {
        s.ext.tlbHits++;
        log(s, 'TLB_HIT', `TLB hit → frame ${hit.frame}`, p.pid);
        hit.accessed = s.clock.tick;
        s.ext.tlb = s.ext.tlb.filter(x => x !== hit).concat(hit);
    }
    else {
        s.ext.tlbMisses++;
        log(s, 'TLB_MISS', 'TLB miss → page table lookup', p.pid);
    }
    if (page?.frame != null) {
        page.accessed = s.clock.tick;
        page.ref = true;
        page.dirty ||= !!a.write;
        if (a.write)
            page.words[String(offset)] = a.value ?? 1;
        s.ext.lastTranslation.value = page.words[String(offset)] ?? 0;
        addTlb(s, page);
        log(s, 'RAM_ACCESS', `Physical address ${page.frame * PAGE_SIZE + offset}${a.write ? ' · write' : ''}`, p.pid, { frame: page.frame });
        return true;
    }
    if (!page) {
        page = { pid: p.pid, vpn, frame: null, loaded: -1, accessed: s.clock.tick, dirty: false, ref: false, words: {} };
        s.ext.pages.push(page);
    }
    s.memory.pageFaults++;
    s.ext.faults++;
    log(s, 'PAGE_FAULT', `Page ${vpn} nonresident · block PID ${p.pid}`, p.pid);
    blockProcess(s, p.pid, 'MEM');
    queue(s, p.pid, 'Disk', 'page-in', 4, { vpn, write: a.write, value: a.value, offset });
    return true;
}
function loadPage(s, j) {
    const p = findProc(s, j.pid), page = s.ext.pages.find(x => x.pid === j.pid && x.vpn === j.vpn);
    if (!p || p.pcb.state === 'TERMINATED' || !page)
        return;
    let frame = s.memory.frames.indexOf(null);
    if (frame < 0) {
        const candidates = s.ext.pages.filter(x => x.frame !== null);
        if (!candidates.length) {
            reject(s, 'No replaceable frame', p.pid);
            terminateProcess(s, p.pid);
            return;
        }
        let victim;
        if (s.ext.policy === 'CLOCK') {
            const sorted = candidates.sort((a, b) => a.frame - b.frame);
            let i = 0;
            while (i < sorted.length && sorted[i].frame < s.ext.hand)
                i++;
            i %= sorted.length;
            while (sorted[i].ref) {
                sorted[i].ref = false;
                i = (i + 1) % sorted.length;
            }
            victim = sorted[i];
            s.ext.hand = (victim.frame + 1) % s.memory.totalFrames;
        }
        else {
            victim = candidates.sort((a, b) => (s.ext.policy === 'FIFO' ? a.loaded - b.loaded : a.accessed - b.accessed) || a.frame - b.frame)[0];
        }
        frame = victim.frame;
        s.ext.evictions++;
        if (victim.dirty) {
            s.ext.writebacks++;
            log(s, 'WRITEBACK', `Dirty page ${victim.vpn} of P${victim.pid} written to backing store`, victim.pid);
            victim.dirty = false;
        }
        log(s, 'EVICT', `Evict P${victim.pid}:${victim.vpn} from frame ${frame}`, victim.pid, { frame });
        s.ext.tlb = s.ext.tlb.filter(x => x.pid !== victim.pid || x.vpn !== victim.vpn);
        victim.frame = null;
    }
    page.frame = frame;
    page.loaded = page.accessed = s.clock.tick;
    page.ref = true;
    page.dirty = !!j.write;
    if (j.write)
        page.words[String(j.offset ?? 0)] = j.value ?? 1;
    s.memory.frames[frame] = p.pid;
    addTlb(s, page);
    log(s, 'PAGE_IN', `Page ${page.vpn} loaded into frame ${frame}`, p.pid, { frame });
    if (s.ext.lastTranslation?.pid === p.pid && s.ext.lastTranslation.vpn === page.vpn) {
        s.ext.lastTranslation.frame = frame;
        s.ext.lastTranslation.outcome = 'FAULT RESOLVED';
        s.ext.lastTranslation.value = page.words[String(j.offset ?? 0)] ?? 0;
    }
    if (p.pcb.waitReason === 'MEM')
        unblockProcess(s, p.pid);
}
function detect(s) { const edges = new Map(); for (const r of s.resources)
    if (r.heldBy !== null)
        for (const p of r.waiting) {
            const a = edges.get(p) ?? [];
            a.push(r.heldBy);
            edges.set(p, a);
        } const cycle = new Set(); const walk = (v, path) => { const i = path.indexOf(v); if (i >= 0) {
    path.slice(i).forEach(x => cycle.add(x));
    return;
} if (path.length > s.processes.length)
    return; for (const n of edges.get(v) ?? [])
    walk(n, [...path, v]); }; for (const v of edges.keys())
    walk(v, []); const next = [...cycle].sort((a, b) => a - b); if (next.join() !== s.ext.deadlocked.join()) {
    emit(s, 'KERNEL', next.length ? 'DEADLOCK' : 'DEADLOCK_CLEAR', next.length ? `Circular wait: ${next.map(x => 'P' + x).join(' ↔ ')}` : 'Circular wait cleared', { level: next.length ? 'error' : 'info' });
} s.ext.deadlocked = next; }
function grant(s) { for (const r of s.resources) {
    r.waiting = r.waiting.filter(pid => { const p = findProc(s, pid); return p?.pcb.state === 'WAITING' && p.pcb.waitReason === 'RESOURCE'; });
    if (r.heldBy === null && r.waiting.length) {
        const pid = r.waiting.shift();
        const p = findProc(s, pid);
        r.heldBy = pid;
        p.pcb.owns.push(r.id);
        emit(s, 'KERNEL', 'RESOURCE_GRANT', `${r.name} granted to P${pid}`, { pid, data: { resource: r.id } });
        unblockProcess(s, pid);
    }
} detect(s); }
function request(s, p, rid) { const r = s.resources.find(x => x.id === rid); if (!r || !eligible(p))
    return reject(s, 'Select an eligible process and resource'); if (r.heldBy === p.pid)
    return reject(s, 'Process already owns this resource', p.pid); if (r.heldBy === null) {
    r.heldBy = p.pid;
    p.pcb.owns.push(r.id);
    emit(s, 'KERNEL', 'RESOURCE_GRANT', `P${p.pid} acquired ${r.name}`, { pid: p.pid, data: { resource: r.id } });
}
else {
    blockProcess(s, p.pid, 'RESOURCE');
    r.waiting.push(p.pid);
    emit(s, 'KERNEL', 'RESOURCE_WAIT', `P${p.pid} waits for ${r.name} held by P${r.heldBy}`, { pid: p.pid, data: { resource: r.id } });
} detect(s); return true; }
function release(s, p, rid) { const r = s.resources.find(x => x.id === rid); if (!r || r.heldBy !== p.pid)
    return reject(s, 'Process does not own this resource', p.pid); r.heldBy = null; p.pcb.owns = p.pcb.owns.filter(x => x !== rid); emit(s, 'KERNEL', 'RESOURCE_RELEASE', `P${p.pid} released ${r.name}`, { pid: p.pid }); grant(s); return true; }
registerModule({ id: 'memory', owner: 'Kernel Pulse', subsystem: 'MEMORY', status: 'implemented', tickOrder: 50, handles: ['MEMORY_PRESSURE', 'PAGE_FAULT', 'MEM_ACCESS', 'SET_PAGE_POLICY'], onAction(s, a, p = {}) { if (a === 'MEM_ACCESS' || a === 'PAGE_FAULT') {
        access(s, p, a === 'PAGE_FAULT');
    }
    else if (a === 'SET_PAGE_POLICY') {
        if (p.policy)
            s.ext.policy = p.policy;
        log(s, 'CONFIG', `Replacement: ${s.ext.policy}`);
    }
    else {
        let n = 0;
        while (s.memory.frames.filter(x => x === null).length > 0 && n++ < 64) {
            const free = s.memory.frames.filter(x => x === null).length;
            spawnProcess(s, { name: `Mem${s.nextPid}`, burst: 50, priority: 5, memPages: Math.min(8, free) });
        }
        const target = live(s);
        if (target)
            access(s, { pid: target.pid, address: target.pcb.memPages * PAGE_SIZE }, true);
    } }, onTick(s) { s.ext.memoryHistory.push({ t: s.clock.tick, used: s.memory.frames.filter(x => x !== null).length, faults: s.ext.faults }); if (s.ext.memoryHistory.length > 120)
        s.ext.memoryHistory.shift(); } });
registerModule({ id: 'resource', owner: 'Kernel Pulse', subsystem: 'KERNEL', status: 'implemented', tickOrder: 35, handles: ['CREATE_DEADLOCK', 'REQUEST_RESOURCE', 'RELEASE_RESOURCE', 'RESOLVE_DEADLOCK'], onAction(s, a, p = {}) { if (a === 'CREATE_DEADLOCK') {
        if (s.resources.some(r => r.heldBy !== null))
            return void reject(s, 'Release existing resources or reset before the classic deadlock demo');
        if (s.memory.frames.filter(x => x === null).length < 2)
            return void reject(s, 'Need two free frames for deadlock demo');
        const x = spawnProcess(s, { name: 'Lock-A', burst: 50, priority: 2, memPages: 1 }), y = spawnProcess(s, { name: 'Lock-B', burst: 50, priority: 2, memPages: 1 });
        if (x && y) {
            request(s, x, 'R1');
            request(s, y, 'R2');
            request(s, x, 'R2');
            request(s, y, 'R1');
        }
    }
    else if (a === 'RESOLVE_DEADLOCK') {
        const pid = p.pid && s.ext.deadlocked.includes(p.pid) ? p.pid : s.ext.deadlocked[0];
        if (pid !== undefined)
            terminateProcess(s, pid);
        else
            reject(s, 'No detected deadlock');
        grant(s);
    }
    else {
        const proc = live(s, p.pid);
        if (proc) {
            if (a === 'REQUEST_RESOURCE')
                request(s, proc, p.resource ?? 'R1');
            else
                release(s, proc, p.resource ?? 'R1');
        }
        else
            reject(s, 'Select a process');
    } }, onTick: grant, onSettle: grant });
function diskSeek(s, block) { s.ext.diskMoves += Math.abs(block - s.ext.diskHead); s.ext.diskHead = block; s.ext.diskHistory.push(block); if (s.ext.diskHistory.length > 40)
    s.ext.diskHistory.shift(); }
function interrupt(s, device, pid) { s.ext.interrupts++; s.ext.lastInterrupt = device; trap(s, 'INTERRUPT', `IRQ from ${device} → interrupt handler`, pid); emit(s, 'KERNEL', 'ISR', `ISR acknowledges ${device}`, { pid, data: { device } }); }
registerModule({ id: 'io', owner: 'Kernel Pulse', subsystem: 'IO', status: 'implemented', tickOrder: 15, handles: ['IO_REQUEST', 'HARDWARE_INTERRUPT', 'FILE_CREATE', 'FILE_DELETE', 'FILE_READ'], onAction(s, a, p = {}) { if (a === 'HARDWARE_INTERRUPT') {
        interrupt(s, p.device ?? 'Keyboard');
        return;
    } if (a === 'FILE_CREATE') {
        const name = (p.file ?? `file-${s.ext.files.length + 1}.txt`).trim();
        const size = p.value ?? 3;
        if (!/^[\w.-]{1,24}$/.test(name) || s.ext.files.some(f => f.name === name) || !Number.isInteger(size) || size < 1 || size > 12)
            return void reject(s, 'Invalid file name or size, or file already exists');
        const free = s.ext.disk.map((v, i) => v === null ? i : -1).filter(x => x >= 0);
        if (free.length < size)
            return void reject(s, 'Disk full');
        const blocks = free.slice(0, size);
        blocks.forEach(b => s.ext.disk[b] = name);
        s.ext.files.push({ name, blocks, bytes: size * 1024, owner: 'user' });
        trap(s, 'FILE_CREATE', `open/write ${name} · ${size} blocks`);
        diskSeek(s, blocks[blocks.length - 1]);
        emit(s, 'DISK', 'DISK_WRITE', `${name}: allocate blocks ${blocks.join(', ')}`);
        return;
    } if (a === 'FILE_DELETE') {
        const f = s.ext.files.find(x => x.name === p.file);
        if (!f)
            return void reject(s, 'Select a file');
        if (s.ext.jobs.some(j => j.file === f.name))
            return void reject(s, 'File read in flight');
        f.blocks.forEach(b => s.ext.disk[b] = null);
        s.ext.files = s.ext.files.filter(x => x !== f);
        trap(s, 'FILE_DELETE', `unlink ${f.name}`);
        emit(s, 'DISK', 'DISK_FREE', `${f.blocks.length} disk blocks freed`);
        return;
    } let proc = live(s, p.pid); if (!proc && p.pid === undefined)
        proc = spawnProcess(s, { name: 'IO-App', burst: 24, priority: 2, memPages: 2 }) ?? undefined; if (!proc || !eligible(proc))
        return void reject(s, 'Select an eligible process'); const file = a === 'FILE_READ' ? s.ext.files.find(x => x.name === p.file) : undefined; if (a === 'FILE_READ' && !file)
        return void reject(s, 'Select a file'); const device = file ? 'Disk' : p.device ?? 'Disk'; trap(s, 'SYSCALL', `${file ? 'read(' + file.name + ')' : device + ' request'}`, proc.pid); blockProcess(s, proc.pid, 'IO'); queue(s, proc.pid, device, file ? 'read ' + file.name : 'read', Math.max(2, Math.min(20, p.ticks ?? 5)), { file: file?.name }); }, onTick(s) { const due = s.ext.jobs.filter(j => j.end <= s.clock.tick); s.ext.jobs = s.ext.jobs.filter(j => j.end > s.clock.tick); for (const j of due) {
        if (j.device === 'Disk') {
            const f = s.ext.files.find(x => x.name === j.file);
            diskSeek(s, f?.blocks.at(-1) ?? (j.id * 7) % s.ext.disk.length);
        }
        s.ext.ioDone++;
        emit(s, 'IO', 'DMA_DONE', `${j.device}: transfer complete`, { pid: j.pid, data: { device: j.device } });
        interrupt(s, j.device, j.pid);
        if (j.vpn !== undefined)
            loadPage(s, j);
        else if (findProc(s, j.pid)?.pcb.waitReason === 'IO')
            unblockProcess(s, j.pid);
    } } });
registerModule({ id: 'kernel', owner: 'Kernel Pulse', subsystem: 'KERNEL', status: 'implemented', tickOrder: 10, handles: ['BOOT', 'SHUTDOWN', 'SYSTEM_CALL', 'SYNC_DEMO', 'SET_TRACE'], onAction(s, a, p = {}) { if (a === 'SET_TRACE') {
        s.ext.traceInstructions = !!p.value;
        emit(s, 'KERNEL', 'CONFIG', `Instruction tracing ${s.ext.traceInstructions ? 'on' : 'off'}`);
        return;
    } if (a === 'BOOT') {
        if (s.ext.power !== 'OFF')
            return void reject(s, 'Shut down before booting');
        s.ext.power = 'BOOTING';
        s.ext.bootStage = 0;
        s.ext.bootAt = s.clock.tick;
        s.ext.bootHistory = [BOOT_STAGES[0]];
        emit(s, 'KERNEL', 'BOOT_STAGE', BOOT_STAGES[0]);
    }
    else if (a === 'SHUTDOWN') {
        for (const proc of s.processes.filter(x => x.pcb.state !== 'TERMINATED'))
            terminateProcess(s, proc.pid);
        s.pending = [];
        s.arrivals = [];
        s.script = [];
        s.ext.jobs = [];
        s.ext.deadlocked = [];
        s.ext.tlb = [];
        s.ext.power = 'OFF';
        s.booted = false;
        s.ext.bootStage = -1;
        s.ext.sync.active = false;
        s.ext.mode = 'USER';
        emit(s, 'KERNEL', 'SHUTDOWN', 'Resources released · virtual computer powered off');
    }
    else if (a === 'SYSTEM_CALL') {
        const proc = live(s, p.pid);
        const call = p.value ?? 1;
        const calls = { 1: ['getpid', proc?.pid ?? 0], 2: ['getppid', proc?.pcb.ppid ?? 0], 3: ['clock', s.clock.tick], 4: ['resident_frames', s.memory.frames.filter(x => x === proc?.pid).length] };
        const [name, result] = calls[call] ?? calls[1];
        trap(s, 'SYSCALL', `${name}() enters kernel`, proc?.pid);
        emit(s, 'KERNEL', 'SYSCALL_RETURN', `Kernel returns ${result} to caller`, { pid: proc?.pid, data: { value: result } });
        if (proc?.pcb.core !== null && proc?.pcb.core !== undefined) {
            const c = s.cores[proc.pcb.core];
            c.regs.r3 = result;
        }
    }
    else {
        s.ext.sync = { counter: 0, reads: [0, 0], stage: 0, locked: !!p.locked, expected: 2, active: true, result: 'Running' };
        emit(s, 'KERNEL', 'SYNC', p.locked ? 'Mutex protected increments' : 'Unprotected concurrent increments');
    } }, onTick(s) { if (s.ext.power === 'BOOTING') {
        const i = Math.min(6, s.clock.tick - s.ext.bootAt);
        if (i !== s.ext.bootStage) {
            s.ext.bootStage = i;
            s.ext.bootHistory.push(BOOT_STAGES[i]);
            emit(s, 'KERNEL', 'BOOT_STAGE', BOOT_STAGES[i]);
        }
        if (i === 6) {
            s.ext.power = 'ON';
            s.booted = true;
            s.cores = s.cores.map(c => newCore(c.id));
        }
        return;
    } if (s.ext.power !== 'ON')
        return; if (s.ext.mode === 'KERNEL' && s.ext.kernelUntil <= s.clock.tick) {
        s.ext.mode = 'USER';
        emit(s, 'SYSCALL', 'MODE_RETURN', 'Return to user mode');
    } const z = s.ext.sync; if (z.active) {
        const i = z.stage++;
        if (z.locked) {
            if (i === 0 || i === 2) {
                z.reads[i / 2] = z.counter;
                z.result = `T${i / 2 + 1} acquires mutex · reads ${z.counter}`;
            }
            else {
                z.counter = z.reads[(i - 1) / 2] + 1;
                z.result = `T${(i + 1) / 2} writes ${z.counter} · unlocks`;
            }
        }
        else {
            if (i < 2) {
                z.reads[i] = z.counter;
                z.result = `T${i + 1} reads ${z.counter}`;
            }
            else {
                z.counter = z.reads[i - 2] + 1;
                z.result = `T${i - 1} writes ${z.counter}`;
            }
        }
        emit(s, 'KERNEL', 'SYNC', z.result);
        if (z.stage === 4) {
            z.active = false;
            z.result = z.counter === 2 ? 'Correct result · 2' : 'Lost update · expected 2, got 1';
            emit(s, 'KERNEL', 'SYNC_RESULT', z.result);
        }
    } } });
