// Tiny educational instruction set. Pure and deterministic; NO eval, NO host access.
// One instruction retires per simulation tick, so a process with CPU burst N has a program of N instructions ending in HALT.
// Programs are derived from (pid, index, burst) instead of stored, so they cost no state and are reproducible.
export type Op = 'LOAD' | 'STORE' | 'ADD' | 'SUB' | 'MOV' | 'JMP' | 'NOP' | 'SYSCALL' | 'HALT';
export const OPS: Op[] = ['LOAD', 'STORE', 'ADD', 'SUB', 'MOV', 'JMP', 'NOP', 'SYSCALL', 'HALT'];
export const OP_HELP: Record<Op, string> = {
  LOAD: 'LOAD rX, imm: put a constant in a register', STORE: 'STORE [addr], rX: write a register to memory (memory contents are not modelled)',
  ADD: 'ADD rX, rY: rX = rX + rY (16-bit)', SUB: 'SUB rX, rY: rX = rX - rY (16-bit)', MOV: 'MOV rX, rY: copy a register',
  JMP: 'JMP next: jump to the following instruction (keeps the burst deterministic)', NOP: 'NOP: do nothing for one tick',
  SYSCALL: 'SYSCALL n: trap into the kernel; r3 receives the call number as a return value (kernel work is modelled by Claude 4)', HALT: 'HALT: end of program; the process terminates',
};
export const REGS = ['r0', 'r1', 'r2', 'r3'] as const;
export interface Decoded { op: Op; text: string; dst?: string; src?: string; imm?: number }

const hash = (pid: number, i: number) => {
  let x = (Math.imul(pid, 2654435761) ^ Math.imul(i + 1, 40503)) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 2246822519) >>> 0;
  return (x ^ (x >>> 13)) >>> 0;
};
export function decode(pid: number, i: number, burst: number): Decoded {
  if (i >= burst - 1) return { op: 'HALT', text: 'HALT' };
  const h = hash(pid, i), a = REGS[h % 4], b = REGS[(h >>> 3) % 4], imm = (h >>> 6) % 100;
  if (i === 0) return { op: 'LOAD', dst: 'r0', imm, text: `LOAD r0, ${imm}` };
  switch (h % 10) {
    case 0: case 1: return { op: 'LOAD', dst: a, imm, text: `LOAD ${a}, ${imm}` };
    case 2: case 3: return { op: 'ADD', dst: a, src: b, text: `ADD ${a}, ${b}` };
    case 4: return { op: 'SUB', dst: a, src: b, text: `SUB ${a}, ${b}` };
    case 5: return { op: 'MOV', dst: a, src: b, text: `MOV ${a}, ${b}` };
    case 6: return { op: 'STORE', src: a, imm: imm * 4, text: `STORE [${imm * 4}], ${a}` };
    case 7: return { op: 'NOP', text: 'NOP' };
    case 8: return { op: 'SYSCALL', imm: 1 + (imm % 4), text: `SYSCALL ${1 + (imm % 4)}` };
    default: return { op: 'JMP', text: 'JMP next' };
  }
}
/** Applies the instruction to the register file; returns the names of registers that changed value. */
export function execute(regs: Record<string, number>, d: Decoded): string[] {
  const before = { ...regs }, M = 0xffff;
  switch (d.op) {
    case 'LOAD': regs[d.dst!] = d.imm!; break;
    case 'ADD': regs[d.dst!] = (regs[d.dst!] + regs[d.src!]) & M; break;
    case 'SUB': regs[d.dst!] = (regs[d.dst!] - regs[d.src!]) & M; break;
    case 'MOV': regs[d.dst!] = regs[d.src!]; break;
    case 'SYSCALL': regs.r3 = d.imm!; break;
    default: break;
  }
  return Object.keys(regs).filter(k => regs[k] !== before[k]);
}
export const freshRegisters = (): Record<string, number> => ({ r0: 0, r1: 0, r2: 0, r3: 0, sp: 0 });
