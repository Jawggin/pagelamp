// Things worth a second look across a whole script: names, places, times and loose ends. It works by rules and does not
// understand the story, so everything here is a question, never a verdict.
import { type Hint, findHints } from './hints';
import { type Block, parseCue, parseHeading, textOf, upper } from './script';
import { castIn, named } from './cast';

export type Group = 'consistency' | 'words' | 'format';
export type Fix = { kind: 'text'; from: number; to: number; text: string; label: string } | { kind: 'name'; from: string; to: string; label: string } | { kind: 'place'; from: string; to: string; label: string };
export interface Finding { /** The same thing keeps the same key, so it stays ignored. */ key: string; /** Everything of this sort. */ like: string; group: Group; line: number; text: string; fixes: Fix[]; lesson?: string; from?: number; to?: number }

/** How many letters would have to change to turn one into the other, up to a limit. */
export function distance(a: string, b: string, max = 3): number {
  if (Math.abs(a.length - b.length) > max) return max + 1; let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; } return row[b.length];
}
const TITLES: Record<string, string> = { DOCTOR: 'DR', MISTER: 'MR', MISSUS: 'MRS', PROFESSOR: 'PROF', SERGEANT: 'SGT', DETECTIVE: 'DET', CAPTAIN: 'CAPT', LIEUTENANT: 'LT', OFFICER: 'OFC', REVEREND: 'REV', SAINT: 'ST', JUNIOR: 'JR', SENIOR: 'SR' };
const PLACES: Record<string, string> = { APARTMENT: 'FLAT', CAFÉ: 'CAFE', VEHICLE: 'CAR', AUTOMOBILE: 'CAR', STREET: 'ST', ROAD: 'RD', AVENUE: 'AVE', LOUNGE: 'LIVING ROOM', TOILET: 'BATHROOM', RESTROOM: 'BATHROOM', WASHROOM: 'BATHROOM', HOME: 'HOUSE', COFFEESHOP: 'CAFE', GROCERY: 'SUPERMARKET', HALL: 'HALLWAY', CORRIDOR: 'HALLWAY', YARD: 'GARDEN', BACKYARD: 'GARDEN', LIFT: 'ELEVATOR' };
const flat = (s: string, map: Record<string, string>) => upper(s).replace(/['’]S?\b/g, '').replace(/COFFEE SHOP/g, 'CAFE').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(w => w !== 'THE').map(w => map[w] ?? w).join(' ');
/** Could these two be one and the same? Numbers and one-word differences like MAN 1 and MAN 2 mean they are not. */
function twins(a: string, b: string, map: Record<string, string>): boolean {
  const x = flat(a, map), y = flat(b, map); if (x === y) return true; if (x.replace(/\D/g, '') !== y.replace(/\D/g, '')) return false; if (x.replace(/ /g, '') === y.replace(/ /g, '')) return true;
  const short = Math.min(x.length, y.length); return short >= 5 && distance(x, y, 1) === 1 && !(x + 'S' === y || y + 'S' === x) && x[0] === y[0];
}
const DAYLIGHT = /\b(DAY|NIGHT|MORNING|AFTERNOON|EVENING|DAWN|DUSK|NOON|MIDNIGHT|SUNSET|SUNRISE)\b/, dark = (t: string) => /NIGHT|MIDNIGHT|EVENING/.test(t);
const GENERIC = /^(THE |A |AN |OLD |YOUNG |FIRST |SECOND |ANOTHER )*(MAN|WOMAN|BOY|GIRL|KID|CHILD|GUY|VOICE|CROWD|ALL|BOTH|EVERYONE|ANNOUNCER|NARRATOR|RADIO|TV|PHONE|COMPUTER|OPERATOR|DISPATCH|DISPATCHER|WAITER|WAITRESS|DRIVER|GUARD|COP|OFFICER|NURSE|DOCTOR|TEACHER|STUDENT|CUSTOMER|CLERK|BARTENDER|CASHIER|NEIGHBOU?R|STRANGER|PASSENGER|REPORTER|SOLDIER)( ?#?\d+)?$/;

export function consistency(blocks: Block[]): Finding[] {
  const out: Finding[] = [], add = (rule: string, about: string, line: number, text: string, fixes: Fix[] = [], lesson?: string) => out.push({ key: `${rule}:${about}`, like: rule, group: 'consistency', line, text, fixes, lesson });
  const lines = blocks.map(b => ({ el: b.el, text: textOf(b) })), people = castIn(lines), cueOf = (n: string) => lines.findIndex(l => l.el === 'character' && parseCue(l.text).name === n), heads = lines.flatMap((l, i) => (l.el === 'scene' && l.text.trim() ? [{ line: i, text: upper(l.text.trim()), h: parseHeading(l.text) }] : [])), sceneAt = (line: number) => lines.slice(0, line + 1).filter(l => l.el === 'scene').length;
  // One person, two spellings
  const cast = people.length > 400 ? [...people].sort((a, b) => b.words - a.words).slice(0, 400) : people; // every pair is compared, so a huge cast is cut to those who talk the most
  cast.forEach((a, i) => cast.slice(i + 1).forEach(b => {
    if (!twins(a.name, b.name, TITLES)) return; const together = a.scenes.some(s => s.speeches > 1 && b.scenes.some(t => t.scene === s.scene && t.speeches > 1)); if (together && flat(a.name, TITLES) !== flat(b.name, TITLES)) return; // talking to each other, so two people
    add('name', [a.name, b.name].sort().join('/'), cueOf(b.name), `${a.name} and ${b.name} look like the same person, spelled two ways.`, [{ kind: 'name', from: b.name, to: a.name, label: `Make both ${a.name}` }, { kind: 'name', from: a.name, to: b.name, label: `Make both ${b.name}` }], 'same-names');
  }));
  // Someone talks before we know they are there
  for (const p of people) {
    const cue = cueOf(p.name), ext = parseCue(lines[cue].text).ext; if (cue < 0 || !p.speeches.length || GENERIC.test(p.name) || ext.some(e => /V\.O\.|O\.S\.|O\.C\./.test(e))) continue; const words = p.name.split(' '), last = words.at(-1)!;
    const seen = lines.findIndex(l => l.el === 'action' && (named(l.text, p.name) || (words.length > 1 && (named(l.text, last) || named(l.text, words[0]))))); if (seen >= 0 && seen < cue) continue;
    add('unseen', p.name, cue, seen < 0 ? `${p.name} speaks, but is never seen in an action line. A few words when we first meet them can help.` : `${p.name} speaks before we see them. You could bring them in with an action line first.`, [], 'first-meeting');
  }
  // Someone with a big part who is never heard of again
  const total = heads.length; if (total >= 8) for (const p of people) { const last = Math.max(...p.scenes.map(s => s.scene)) + 1; if (p.speeches.length >= 8 && last <= total * .6) add('vanishes', p.name, heads[last - 1]?.line ?? 0, `${p.name} has ${p.speeches.length} lines and is not seen again after scene ${last} of ${total}. Is that on purpose?`); }
  // One place, two names
  const places = new Map<string, number[]>(); for (const x of heads) { const l = upper(x.h.location); if (l) places.set(l, [...(places.get(l) ?? []), x.line]); } const all = [...places].sort((a, b) => b[1].length - a[1].length);
  all.forEach(([a], i) => all.slice(i + 1).forEach(([b, at]) => { if (twins(a, b, PLACES)) add('place', [a, b].sort().join('/'), at[0], `${a} and ${b} look like the same place, written two ways.`, [{ kind: 'place', from: b, to: a, label: `Make both ${a}` }, { kind: 'place', from: a, to: b, label: `Make both ${b}` }], 'scene-headings'); }));
  // Time that does not add up
  let now = ''; heads.forEach((x, i) => {
    const t = DAYLIGHT.exec(x.text.slice(x.text.lastIndexOf(' - ') < 0 ? 0 : x.text.indexOf(' - ')))?.[1] ?? '', runsOn = /\bCONTINUOUS\b/.test(x.text);
    if (runsOn && !i) add('first-time', x.text, x.line, 'CONTINUOUS follows straight on from the scene before, and this is the first scene. DAY or NIGHT would tell us when we are.', [], 'new-scene');
    else if (runsOn && t && now && dark(t) !== dark(now)) add('jump', x.text, x.line, `This scene carries straight on, but the one before was ${now} and this says ${t}.`, [], 'new-scene'); if (t) now = t;
  });
  // Things that start and never stop
  const said = (re: RegExp, from = 0) => lines.findIndex((l, i) => i >= from && (l.el === 'action' || l.el === 'transition' || l.el === 'scene') && re.test(l.text.trim()));
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].text.trim(); if (lines[i].el !== 'action') continue;
    if (/^MUSIC\s*:\s*\S/i.test(l) && said(/^MUSIC\b(\s*:|[^:]*\b(STOPS?|FADES?|OUT|ENDS?|CUTS?|DIES|OFF)\b)|\bmusic\b[^.]*\b(stops?|fades?|ends?|cuts? out|dies|off)\b|\b(turns?|switch(?:es)?|shuts?) (?:it|the (?:music|radio|stereo|record|song)) off\b|\bturns? off the (?:music|radio|stereo)\b/i, i + 1) < 0 && sceneAt(i) < total) add('music', l.slice(0, 60), i, 'This music starts, and nothing says when it stops. MUSIC FADES OUT. on a line of its own would do it.', [], 'music-cues');
    for (const [word, re, end] of [['flashback', /^(BEGIN )?FLASHBACK\b/i, /^(END (OF )?FLASHBACK|BACK TO (PRESENT|SCENE|THE PRESENT))/i], ['montage', /^(BEGIN )?MONTAGE\b/i, /^(END (OF )?MONTAGE|BACK TO SCENE)/i]] as const) if (re.test(l) && said(end, i + 1) < 0) add(word, l.slice(0, 60), i, `This ${word} starts, and nothing says when it ends. END ${word.toUpperCase()} on a line of its own would do it.`, [], word === 'montage' ? 'montage' : 'flashbacks');
  }
  return out.sort((a, b) => a.line - b.line);
}
/** The hints from the margins, as findings. */
export const format = (blocks: Block[]): Finding[] => findHints(blocks).map((h: Hint) => ({ key: `hint:${h.kind}:${textOf(blocks[h.line]).trim().slice(0, 60)}`, like: `hint:${h.kind}`, group: 'format', line: h.line, text: h.text, fixes: [], lesson: h.lesson }));
