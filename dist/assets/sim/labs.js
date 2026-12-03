export function replacement(refs, size, policy) {
    const frames = Array(size).fill(null), last = Array(size).fill(-1), loaded = Array(size).fill(-1), bits = Array(size).fill(false);
    let hand = 0, faults = 0;
    const steps = refs.map((page, i) => { let at = frames.indexOf(page); const hit = at >= 0; let victim = null; if (!hit) {
        faults++;
        at = frames.indexOf(null);
        if (at < 0) {
            if (policy === 'CLOCK') {
                while (bits[hand]) {
                    bits[hand] = false;
                    hand = (hand + 1) % size;
                }
                at = hand;
                hand = (hand + 1) % size;
            }
            else if (policy === 'OPT') {
                let far = -1;
                for (let j = 0; j < size; j++) {
                    const next = refs.indexOf(frames[j], i + 1), d = next < 0 ? Infinity : next;
                    if (d > far) {
                        far = d;
                        at = j;
                    }
                }
            }
            else {
                const arr = policy === 'FIFO' ? loaded : last;
                at = arr.indexOf(Math.min(...arr));
            }
            victim = frames[at];
        }
        frames[at] = page;
        loaded[at] = i;
    } last[at] = i; bits[at] = true; return { page, hit, victim, at, frames: [...frames] }; });
    return { steps, faults, hits: refs.length - faults };
}
export function allocation(blocks, requests, policy) { const free = [...blocks]; let cursor = 0; const steps = requests.map(n => { let options = free.map((v, i) => ({ v, i })).filter(x => x.v >= n); if (policy === 'BEST')
    options.sort((a, b) => a.v - b.v || a.i - b.i); if (policy === 'WORST')
    options.sort((a, b) => b.v - a.v || a.i - b.i); if (policy === 'NEXT')
    options.sort((a, b) => (a.i - cursor + free.length) % free.length - (b.i - cursor + free.length) % free.length); const at = options[0]?.i ?? -1; if (at >= 0) {
    free[at] -= n;
    cursor = at;
} return { n, at, free: [...free] }; }); return { steps, free }; }
export function banker(available, alloc, max) { if (alloc.length !== max.length || available.some(v => !Number.isInteger(v) || v < 0) || alloc.some((r, i) => r.length !== available.length || max[i].length !== r.length || r.some((v, j) => !Number.isInteger(v) || v < 0 || !Number.isInteger(max[i][j]) || max[i][j] < v)))
    throw Error('Invalid allocation or maximum matrix'); const need = max.map((r, i) => r.map((v, j) => v - alloc[i][j])); const work = [...available], sequence = [], steps = []; let change = true; while (change) {
    change = false;
    for (let i = 0; i < need.length; i++)
        if (!sequence.includes(i) && need[i].every((v, j) => v <= work[j])) {
            sequence.push(i);
            alloc[i].forEach((v, j) => work[j] += v);
            steps.push({ pid: i, work: [...work] });
            change = true;
        }
} return { need, sequence, steps, safe: sequence.length === need.length }; }
export function diskSchedule(requests, head, policy) { const r = [...requests]; let order = []; if (policy === 'FCFS')
    order = r;
else if (policy === 'SSTF') {
    let h = head;
    while (r.length) {
        r.sort((a, b) => Math.abs(a - h) - Math.abs(b - h) || a - b);
        h = r.shift();
        order.push(h);
    }
}
else {
    const above = r.filter(x => x >= head).sort((a, b) => a - b), below = r.filter(x => x < head).sort((a, b) => a - b);
    order = policy === 'SCAN' ? [...above, ...(below.length ? [199, ...below.reverse()] : [])] : [...above, ...(below.length ? [199, 0, ...below] : [])];
} let distance = 0, h = head; for (const n of order) {
    distance += Math.abs(n - h);
    h = n;
} return { order, distance }; }
