// Who is who, notes pinned to lines, and who changed what. All of it lives in the shared document.
import * as Y from 'yjs';
import { FRAGMENT } from './ydoc';
import { lineId, lineText, moveList } from './moves';
import { CATCH_UP, MERGED } from './sync';
import { type Edit, readEdits } from './suggest';

export interface Me { id: string; name: string }
export interface Person { id: string; name: string; color: string }
export const COLORS = ['#c2410c', '#0f766e', '#7c3aed', '#be185d', '#4d7c0f', '#0369a1'];
const people = (d: Y.Doc) => d.getMap<{ name: string; color: string }>('people');
const clients = (d: Y.Doc) => d.getMap<string>('clients');
export const HOUSEKEEPING = { name: 'housekeeping' };

export function listPeople(d: Y.Doc): Person[] {
  return [...people(d).entries()].map(([id, p]) => ({ id, name: String(p?.name ?? '').slice(0, 40) || 'Someone', color: /^#[0-9a-f]{6}$/i.test(p?.color) ? p.color : COLORS[0] })).sort((a, b) => (a.id < b.id ? -1 : 1));
}
export const person = (d: Y.Doc, id: string | undefined) => listPeople(d).find(p => p.id === id);
/** Put me in the script's cast of writers, with a color nobody else has. */
export function introduce(d: Y.Doc, me: Me) {
  const all = listPeople(d), mine = all.find(p => p.id === me.id);
  // If two people picked the same color at once, only the later id moves, so they do not swap forever.
  const clash = mine && all.some(p => p.id < me.id && p.color === mine.color);
  const color = mine && !clash ? mine.color : COLORS.find(c => !all.some(p => p.id !== me.id && p.color === c)) ?? COLORS[0];
  const name = me.name.trim().slice(0, 40) || 'Someone';
  if (mine?.name !== name || mine.color !== color) d.transact(() => people(d).set(me.id, { name, color }), HOUSEKEEPING);
}
/** Remember that this session's edits are mine. */
export function signEdits(d: Y.Doc, me: Me) { const k = String(d.clientID); if (clients(d).get(k) !== me.id) d.transact(() => clients(d).set(k, me.id), HOUSEKEEPING); }

// ---------- notes ----------
export interface Reply { id: string; text: string; by: string; at: number }
export interface Note { replies: Reply[]; id: string; text: string; by: string; to: string; at: number; done: boolean; quote: string; line: number; /** A suggested change, and what came of it. */ change?: Edit[]; answer?: 'yes' | 'no' }
const notes = (d: Y.Doc) => d.getMap<Y.Map<any>>('notes');
const kids = (d: Y.Doc) => d.getXmlFragment(FRAGMENT).toArray() as Y.XmlElement[];
const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');
/** One note, if that is what it is. What a co-writer's app sends is never taken on trust. */
const noteOf = (d: Y.Doc, id: string) => { const m = notes(d).get(id) as unknown; return m instanceof Y.Map ? (m as Y.Map<any>) : undefined; };
const plainText = (e: Y.XmlElement) => (e instanceof Y.XmlElement ? e.toArray() : []).map(t => (t instanceof Y.XmlText ? t.toDelta().map((x: any) => (typeof x.insert === 'string' ? x.insert : '')).join('') : '')).join('');
type Id = { client: number; clock: number };

export function addNote(d: Y.Doc, line: number, text: string, by: string, to: string): string {
  const el = kids(d)[line], id = crypto.randomUUID();
  if (!el?._item) throw new Error('That line is gone.');
  d.transact(() => {
    const m = new Y.Map<any>(), { client, clock } = el._item!.id;
    for (const [k, v] of Object.entries({ text, by, to, at: Date.now(), done: false, quote: plainText(el).slice(0, 80), pin: { client, clock } })) m.set(k, v);
    notes(d).set(id, m);
  }, HOUSEKEEPING);
  return id;
}
export const editNote = (d: Y.Doc, id: string, part: Partial<Pick<Note, 'text' | 'to' | 'done'>>) => d.transact(() => { const m = noteOf(d, id); if (m) for (const [k, v] of Object.entries(part)) m.set(k, v); }, HOUSEKEEPING);
// Each reply is its own entry on the note, so two people answering at the same moment both get through.
const REPLY = 'reply:';
export function addReply(d: Y.Doc, note: string, text: string, by: string): string | null {
  const m = noteOf(d, note), t = text.trim().slice(0, 2000), id = crypto.randomUUID(); if (!m || !t) return null;
  d.transact(() => m.set(REPLY + id, { text: t, by, at: Date.now() }), HOUSEKEEPING); return id;
}
export const deleteReply = (d: Y.Doc, note: string, id: string) => d.transact(() => noteOf(d, note)?.delete(REPLY + id), HOUSEKEEPING);
const repliesOf = (m: Y.Map<any>): Reply[] => [...m.entries()].filter(([k, r]) => k.startsWith(REPLY) && typeof r?.text === 'string' && r.text).map(([k, r]) => ({ id: k.slice(REPLY.length), text: r.text.slice(0, 2000), by: String(r.by ?? ''), at: Number(r.at) || 0 })).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
/** Tells when someone else answers a note while the script is open. Catching up after being apart does not count. */
export function onReply(d: Y.Doc, f: (r: Reply) => void): () => void {
  const watch = (events: Y.YEvent<any>[], tr: Y.Transaction) => { if (tr.local || tr.origin === CATCH_UP || tr.origin === MERGED) return; for (const e of events) if (e.target !== notes(d) && e.target instanceof Y.Map) { const all = repliesOf(e.target); e.changes.keys.forEach((c, k) => { const r = c.action === 'add' && k.startsWith(REPLY) && all.find(x => REPLY + x.id === k); if (r) f(r); }); } };
  notes(d).observeDeep(watch); return () => notes(d).unobserveDeep(watch);
}
export const deleteNote = (d: Y.Doc, id: string) => d.transact(() => notes(d).delete(id), HOUSEKEEPING);
export const noteCount = (d: Y.Doc) => notes(d).size;

/** Every note, with the line it is on now, or -1 if that line was deleted. */
export function listNotes(d: Y.Doc): Note[] {
  if (!notes(d).size) return [];
  const all = kids(d), at = new Map(all.map((e, i) => [`${e._item!.id.client}:${e._item!.id.clock}`, i]));
  const where = (given: unknown): number => {
    let pin = given as Id | undefined; if (!Number.isSafeInteger(pin?.client) || !Number.isSafeInteger(pin?.clock) || pin!.client < 0 || pin!.clock < 0) return -1;
    for (let hops = 0; pin && hops < 50; hops++) {
      const i = at.get(`${pin.client}:${pin.clock}`); if (i !== undefined) return i;
      // Deleted then brought back by undo: Yjs leaves a forwarding address.
      if (pin.clock >= Y.getState(d.store, pin.client)) return -1;
      const s = Y.getItem(d.store, pin as Y.ID) as Y.Item; pin = s instanceof Y.Item && s.redone ? s.redone : undefined;
    }
    return -1;
  };
  return [...notes(d).keys()].flatMap((id): Note[] => {
    const m = noteOf(d, id); if (!m) return [];
    let line = where(m.get('pin')); if (line < 0 && m.get('was')) line = where(m.get('was'));
    if (line < 0 && m.get('quote')) { const same = all.map((e, i) => i).filter(i => plainText(all[i]).slice(0, 80) === m.get('quote')); if (same.length === 1) line = same[0]; }
    const change = m.get('change') ? readEdits(m.get('change')) : null, answer = m.get('answer');
    return [{ id, replies: repliesOf(m), ...(change && { change, ...(['yes', 'no'].includes(answer) && { answer }) }), text: str(change ? m.get('say') : m.get('text'), 5000), by: str(m.get('by'), 60), to: str(m.get('to'), 60), at: Number(m.get('at')) || 0, done: !!m.get('done'), quote: str(m.get('quote'), 200), line }];
  }).sort((a, b) => (a.line < 0 ? 1 : b.line < 0 ? -1 : a.line - b.line) || a.at - b.at);
}

// ---------- what changed while we were apart ----------
export interface Changed { line: number; from: number; to: number; by: Person | undefined; kind: 'text' | 'type' | 'moved' }
export interface Removed { line: number; at: number; text: string }
type Ranges = Map<number, [number, number][]>;

export class Changes {
  private ranges: Ranges = new Map();
  private gone: { text: string; pos: Y.RelativePosition }[] = [];
  constructor(private doc: Y.Doc, private me: string, seen?: Uint8Array) {
    if (seen) { const was = Y.decodeStateVector(seen); for (const [c, n] of Y.decodeStateVector(Y.encodeStateVector(doc))) this.add(c, was.get(c) ?? 0, n); }
    doc.on('afterTransaction', this.watch);
  }
  private add(client: number, from: number, to: number) { if (to > from) this.ranges.set(client, [...(this.ranges.get(client) ?? []), [from, to]]); }
  private watch = (tr: Y.Transaction) => {
    if (tr.origin !== CATCH_UP && tr.origin !== MERGED) return;
    for (const [c, n] of tr.afterState) this.add(c, tr.beforeState.get(c) ?? 0, n);
    const root = this.doc.getXmlFragment(FRAGMENT);
    const inScript = (i: Y.Item | null) => { for (let p: any = i?.parent; p; p = p._item?.parent) if (p === root) return true; return false; };
    const moved = new Set([...moveList(this.doc).values()].map(m => m.from)), left = (i: Y.Item | null) => { for (; i; i = (i.parent as Y.AbstractType<any>)._item) if (moved.has(`${i.id.client}:${i.id.clock}`)) return true; return false; };
    const spots = new Map<Y.Item | Y.AbstractType<any>, { text: string; pos: Y.RelativePosition }>();
    Y.iterateDeletedStructs(tr, tr.deleteSet, s => {
      if (!(s instanceof Y.Item) || s.id.clock >= (tr.beforeState.get(s.id.client) ?? 0) || !(s.content instanceof Y.ContentString) || !inScript(s) || left(s)) return;
      // Climb to the nearest place that still exists, so the mark has somewhere to sit.
      let item: Y.Item = s, parent = s.parent as Y.AbstractType<any>;
      while (parent._item?.deleted) { item = parent._item; parent = item.parent as Y.AbstractType<any>; }
      let next = item.right; while (next && next.deleted) next = next.right;
      const key = next ?? parent, had = spots.get(key);
      if (had) had.text += (item !== s && !had.text.endsWith(' ') ? ' ' : '') + s.content.str;
      else spots.set(key, { text: s.content.str, pos: next ? new Y.RelativePosition(null, null, next.id, 0) : Y.createRelativePositionFromTypeIndex(parent, parent._length, -1) });
    });
    this.gone.push(...spots.values());
  };
  get any() { return this.ranges.size > 0 || this.gone.length > 0; }
  clear() { this.ranges.clear(); this.gone = []; }
  stop() { this.doc.off('afterTransaction', this.watch); }

  /** Where the changes are now, as line numbers and offsets into each line. */
  find(): { changed: Changed[]; removed: Removed[] } {
    const changed: Changed[] = [], removed: Removed[] = [];
    if (!this.any) return { changed, removed };
    const all = kids(this.doc), who = new Map(listPeople(this.doc).map(p => [p.id, p])), owner = clients(this.doc);
    const theirs = (c: number) => owner.get(String(c)) !== this.me;
    const parts = (i: Y.Item) => (this.ranges.get(i.id.client) ?? []).map(([a, b]) => [Math.max(a - i.id.clock, 0), Math.min(b - i.id.clock, i.length)]).filter(([a, b]) => b > a);
    const shifted = moveList(this.doc);
    all.forEach((e, line) => {
      if (!(e instanceof Y.XmlElement)) return;
      const m = shifted.get(lineId(e)), id = e._item!.id;
      if (m && lineText(e) === m.text) { // the same words in a new place: say so once, at the heading
        if (e.getAttribute('el') === 'scene' && theirs(id.client) && m.text && parts(e._item!).length) changed.push({ line, from: 0, to: m.text.length, by: who.get(owner.get(String(id.client)) ?? ''), kind: 'moved' });
        return;
      }
      let at = 0;
      for (const t of e.toArray()) if (t instanceof Y.XmlText) for (let i = t._start; i; i = i.right) {
        if (i.deleted || !(i.content instanceof Y.ContentString)) continue;
        if (theirs(i.id.client)) for (const [a, b] of parts(i)) {
          const by = who.get(owner.get(String(i.id.client)) ?? ''), last = changed[changed.length - 1];
          if (last && last.line === line && last.to === at + a && last.by === by) last.to = at + b; else changed.push({ line, from: at + a, to: at + b, by, kind: 'text' });
        }
        at += i.length;
      }
      const el = (e as any)._map.get('el') as Y.Item | undefined;
      if (el && theirs(el.id.client) && parts(el).length && changed[changed.length - 1]?.line !== line && at) changed.push({ line, from: 0, to: at, by: who.get(owner.get(String(el.id.client)) ?? ''), kind: 'type' });
    });
    const root = this.doc.getXmlFragment(FRAGMENT);
    for (const g of this.gone) {
      if (!g.text.trim()) continue;
      const p = Y.createAbsolutePositionFromRelativePosition(g.pos, this.doc); if (!p) continue;
      if (p.type === root) { if (all.length) removed.push({ line: Math.min(p.index, all.length - 1), at: 0, text: g.text }); continue; }
      let el: any = p.type, off = p.index;
      if (el instanceof Y.XmlText) { for (let s = el._item?.left; s; s = s.left) if (!s.deleted) off += (s.content as any).type?.length ?? 0; el = el.parent; }
      const line = all.indexOf(el); if (line >= 0) removed.push({ line, at: off, text: g.text });
    }
    return { changed, removed };
  }
}
