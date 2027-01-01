// The vocabulary of a script, and every rule about its text. No DOM, no Electron.
export type El = 'scene' | 'action' | 'character' | 'dialogue' | 'paren' | 'transition';
export interface Run { t: string; b?: boolean; i?: boolean; u?: boolean }
export interface Block { el: El; runs: Run[]; /** A scene's color label. Never exported. */ color?: string; /** On a character line: said at the same time as the speech before it. */ dual?: boolean }
export interface TitlePage {
  title: string; author?: string; basedOn?: string; contact?: string; draft?: string; include?: boolean;
}
export interface Script { blocks: Block[]; titlePage: TitlePage; /** Names and questions for the cards of a script made from a story shape, one for each scene. */ cards?: { part: string; ask: string }[] }

export const ELEMENTS: El[] = ['scene', 'action', 'character', 'dialogue', 'paren', 'transition'];
export const NEXT: Record<El, El> = {
  scene: 'action', action: 'action', character: 'dialogue', dialogue: 'character', paren: 'dialogue', transition: 'scene',
};
export const TIMES = ['DAY', 'NIGHT', 'MORNING', 'EVENING', 'CONTINUOUS', 'LATER'];
export const TRANSITIONS = ['FADE IN:', 'CUT TO:', 'SMASH CUT TO:', 'DISSOLVE TO:', 'FADE OUT.'];

/** FADE IN opens a script from the left edge. Every other transition sits on the right. */
export const opensLeft = (el: El, t: string) => el === 'transition' && /^\s*fade in\b/i.test(t);

export const block = (el: El, t = ''): Block => ({ el, runs: t ? [{ t }] : [] });
export const textOf = (b: Block) => b.runs.map(r => r.t).join('');
export const isCaps = (el: El) => el === 'scene' || el === 'character' || el === 'transition';
/** Uppercase that never changes the length, so text offsets stay valid. */
export const upper = (s: string) => {
  const u = s.toUpperCase();
  return u.length === s.length ? u : Array.from(s, c => (c.toUpperCase().length === c.length ? c.toUpperCase() : c)).join('');
};
/** "()" is what an untouched parenthetical looks like, so it counts as empty. */
export const isBlank = (el: El, t: string) => !t.trim() || (el === 'paren' && /^\(\s*\)$/.test(t.trim()));

// ---------- scene headings ----------
export type Place = 'INT' | 'EXT' | 'INT/EXT' | '';
export interface Heading { place: Place; location: string; time: string }
const PREFIX = /^(int\.?\s*\/\s*ext|ext\.?\s*\/\s*int|i\s*\/\s*e|int|ext)(?:\.\s*|\s+|$)/i;
const TIME_WORDS =
  'moments later|later that (?:day|night|morning|evening)|the next (?:day|morning|night)|next (?:day|morning)|early morning|late (?:night|afternoon)|same time|' +
  'day|night|morning|evening|afternoon|continuous|later|dawn|dusk|noon|midnight|sunset|sunrise|magic hour';
// Also "DAY 2" and "NIGHT (FLASHBACK)"
const TIME = `(?:${TIME_WORDS}|present day|same)(?:\\s+\\d{1,3})?(?:\\s*\\([^)]*\\))?`;
const TIME_TAIL = new RegExp(`^(.*?)(?:^|\\s+[-–—]+\\s*|\\s*[-–—]+\\s+)(${TIME})$`, 'i');
const TIME_LOOSE = new RegExp(`^(.+?)[\\s,–—-]+((?:${TIME_WORDS})(?:\\s+\\d{1,3})?)$`, 'i');

export const looksLikeHeading = (t: string) => /^(int|ext|int\.?\s*\/\s*ext|ext\.?\s*\/\s*int|i\s*\/\s*e|est)[. ]/i.test(t.trim());

