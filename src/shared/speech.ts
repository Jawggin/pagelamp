// Turns a script into things to say, and picks a voice for each person.
import { Block, isBlank, parseCue, parseHeading, textOf, upper } from './script';

export const NARRATOR = '';
export interface Say { who: string; text: string }
/** What to say for one line, or null for lines that are not read out. */
export function sayLine(blocks: Block[], line: number, names = false): Say | null {
  const b = blocks[line]; if (!b) return null;
  const t = textOf(b).replace(/\s+/g, ' ').trim();
  if (isBlank(b.el, t)) return null;
  if (b.el === 'scene') {
    const h = parseHeading(t), place = { INT: 'Interior.', EXT: 'Exterior.', 'INT/EXT': 'Interior and exterior.', '': '' }[h.place];
    return { who: NARRATOR, text: [place, h.location && calm(h.location).replace(/\s*[-–—]\s*/g, ', ') + '.', h.time && calm(h.time) + '.'].filter(Boolean).join(' ') };
  }
  if (b.el === 'character') return names ? { who: NARRATOR, text: calm(parseCue(t).name) + '.' } : null;
  if (b.el === 'paren') return null;
  if (b.el === 'transition') return { who: NARRATOR, text: calm(t.replace(/:$/, '')) + '.' };
  if (b.el === 'action') return { who: NARRATOR, text: t };
  for (let i = line - 1; i >= 0; i--) { if (blocks[i].el === 'character') return { who: parseCue(textOf(blocks[i])).name, text: t }; if (blocks[i].el !== 'dialogue' && blocks[i].el !== 'paren') break; }
  return { who: NARRATOR, text: t };
}
/** Capitals make some voices spell words out letter by letter. */
const calm = (s: string) => s.toLowerCase().replace(/(^|[\s'’-])\p{L}/u, x => x.toUpperCase());
/** Short pieces keep every speech engine happy and make Pause feel immediate. */
export const pieces = (t: string): string[] => (t.match(/[^.!?…]+[.!?…]*["”’)]*\s*/g) ?? [t]).flatMap(s => { const out: string[] = []; let w = ''; for (const x of s.split(' ')) { if ((w + x).length > 180) { out.push(w); w = ''; } w += x + ' '; } return [...out, w]; }).map(s => s.trim()).filter(Boolean);

export interface VoiceInfo { voiceURI: string; name: string; lang: string; localService: boolean; default?: boolean; /** One of the downloaded voices. */ better?: boolean; about?: string }
// The Mac ships joke voices. They stay in the list to choose, but are not handed out.
const NOVELTY = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|kathy|ralph)\b/i;
export interface Voice { uri: string; pitch: number }
/** One voice each. When there are more people than voices, pitch tells them apart. */
export function assignVoices(names: string[], all: VoiceInfo[], lang: string, chosen: Record<string, string> = {}): Map<string, Voice> {
  const mine = all.filter(v => v.localService), near = lang.slice(0, 2).toLowerCase(), good = (v: VoiceInfo) => v.lang.toLowerCase().startsWith(near) && !NOVELTY.test(v.name);
  const rank = (v: VoiceInfo) => (v.better ? -9 : 0) + (/premium|enhanced|natural/i.test(v.name) ? 0 : 2) + (v.better || v.lang.replace('_', '-').toLowerCase() === lang.toLowerCase() ? 0 : 1);
  const pool = (mine.some(good) ? mine.filter(good) : mine).slice().sort((a, b) => rank(a) - rank(b) || Number(!!b.default) - Number(!!a.default));
  const out = new Map<string, Voice>(), used = new Map<string, number>(), take = (who: string, uri: string) => { const n = used.get(uri) ?? 0; used.set(uri, n + 1); out.set(who, { uri, pitch: [1, 0.75, 1.3, 0.6, 1.5][n % 5] }); };
  const everyone = [NARRATOR, ...names];
  for (const w of everyone) if (chosen[w] && mine.some(v => v.voiceURI === chosen[w])) take(w, chosen[w]);
  for (const w of everyone) if (!out.has(w) && pool.length) take(w, pool.reduce((a, b) => ((used.get(b.voiceURI) ?? 0) < (used.get(a.voiceURI) ?? 0) ? b : a)).voiceURI);
  return out;
}
export const speaker = (n: string) => (n === NARRATOR ? 'Narrator' : upper(n));
