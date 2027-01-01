// Moving lines. Yjs can only delete and re-add, so each move leaves a record of what went where.
// With it, words a partner typed into the old lines while apart are carried over to the new ones.
import * as Y from 'yjs';
import { Block, ELEMENTS, El, Run } from './script';
import { FRAGMENT, toElement } from './ydoc';
import { push } from './fountain';

interface Move { from: string; text: string; set: string }
export const MOVE = { name: 'move' };
const TIDY = { name: 'tidy-move' };
export const moves = (d: Y.Doc) => d.getMap<Move>('moves');
/** Every move that makes sense. What a co-writer's app sends is never taken on trust. */
export const moveList = (d: Y.Doc): Map<string, Move> => { const out = new Map<string, Move>(); moves(d).forEach((m, k) => { if (typeof m?.from === 'string' && typeof m.text === 'string' && typeof m.set === 'string') out.set(k, m); }); return out; };
const notesOf = (d: Y.Doc) => [...d.getMap('notes').values()].filter((n): n is Y.Map<any> => n instanceof Y.Map);
const known = (d: Y.Doc) => d.getMap<Uint8Array>('moveinfo');
const root = (d: Y.Doc) => d.getXmlFragment(FRAGMENT);
export const lineId = (e: Y.XmlElement | undefined) => (e?._item ? `${e._item.id.client}:${e._item.id.clock}` : '');
const toId = (s: string) => { const [client, clock] = s.split(':').map(Number); return { client, clock }; };
export const lineText = (e: Y.XmlElement) => (e instanceof Y.XmlElement ? e.toArray() : []).map(t => (t instanceof Y.XmlText ? t.toDelta().map((x: any) => (typeof x.insert === 'string' ? x.insert : '')).join('') : '')).join('');

function toBlock(e: Y.XmlElement): Block {
  const runs: Run[] = [], el = e.getAttribute('el') as El;
  for (const t of e.toArray()) if (t instanceof Y.XmlText) for (const d of t.toDelta()) if (typeof d.insert === 'string') push(runs, { t: d.insert, b: !!d.attributes?.strong, i: !!d.attributes?.em, u: !!d.attributes?.underline });
  return { el: ELEMENTS.includes(el) ? el : 'action', runs, color: e.getAttribute('color'), dual: !!e.getAttribute('dual') };
}
/** Move `count` lines starting at `from` so they sit before the line now at `to`. */
export function moveLines(d: Y.Doc, from: number, count: number, to: number): Map<string, string> {
  const f = root(d), ids = new Map<string, string>();
  if (count < 1 || from < 0 || from + count > f.length || to < 0 || to > f.length || (to >= from && to <= from + count)) return ids;
  const old = f.toArray().slice(from, from + count) as Y.XmlElement[]; if (old.some(e => !(e instanceof Y.XmlElement))) return ids; const state = Y.encodeStateVector(d), set = crypto.randomUUID();
  d.transact(() => {
    const copies = old.map(e => toElement(toBlock(e)));
    f.insert(to, copies);
    known(d).set(set, state);
    old.forEach((e, i) => { ids.set(lineId(e), lineId(copies[i])); moves(d).set(lineId(copies[i]), { from: lineId(e), text: lineText(e), set }); });
    notesOf(d).forEach(n => { const p = n.get('pin'), next = p && ids.get(`${p.client}:${p.clock}`); if (next) { n.set('was', p); n.set('pin', toId(next)); } });
    f.delete(to <= from ? from + count : from, count);
  }, MOVE);
  return ids;
}
/** Note that lines went from one place to another, when something other than moveLines moved them. */
export function recordMoves(d: Y.Doc, pairs: { from: string; to: string; text: string }[], before: Uint8Array) {
  if (!pairs.length) return; const set = crypto.randomUUID(); known(d).set(set, before);
  for (const p of pairs) { moves(d).set(p.to, { from: p.from, text: p.text, set }); notesOf(d).forEach(n => { const q = n.get('pin'); if (q && `${q.client}:${q.clock}` === p.from) { n.set('was', q); n.set('pin', toId(p.to)); } }); }
}
/** Where a line lives now, following any moves. */
export function movedTo(d: Y.Doc, id: string): Y.XmlElement | undefined {
  const alive = new Map((root(d).toArray() as Y.XmlElement[]).map(e => [lineId(e), e])), all = [...moveList(d).entries()];
  for (let todo = [id], hops = 0; todo.length && hops < 100; hops++) {
    const next = all.filter(([, m]) => todo.includes(m.from)).map(([k]) => k).sort(), hit = next.find(k => alive.has(k));
    if (hit) return alive.get(hit);
    todo = next;
  }
  return undefined;
}
const shift = (a: string, b: string, at: number) => {
  let p = 0; while (p < a.length && p < b.length && a[p] === b[p]) p++;
  if (at <= p) return at;
  let s = 0; while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  return a.length - at <= s ? b.length - (a.length - at) : Math.min(Math.max(at, p), b.length);
};

