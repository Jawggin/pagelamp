// The people in the story. Their lines and scenes come straight from the script; who they are and what they want is kept beside it.
import * as Y from 'yjs';
import { isPictureName } from './board';
import { type Line, charactersIn, parseCue, upper } from './script';

export const CAST = 'cast', MAX_SAID = 2000;
export const CAST_EDIT = { name: 'cast-edit' };
export type Field = 'who' | 'want' | 'pic' | 'made';
export interface Profile { who: string; want: string; pic: string }
// One entry for each thing said about a person, so two people can fill in the same page at once
const SEP = '\n', keyOf = (name: string, f: Field) => tidyName(name) + SEP + f;
export const tidyName = (n: string) => parseCue(n.replace(/\s+/g, ' ').trim()).name.slice(0, 60);
const map = (d: Y.Doc) => d.getMap<string>(CAST), text = (v: unknown) => (typeof v === 'string' ? v.slice(0, MAX_SAID) : '');
export function profile(d: Y.Doc, name: string): Profile { const g = (f: Field) => text(map(d).get(keyOf(name, f))), pic = g('pic'); return { who: g('who'), want: g('want'), pic: isPictureName(pic) ? pic : '' }; }
export function setField(d: Y.Doc, name: string, f: Field, v: string) { const k = keyOf(name, f), now = v.slice(0, MAX_SAID); if (!tidyName(name) || (map(d).get(k) ?? '') === now) return; d.transact(() => { if (now) map(d).set(k, now); else map(d).delete(k); }, CAST_EDIT); }
/** Everyone with a page of their own, whether or not they have spoken yet. */
export const planned = (d: Y.Doc): string[] => [...new Set([...map(d).entries()].filter(([, v]) => text(v)).map(([k]) => k.split(SEP)[0]).filter(Boolean))].sort();
export const forget = (d: Y.Doc, name: string) => d.transact(() => { for (const f of ['who', 'want', 'pic', 'made'] as Field[]) map(d).delete(keyOf(name, f)); }, CAST_EDIT);
/** A person got a new name. If the new name already has a page, whatever it says stays, and only its gaps are filled. */
export function renameCast(d: Y.Doc, from: string, to: string) {
  const a = tidyName(from), b = tidyName(to); if (!a || !b || a === b) return;
  d.transact(() => { for (const f of ['who', 'want', 'pic', 'made'] as Field[]) { const v = map(d).get(keyOf(a, f)); if (v === undefined) continue; if (!map(d).get(keyOf(b, f))) map(d).set(keyOf(b, f), v); map(d).delete(keyOf(a, f)); } }, CAST_EDIT);
}
export function copyCast(from: Y.Doc, to: Y.Doc) { to.transact(() => map(from).forEach((v, k) => { if (text(v)) map(to).set(k, text(v)); })); }

export interface Speech { /** Where the words begin, not the name above them. */ line: number; scene: number; text: string; ext: string }
export interface Person { name: string; speeches: Speech[]; /** Scene numbers from 0, or -1 for anything above the first heading. */ scenes: { scene: number; speeches: number }[]; words: number }
const letters = /[\p{L}\p{N}]/u, sentence = (s: string) => s.toLowerCase().replace(/(^|[\s'’-])\p{L}/gu, c => c.toUpperCase());
/** Is this person named here? Only as a name, so a character called Art is not in every scene with some art in it. */
export function named(textIn: string, name: string): boolean {
  for (const n of new Set([name, sentence(name)])) for (let i = textIn.indexOf(n); i >= 0; i = textIn.indexOf(n, i + 1)) if (!letters.test(textIn[i - 1] ?? ' ') && !letters.test(textIn[i + n.length] ?? ' ')) return true;
  return false;
}
/** Everyone who speaks, most lines first. */
export function castIn(lines: Line[]): Person[] {
  const people = new Map<string, Person>(charactersIn(lines).map(n => [n, { name: n, speeches: [], scenes: [], words: 0 }])), action: string[] = []; let scene = -1, now: { p: Person; s: Speech } | null = null;
  lines.forEach((l, i) => {
    if (l.el === 'scene') scene++; if (l.el === 'character') { const c = parseCue(l.text), p = people.get(c.name); now = null; if (p) { const s = { line: i, scene, text: '', ext: c.ext.filter(e => !/CONT/i.test(e)).join(', ') }; p.speeches.push(s); now = { p, s }; } }
    else if (l.el === 'dialogue' && now) { if (!now.s.text) now.s.line = i; now.s.text += (now.s.text ? ' ' : '') + l.text.replace(/\s*\n\s*/g, ' ').trim(); } else if (l.el !== 'paren') now = null;
    if (l.el === 'action') action[scene + 1] = (action[scene + 1] ?? '') + l.text + '\n';
  });
  for (const p of people.values()) {
    p.speeches = p.speeches.filter(s => s.text); p.words = p.speeches.reduce((n, s) => n + (s.text.match(/[\p{L}\p{N}'’]+/gu)?.length ?? 0), 0);
    const count = new Map<number, number>(); for (const s of p.speeches) count.set(s.scene, (count.get(s.scene) ?? 0) + 1); action.forEach((t, n) => { if (!count.has(n - 1) && named(t, p.name)) count.set(n - 1, 0); });
    p.scenes = [...count].sort((a, b) => a[0] - b[0]).map(([scene, speeches]) => ({ scene, speeches }));
  }
  return [...people.values()].sort((a, b) => b.speeches.length - a.speeches.length || (a.name < b.name ? -1 : 1));
}
/** Scenes that someone without a line yet is named in. */
export function scenesNaming(lines: Line[], name: string): number[] { const out = new Set<number>(); let scene = -1; for (const l of lines) { if (l.el === 'scene') scene++; if (l.el === 'action' && named(l.text, upper(name))) out.add(scene); } return [...out]; }