export function parseHeading(text: string): Heading {
  let rest = text.trim(), place: Place = '';
  const m = PREFIX.exec(rest);
  if (m) {
    const p = m[1].toUpperCase();
    place = p.includes('/') ? 'INT/EXT' : (p as Place);
    rest = rest.slice(m[0].length).trim();
  }
  if (rest.length > 400) return { place, location: rest, time: '' }; // no place has a name that long, and looking for a time in it is slow
  const dashed = /^[-–—]\s*(.+)$/.exec(rest);
  if (dashed && new RegExp(`^${TIME}$`, 'i').test(dashed[1])) return { place, location: '', time: upper(dashed[1]) };
  const t = /[-–—]/.test(rest) ? TIME_TAIL.exec(rest) : null;
  if (t) return { place, location: t[1].trim(), time: upper(t[2]) };
  return { place, location: rest.replace(/\s+[-–—]$/, ''), time: '' };
}
export function formatHeading(h: Heading): string {
  const pre = h.place === 'INT/EXT' ? 'INT./EXT.' : h.place ? h.place + '.' : '';
  const loc = upper(h.location.trim());
  return [pre, loc, h.time ? '- ' + h.time : ''].filter(Boolean).join(' ');
}
/** "int. kitchen night" -> "INT. KITCHEN - NIGHT" */
export function tidyHeading(text: string): string {
  const h = parseHeading(text);
  if (!h.time && h.location.length <= 400) {
    const m = TIME_LOOSE.exec(h.location);
    if (m) { h.location = m[1].trim(); h.time = upper(m[2]); }
  }
  return formatHeading(h);
}

// ---------- character cues ----------
export interface Cue { name: string; ext: string[] }
export function parseCue(text: string): Cue {
  const ext: string[] = [];
  const name = text.replace(/\(([^)]*)\)?/g, (_, e: string) => {
    const k = upper(e).replace(/[\s.]/g, '');
    if (k) ext.push(k === 'VO' ? 'V.O.' : k === 'OS' || k === 'OC' ? (k === 'OS' ? 'O.S.' : 'O.C.') : upper(e.trim()));
    return ' ';
  });
  return { name: upper(name.replace(/\s+/g, ' ').trim()), ext };
}
export const formatCue = (c: Cue) => [upper(c.name), ...c.ext.map(e => `(${e})`)].join(' ');