/** Watch incoming changes for moves, and bring along any words the mover had not seen. */
export function followMoves(d: Y.Doc): () => void {
  const watch = (tr: Y.Transaction) => {
    if (tr.local || !moves(d).size) return; const moved = moveList(d);
    const f = root(d), saved: { id: string; before: string; add: { at: number; text: string }[] }[] = [], from = new Map([...moved.values()].map(m => [m.from, m.set]));
    Y.iterateDeletedStructs(tr, tr.deleteSet, s => {
      if (!(s instanceof Y.Item) || s.parent !== f || !(s.content instanceof Y.ContentType) || s.id.clock >= (tr.beforeState.get(s.id.client) ?? 0)) return;
      const id = `${s.id.client}:${s.id.clock}`, state = from.has(id) && known(d).get(from.get(id)!); if (!(state instanceof Uint8Array)) return;
      let seen: Map<number, number>; try { seen = Y.decodeStateVector(state); } catch { return; } const add: { at: number; text: string }[] = []; let before = '';
      for (let t = (s.content.type as Y.XmlElement)._start as Y.Item | null; t; t = t.right) {
        if (!(t.content instanceof Y.ContentType)) continue;
        for (let i = (t.content.type as Y.XmlText)._start as Y.Item | null; i; i = i.right) {
          if (!(i.content instanceof Y.ContentString) || (i.deleted && !Y.isDeleted(tr.deleteSet, i.id))) continue;
          const cut = Math.max(0, Math.min(i.length, (seen.get(i.id.client) ?? 0) - i.id.clock)), str = i.content.str;
          before += str.slice(0, cut);
          if (cut < str.length) { const last = add[add.length - 1]; if (last?.at === before.length) last.text += str.slice(cut); else add.push({ at: before.length, text: str.slice(cut) }); }
        }
      }
      if (add.length) saved.push({ id, before, add });
    });
    const twins = new Map<string, string[]>(); moved.forEach((m, k) => twins.set(m.from, [...(twins.get(m.from) ?? []), k]));
    const alive = new Map((f.toArray() as Y.XmlElement[]).map(e => [lineId(e), e]));
    // Both of us moved the same scene: keep one copy, unless the other has been written in since.
    const extra = [...twins.values()].flatMap(ks => ks.filter(k => alive.has(k)).sort().slice(1)).filter(k => lineText(alive.get(k)!) === moved.get(k)!.text);
    if (!saved.length && !extra.length) return;
    d.transact(() => {
      for (const x of saved) {
        const e = movedTo(d, x.id); if (!e) continue; // the scene was deleted later, on purpose
        let t = e.toArray().find(c => c instanceof Y.XmlText) as Y.XmlText | undefined;
        if (!t) { t = new Y.XmlText(); e.insert(0, [t]); }
        const now = lineText(e), then = moved.get(lineId(e))?.text ?? now; // the line when it moved, and as it is now
        for (const a of x.add.slice().reverse()) t.insert(Math.min(shift(then, now, shift(x.before, then, a.at)), t.length), a.text);
      }
      for (const k of extra) { const i = f.toArray().indexOf(alive.get(k)!); if (i >= 0 && f.length > 1) f.delete(i, 1); }
    }, TIDY);
  };
  d.on('afterTransaction', watch);
  return () => d.off('afterTransaction', watch);
}
/** Scenes as [first line, number of lines]. Anything above the first heading stays put. */
export function scenes(els: El[]): [number, number][] {
  const heads = els.flatMap((e, i) => (e === 'scene' ? [i] : []));
  return heads.map((h, i) => [h, (heads[i + 1] ?? els.length) - h]);
}
