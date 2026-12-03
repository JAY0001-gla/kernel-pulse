export type Command = 'toggle' | 'step' | 'reset' | 'start' | 'faster' | 'slower' | 'clear';
/** Keyboard shortcuts. Space run/pause, S step, R reset, N start process, +/- speed, Esc clear selection. */
export function keyToCommand(key: string): Command | null {
  switch (key) {
    case ' ': return 'toggle'; case 's': case 'S': return 'step'; case 'r': case 'R': return 'reset';
    case 'n': case 'N': return 'start'; case '+': case '=': return 'faster'; case '-': return 'slower'; case 'Escape': return 'clear';
    default: return null;
  }
}
