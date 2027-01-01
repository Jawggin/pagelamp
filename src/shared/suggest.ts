// Suggested changes. A suggestion is a note that carries the lines it would like to see.
// Nothing touches the script until someone accepts it, so pages and exports never show words nobody has agreed to.
import * as Y from 'yjs';
import { lineFinder } from './board';
import { lineId, lineText } from './moves';
import { ELEMENTS, type El, isBlank, isCaps, upper } from './script';
import { FRAGMENT, toElement } from './ydoc';

/** One line of a suggestion. With a name it changes that line; without, it is a new line after the one before it. */
export interface Edit { line?: string; el: El; wasEl?: El; was?: string; text: string; cut?: boolean }
/** Accepting is one change of its own, so one undo takes it back and opens the suggestion again. */
export const ACCEPT = { name: 'accept' };
export const MAX_EDITS = 60, MAX_EDIT = 5000;
const str = (v: unknown) => (typeof v === 'string' ? v.slice(0, MAX_EDIT) : ''), el = (v: unknown): El => (ELEMENTS.includes(v as El) ? (v as El) : 'action');
const lines = (d: Y.Doc) => d.getXmlFragment(FRAGMENT).toArray() as Y.XmlElement[];

const noteAt = (d: Y.Doc, id: string) => { const m = d.getMap('notes').get(id); return m instanceof Y.Map ? (m as Y.Map<any>) : undefined; };
/** What a co-writer sent, or null if it makes no sense. */
export function readEdits(v: unknown): Edit[] | null {
  let all: unknown; try { all = typeof v === 'string' && v.length < 1e6 ? JSON.parse(v) : null; } catch { return null; } if (!Array.isArray(all)) return null;
  const out = all.slice(0, MAX_EDITS).map((e: any): Edit => (typeof e?.line === 'string' && /^\d{1,16}:\d{1,16}$/.test(e.line) ? { line: e.line, el: el(e.el), wasEl: el(e.wasEl ?? e.el), was: str(e.was), text: str(e.text), ...(e.cut === true && { cut: true }) } : { el: el(e?.el), text: str(e?.text) })); return out.some(e => e.line) ? out : null;
}
export const startEdits = (d: Y.Doc, from: number, to: number): Edit[] => lines(d).slice(from, Math.min(to + 1, from + MAX_EDITS / 2)).map(e => ({ line: lineId(e), el: el(e.getAttribute('el')), wasEl: el(e.getAttribute('el')), was: lineText(e), text: lineText(e) }));
export const tidy = (e: Edit): Edit => { let t = isCaps(e.el) ? upper(e.text.replace(/\s*\n\s*/g, ' ')).trim() : e.text.trim(); if (e.el === 'paren' && t) t = `(${t.replace(/^\(|\)$/g, '')})`; return e.line && t === e.was?.trim() && e.el === e.wasEl ? { ...e, text: e.was! } : { ...e, text: t, ...(e.line && isBlank(e.el, t) && !isBlank(e.wasEl!, e.was!) && { cut: true }) }; };
export const changes = (e: Edit) => !!e.cut || (e.line ? e.text !== e.was || e.el !== e.wasEl : !isBlank(e.el, e.text));
export const worth = (all: Edit[]) => all.some(changes);

export function addSuggestion(d: Y.Doc, edits: Edit[], say: string, by: string, to: string): string | null {
  const all = edits.map(tidy).filter(e => e.line || changes(e)); if (!worth(all)) return null; const at = lineFinder(d)([all.find(e => e.line && changes(e))?.line ?? all.find(e => e.line)!.line!]), e = lines(d)[at]; if (!e?._item) return null;
  const id = crypto.randomUUID(), { client, clock } = e._item.id, words = all.filter(changes).map(x => (x.cut ? `Cut: ${x.was}` : x.text)).join('\n').slice(0, 1500);
  // Older versions of the app show the text as an ordinary note
  d.transact(() => { const m = new Y.Map<any>(); for (const [k, v] of Object.entries({ text: `${say ? say + '\n' : ''}Suggestion: ${words}`, say, by, to, at: Date.now(), done: false, quote: lineText(e).slice(0, 80), pin: { client, clock }, change: JSON.stringify(all) })) m.set(k, v); d.getMap('notes').set(id, m); }); return id;
}
/** Where things stand: lines that someone has rewritten since, and lines that are gone. */
export function standing(d: Y.Doc, edits: Edit[]): { stale: number; gone: number; usable: boolean } {
  const find = lineFinder(d), all = lines(d); let stale = 0, gone = 0, left = 0;
  for (const e of edits) if (e.line) { const at = find([e.line]); if (at < 0) { if (changes(e)) gone++; } else { left++; if (changes(e) && lineText(all[at]) !== e.was) stale++; } } return { stale, gone, usable: left > 0 && edits.some(e => changes(e) && (!e.line || find([e.line]) >= 0)) };
}
/** Change only the letters that differ, so styles, cursors and notes on the rest stay put. */
function setText(e: Y.XmlElement, next: string) {
  const parts = e.toArray().filter((t): t is Y.XmlText => t instanceof Y.XmlText), old = lineText(e); if (old === next) return;
  if (parts.length !== 1) { if (e.length) e.delete(0, e.length); if (next) { const t = new Y.XmlText(); t.insert(0, next); e.insert(0, [t]); } return; }
  let a = 0; while (a < old.length && a < next.length && old[a] === next[a]) a++; let b = 0; while (b < old.length - a && b < next.length - a && old[old.length - 1 - b] === next[next.length - 1 - b]) b++;
  if (old.length - b > a) parts[0].delete(a, old.length - b - a); if (next.length - b > a) parts[0].insert(a, next.slice(a, next.length - b));
}
export function accept(d: Y.Doc, id: string): boolean {
  const m = noteAt(d, id), edits = m && readEdits(m.get('change')); if (!m || !edits || m.get('done') || !standing(d, edits).usable) return false; const f = d.getXmlFragment(FRAGMENT);
  d.transact(() => {
    let after: Y.XmlElement | null = null; const waiting: Edit[] = [], put = (e: Edit, at: number) => { const made = toElement({ el: e.el, runs: e.text ? [{ t: e.text }] : [] }); f.insert(at, [made]); return made; }, cut: Y.XmlElement[] = [];
    for (const e of edits) {
      if (!e.line) { if (!after) waiting.push(e); else after = put(e, lines(d).indexOf(after) + 1); continue; }
      const now = lines(d)[lineFinder(d)([e.line])]; if (!now) continue; for (const w of waiting.splice(0)) put(w, lines(d).indexOf(now)); after = now;
      if (e.cut) cut.push(now); else if (changes(e)) { setText(now, e.text); if (e.el !== now.getAttribute('el')) now.setAttribute('el', e.el); }
    }
    for (const e of cut) { if (f.length > 1) f.delete(lines(d).indexOf(e), 1); else setText(e, ''); } // a script always keeps one line
    m.set('done', true); m.set('answer', 'yes');
  }, ACCEPT); return true;
}
export const decline = (d: Y.Doc, id: string) => d.transact(() => { const m = noteAt(d, id); m?.set('answer', 'no'); m?.set('done', true); });
