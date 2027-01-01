// A line or two about what happens in each scene. Kept beside the script, not in it: it is never on the page or in an export,
// and a co-writer on an older version cannot wipe it by editing the heading.
import * as Y from 'yjs';
import { lineFinder, lineName, listScenes } from './board';
import { type Layout, ROWS } from './layout';

/** Under the heading's first known name, so two people starting on the same scene write to the same card. */
interface Entry { about: string; names: string[]; /** From a story shape: what this part is called, and a question about it. */ part?: string; ask?: string }
export const CARDS = 'cards', MAX_ABOUT = 600;
/** Marks changes made on a card, so they undo along with the script. */
export const CARD_EDIT = { name: 'card-edit' };
const KEEP = { name: 'keep-cards' };
const entries = (doc: Y.Doc) => [...doc.getMap<Entry>(CARDS).entries()].flatMap(([key, e]) => (typeof e?.about === 'string' && Array.isArray(e.names) ? [{ key, about: e.about.slice(0, MAX_ABOUT), ...(typeof e.part === 'string' && e.part && { part: e.part.slice(0, 40) }), ...(typeof e.ask === 'string' && e.ask && { ask: e.ask.slice(0, 300) }), names: e.names.filter(n => typeof n === 'string').slice(0, 12) }] : []));
const placed = (doc: Y.Doc) => { const all = entries(doc); if (!all.length) return []; const where = lineFinder(doc); return all.map(e => ({ ...e, line: where([...e.names, e.key]) })).filter(e => e.line >= 0).sort((a, b) => (a.key < b.key ? -1 : 1)); };

/** What each scene is about, by the line its heading is on. */
export function aboutScenes(doc: Y.Doc): Map<number, string> { const out = new Map<number, string>(); for (const e of placed(doc)) if (!out.get(e.line)) out.set(e.line, e.about); return out; }
const hints = (e: { part?: string; ask?: string } | undefined) => ({ ...(e?.part && { part: e.part }), ...(e?.ask && { ask: e.ask }) });
/** The name and question each scene was given by a story shape. */
export function promptsFor(doc: Y.Doc): Map<number, { part?: string; ask?: string }> { const out = new Map<number, { part?: string; ask?: string }>(); for (const e of placed(doc)) if ((e.part || e.ask) && !out.has(e.line)) out.set(e.line, hints(e)); return out; }
export function setPrompts(doc: Y.Doc, prompts: { part: string; ask: string }[]) {
  const heads = listScenes(doc); doc.transact(() => prompts.slice(0, heads.length).forEach((p, i) => { const name = lineName(doc, heads[i].line); if (p?.part || p?.ask) doc.getMap<Entry>(CARDS).set(name, { about: '', names: [name], ...hints({ part: String(p.part ?? '').slice(0, 40), ask: String(p.ask ?? '').slice(0, 300) }) }); }));
}
export function setAbout(doc: Y.Doc, line: number, text: string) {
  const name = lineName(doc, line), about = text.slice(0, MAX_ABOUT); if (!name) return;
  const had = placed(doc).filter(e => e.line === line), key = (had.find(e => e.about) ?? had[0])?.key ?? name; if ((had.find(e => e.key === key)?.about ?? '') === about) return;
  doc.transact(() => doc.getMap<Entry>(CARDS).set(key, { about, ...hints(had.find(e => e.key === key)), names: [...new Set([name, ...(had.find(e => e.key === key)?.names ?? [])])].slice(0, 12) }), CARD_EDIT);
}
/** Write down each heading's present name. What links a line to the one undo brought back is forgotten when the app closes. */
export function keepCards(doc: Y.Doc) {
  const stale = placed(doc).map(e => ({ ...e, now: lineName(doc, e.line) })).filter(e => e.names[0] !== e.now); if (!stale.length) return;
  doc.transact(() => stale.forEach(e => doc.getMap<Entry>(CARDS).set(e.key, { about: e.about, ...hints(e), names: [...new Set([e.now, ...e.names])].slice(0, 12) })), KEEP);
}
export function copyCards(from: Y.Doc, to: Y.Doc) { const all = aboutScenes(from), asked = promptsFor(from); to.transact(() => all.forEach((about, line) => { const name = lineName(to, line); if (name) to.getMap<Entry>(CARDS).set(name, { about, ...hints(asked.get(line)), names: [name] }); })); }

/** How long each scene runs, in pages, given the lines their headings are on. */
export function sceneLengths(l: Layout, heads: number[]): number[] {
  const at = new Map<number, number>(); l.pages.forEach((p, n) => p.lines.forEach(x => { if (x.kind === 'text' && !at.has(x.block)) at.set(x.block, n * ROWS + x.row); }));
  return heads.map((h, i) => Math.max(0, (i + 1 < heads.length ? at.get(heads[i + 1]) ?? l.rows : l.rows) - (at.get(h) ?? l.rows)) / ROWS);
}
export function sayLength(pages: number): string {
  const q = Math.max(1, Math.round(pages * 4)), whole = Math.floor(q / 4), part = ['', '¼', '½', '¾'][q % 4];
  return `${whole || ''}${part} page${q > 4 ? 's' : ''}`;
}
