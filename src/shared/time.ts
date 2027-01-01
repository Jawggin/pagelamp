// A guess at how long a script runs on screen, from what is in it instead of how many pages it fills.
// Speech goes by its words. Action goes by its lines, plus a beat for each block, since a new block is usually a new picture.
import { GEOMETRY, wrap } from './layout';
import { type Block, type El, isBlank } from './script';
const WORDS_A_SECOND = 2.9, BREATH = .35, ROW = 2.1, PICTURE = 1.3;
const cache = new Map<string, number>();
export function seconds(el: El, text: string): number {
  if (isBlank(el, text)) return 0; if (el === 'scene') return 1.2; if (el === 'transition') return .8; if (el === 'character') return 0; const k = el + text, had = cache.get(k); if (had !== undefined) return had;
  const words = text.match(/[\p{L}\p{N}'’-]+/gu)?.length ?? 0, s = el === 'action' ? wrap(text, GEOMETRY.action.width).length * ROW + PICTURE : el === 'paren' ? .3 : words / WORDS_A_SECOND + BREATH; if (cache.size > 20000) cache.clear(); cache.set(k, s); return s;
}
export const runningTime = (lines: { el: Block['el']; text: string }[]) => lines.reduce((n, l) => n + seconds(l.el, l.text), 0);
export function sayTime(secs: number): string {
  if (!secs) return ''; if (secs < 50) return `about ${Math.max(10, Math.round(secs / 10) * 10)} seconds`; const m = Math.round(secs / 60); if (m < 60) return `about ${Math.max(1, m)} minute${m > 1 ? 's' : ''}`; const h = Math.floor(m / 60), r = m % 60; return `about ${h} hour${h > 1 ? 's' : ''}${r ? ` ${r} min` : ''}`;
}
