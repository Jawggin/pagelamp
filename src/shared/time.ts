// A guess at how long a script runs on screen, from what is in it instead of how many pages it fills.
// Speech goes by its words. Action goes by its lines, plus a beat for each block, since a new block is usually a new picture.
import { GEOMETRY, wrap } from './layout';
import { type Block, type El, duals, isBlank } from './script';
const WORDS_A_SECOND = 2.9, BREATH = .35, ROW = 2.1, PICTURE = 1.3;
const cache = new Map<string, number>();
export function seconds(el: El, text: string): number {
  if (isBlank(el, text)) return 0; if (el === 'scene') return 1.2; if (el === 'transition') return .8; if (el === 'character') return 0; const k = el + text, had = cache.get(k); if (had !== undefined) return had;
  const words = text.match(/[\p{L}\p{N}'’-]+/gu)?.length ?? 0, s = el === 'action' ? wrap(text, GEOMETRY.action.width).length * ROW + PICTURE : el === 'paren' ? .3 : words / WORDS_A_SECOND + BREATH; if (cache.size > 20000) cache.clear(); cache.set(k, s); return s;
}
type Timed = { el: Block['el']; text: string; dual?: boolean };
/** Line by line. Of two people talking at once, only what the second says after the first has finished adds time. */
export function times(lines: Timed[]): number[] {
  const t = lines.map(l => seconds(l.el, l.text)), sum = (a: number, b: number) => t.slice(a, b).reduce((n, x) => n + x, 0);
  for (const d of duals(lines)) { const first = sum(d.a, d.b), second = sum(d.b, d.end), left = second ? Math.max(0, second - first) / second : 0; for (let i = d.b; i < d.end; i++) t[i] *= left; } return t;
}
export const runningTime = (lines: Timed[]) => times(lines).reduce((n, x) => n + x, 0);
export function sayTime(secs: number): string {
  if (!secs) return ''; if (secs < 50) return `about ${Math.max(10, Math.round(secs / 10) * 10)} seconds`; const m = Math.round(secs / 60); if (m < 60) return `about ${Math.max(1, m)} minute${m > 1 ? 's' : ''}`; const h = Math.floor(m / 60), r = m % 60; return `about ${h} hour${h > 1 ? 's' : ''}${r ? ` ${r} min` : ''}`;
}