const isContd = (t: string) => /\(\s*cont['’]?d\.?\s*\)/i.test(t);
export const contdCue = (t: string) => (isContd(t) ? upper(t.trim()) : `${upper(t.trim())} (CONT'D)`);

// ---------- plain mode ----------
/** Part of a converted line: either new text, or a slice of what was typed (keeps bold etc). */
export interface Part { el: El; text?: string; from?: number; to?: number }
const NOT_NAMES = /(^|\s)(reads|says|shows|note|notes|super|title|subtitle|text|is|are|was|to|sign|chapter|warning|ps|p\.s\.)$/i;
const TRANSITION_LINE = /^((smash |match |jump |hard )?cut to|dissolve to|fade (out|in|to black|to)|cut to black)\s*[:.]?$/i;

/** Cues are ordinary action lines that start with one of these, so every app and co-writer can read them. */
export const CUES = { music: 'MUSIC: ', sound: 'SOUND: ', lights: 'LIGHTS: ', out: 'MUSIC FADES OUT.' } as const;
const CUE_LINE = /^(music|sound|sfx|lights?)\s*:\s*(?=\S)/i;
export function tidyCue(t: string): string | null { const m = CUE_LINE.exec(t.trim()); return m && { m: CUES.music, s: CUES.sound, l: CUES.lights }[m[1][0].toLowerCase()]! + t.trim().slice(m[0].length); }

export function convertPlain(text: string, el: El, known: string[] = []): Part[] | null {
  const t = text.trim();
  if (!t || el === 'paren') return null;
  if (el !== 'dialogue') {
    if (PREFIX.test(t) && looksLikeHeading(t)) {
      const tidy = tidyHeading(t);
      return el === 'scene' && tidy === t ? null : [{ el: 'scene', text: tidy }];
    }
    if (TRANSITION_LINE.test(t) && el !== 'transition') {
      const bare = upper(t.replace(/\s*[:.]$/, ''));
      return [{ el: 'transition', text: /( TO|FADE IN)$/.test(bare) ? bare + ':' : bare + '.' }];
    }
  }
  const cue = el !== 'dialogue' && !known.includes(upper(t.slice(0, t.indexOf(':')).trim())) ? tidyCue(t) : null;
  if (cue) return el === 'action' && cue === t ? null : [{ el: 'action', text: cue }];
  const m = /^(\s*)([\p{L}][\p{L}\p{N} .'’#&-]{0,34}?)\s*(\([^)]{1,12}\))?\s*:(?!\/)\s*(\([^)]+\))?\s*(?=\S)/u.exec(text);
  if (m) {
    const name = m[2].trim();
    const isKnown = known.includes(upper(name));
    const digits = /\d$/.test(name) && /^\d/.test(text.slice(m[0].length));
    if (!digits && (isKnown || (el !== 'dialogue' && name.split(/\s+/).length <= 3 && !NOT_NAMES.test(name)))) {
      const parts: Part[] = [{ el: 'character', text: formatCue(parseCue(name + ' ' + (m[3] ?? ''))) }];
      if (m[4]) parts.push({ el: 'paren', text: m[4] });
      parts.push({ el: 'dialogue', from: m[0].length, to: text.trimEnd().length });
      return parts;
    }
  }
  // A whole sentence typed where a name or a place belongs is really action.
  if (el === 'character' || el === 'scene') {
    const words = t.split(/\s+/), last = words[words.length - 1];
    const lower = /^\p{Ll}/u.test(last);
    if (lower && ((words.length >= 3 && /[.!?…]["”']?$/.test(t)) || words.length >= 7)) return [{ el: 'action', from: 0, to: text.length }];
  }
  return null;
}

// ---------- facts about a whole script ----------
export interface Line { el: El; text: string; dual?: boolean }
/** Speeches said at the same time. The first is lines a up to b, the second b up to end. A mark with nobody to pair with is ignored. */
export function duals(lines: { el: El; dual?: boolean }[]): { a: number; b: number; end: number }[] {
  const out: { a: number; b: number; end: number }[] = []; let prev = -1;
  for (let i = 0; i < lines.length;) {
    if (lines[i].el !== 'character') { prev = -1; i++; continue; }
    let end = i + 1; while (end < lines.length && (lines[end].el === 'dialogue' || lines[end].el === 'paren')) end++;
    if (lines[i].dual && prev >= 0) { out.push({ a: prev, b: i, end }); prev = -1; } else prev = i; i = end;
  }
  return out;
}
export function charactersIn(lines: Line[]): string[] {
  const seen = new Map<string, number>();
  for (const l of lines) if (l.el === 'character') { const n = parseCue(l.text).name; if (n) seen.set(n, (seen.get(n) ?? 0) + 1); }
  return [...seen.keys()].sort((a, b) => a.localeCompare(b));
}
export function locationsIn(lines: Line[]): string[] {
  const s = new Set<string>();
  for (const l of lines) if (l.el === 'scene') { const n = upper(parseHeading(l.text).location); if (n) s.add(n); }
  return [...s].sort((a, b) => a.localeCompare(b));
}
/** In a back-and-forth between two people, who speaks next? */
export function suggestSpeaker(lines: Line[], at: number): string | null {
  if (at < 1 || !['dialogue', 'paren'].includes(lines[at - 1].el)) return null;
  const recent: string[] = [];
  for (let i = at - 1; i >= 0 && lines[i].el !== 'scene' && recent.length < 4; i--)
    if (lines[i].el === 'character') { const n = parseCue(lines[i].text).name; if (n) recent.push(n); }
  const people = [...new Set(recent)];
  return people.length === 2 ? people[1] : null;
}
