// The board: pictures and notes laid out beside a script. Where things are lives in the document, like the script does,
// so it is saved and shared the same way. The pictures themselves are files, named after their own contents.
import * as Y from 'yjs';
import { lineId, lineText, moveList } from './moves';
import { FRAGMENT } from './ydoc';

export const BOARD = 'board';
/** Marks my own changes to the board, so that undoing never touches a co-writer's. */
export const BOARD_EDIT = { name: 'board-edit' };
export const MAX_PICTURE = 4e6, MAX_SIDE = 2400, MAX_ITEMS = 300, MAX_TEXT = 2000, REACH = 20000;
export interface Item { id: string; kind: 'picture' | 'note'; pic?: string; text?: string; /** The heading it is tagged to, by the name that line had at the time. */ scene?: string; x: number; y: number; w: number; h: number; z: number }

const PIC = /^[0-9a-f]{64}$/;
export const isPictureName = (s: unknown): s is string => typeof s === 'string' && PIC.test(s);
const num = (v: unknown, lo: number, hi: number, or: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or);

/** What is on the board, back to front. Anything that makes no sense is left out. */
export function readBoard(doc: Y.Doc): Item[] {
  const out: Item[] = [];
  doc.getMap(BOARD).forEach((m, id) => {
    if (!(m instanceof Y.Map) || out.length >= MAX_ITEMS) return;
    const kind = m.get('kind'), pic = m.get('pic'); if (kind === 'picture' ? !isPictureName(pic) : kind !== 'note') return;
    const at = { x: num(m.get('x'), 0, REACH, 0), y: num(m.get('y'), 0, REACH, 0), w: num(m.get('w'), 60, 3000, 240), h: num(m.get('h'), 40, 3000, 160), z: num(m.get('z'), 0, 1e9, 0) };
    const scene = m.get('scene');
    out.push(kind === 'picture' ? { id, kind, pic: pic as string, ...(typeof scene === 'string' && /^\d+:\d+$/.test(scene) && { scene }), ...at } : { id, kind: 'note', text: String(m.get('text') ?? '').slice(0, MAX_TEXT), ...at });
  });
  return out.sort((a, b) => a.z - b.z || (a.id < b.id ? -1 : 1));
}
/** Every picture this script uses: on the Board, and on its characters' pages. */
export const picturesIn = (doc: Y.Doc) => [...new Set([...readBoard(doc).flatMap(i => i.pic ?? []), ...[...doc.getMap('cast').entries()].filter(([k, v]) => k.endsWith('\npic') && isPictureName(v)).map(([, v]) => v as string).slice(0, MAX_ITEMS)])];

/** Add things, in front of what is there. Returns their names. */
export function addItems(doc: Y.Doc, items: Omit<Item, 'id' | 'z'>[]): string[] {
  const top = Math.max(0, ...readBoard(doc).map(i => i.z)), room = Math.max(0, MAX_ITEMS - doc.getMap(BOARD).size);
  return doc.transact(() => items.slice(0, room).map((it, n) => {
    const id = crypto.randomUUID(); doc.getMap(BOARD).set(id, new Y.Map(Object.entries({ ...it, z: top + 1 + n }))); return id;
  }), BOARD_EDIT);
}
export function changeItem(doc: Y.Doc, id: string, to: Partial<Pick<Item, 'x' | 'y' | 'w' | 'h' | 'z' | 'text'>>) {
  const m = doc.getMap(BOARD).get(id); if (!(m instanceof Y.Map)) return;
  doc.transact(() => { for (const [k, v] of Object.entries(to)) if (m.get(k) !== v) m.set(k, v); }, BOARD_EDIT);
}
export const removeItem = (doc: Y.Doc, id: string) => doc.transact(() => doc.getMap(BOARD).delete(id), BOARD_EDIT);
export function copyBoard(from: Y.Doc, to: Y.Doc) {
  const tags = taggedLines(from), lines = to.getXmlFragment(FRAGMENT); // the copy has the same lines, under new names
  to.transact(() => { for (const { id, scene: _, ...it } of readBoard(from)) { const line = tags.get(id); to.getMap(BOARD).set(id, new Y.Map(Object.entries({ ...it, ...(line !== undefined && { scene: lineId(lines.get(line) as Y.XmlElement) }) }))); } });
}

// ---------- pictures tagged to scenes ----------
const allLines = (doc: Y.Doc) => doc.getXmlFragment(FRAGMENT).toArray() as Y.XmlElement[];
/** Every scene in the script, with the line its heading is on. */
export const listScenes = (doc: Y.Doc) => allLines(doc).flatMap((e, line) => (e.getAttribute('el') === 'scene' ? [{ line, text: lineText(e).trim() }] : []));
/** Tag a picture to the scene headed by this line, or to none. */
export function tagScene(doc: Y.Doc, id: string, line: number | null) {
  const m = doc.getMap(BOARD).get(id), e = line === null ? undefined : allLines(doc)[line]; if (!(m instanceof Y.Map) || m.get('kind') !== 'picture' || (line !== null && e?.getAttribute('el') !== 'scene')) return;
  doc.transact(() => { if (e) m.set('scene', lineId(e)); else m.delete('scene'); m.delete('was'); }, BOARD_EDIT);
}
const earlier = (doc: Y.Doc, id: string) => String((doc.getMap(BOARD).get(id) as Y.Map<unknown>).get('was') ?? '').split(' ').filter(s => /^\d+:\d+$/.test(s)).slice(0, 12);
/** Finds where a line is now from any name it has had: after moves, and after being deleted and brought back. -1 if it is gone. */
export function lineFinder(doc: Y.Doc): (names: string[]) => number {
  const at = new Map(allLines(doc).map((e, i) => [lineId(e), i])), next = new Map<string, string[]>();
  moveList(doc).forEach((m, to) => next.set(m.from, [...(next.get(m.from) ?? []), to].sort()));
  return names => {
    const seen = new Set<string>(), todo = [...names];
    for (let n = todo.shift(); n; n = todo.shift()) {
      if (seen.has(n)) continue; seen.add(n);
      const i = at.get(n); if (i !== undefined) return i;
      const [client, clock] = n.split(':').map(Number);
      if (clock < Y.getState(doc.store, client)) { const s = Y.getItem(doc.store, Y.createID(client, clock)) as unknown; if (s instanceof Y.Item && s.redone) todo.push(`${s.redone.client}:${s.redone.clock}`); } // brought back by undo
      todo.push(...(next.get(n) ?? []));
    }
    return -1;
  };
}
export const lineName = (doc: Y.Doc, line: number) => lineId(allLines(doc)[line]);
/** Which line each tagged picture belongs to now. A tag follows its scene; while the scene is gone, so is the tag. */
export function taggedLines(doc: Y.Doc): Map<string, number> {
  const out = new Map<string, number>(), tagged = readBoard(doc).filter(i => i.scene); if (!tagged.length) return out;
  const all = allLines(doc), where = lineFinder(doc);
  for (const i of tagged) { const line = where([i.scene!, ...earlier(doc, i.id)]); if (line >= 0 && all[line].getAttribute('el') === 'scene') out.set(i.id, line); }
  return out;
}
/** The pictures tagged to one scene, in the order they are read on the Board: top to bottom, then left to right. */
export function sceneItems(doc: Y.Doc, line: number): Item[] { const tags = taggedLines(doc); return readBoard(doc).filter(i => tags.get(i.id) === line).sort((a, b) => a.y - b.y || a.x - b.x); }
const KEEP_TAGS = { name: 'keep-tags' };
/** Write down the heading's present name, and its earlier ones. What links a line to the one undo brought back is forgotten when the app closes. */
export function keepTags(doc: Y.Doc) {
  const all = allLines(doc), stale = [...taggedLines(doc)].map(([id, line]) => ({ id, m: doc.getMap(BOARD).get(id) as Y.Map<unknown>, now: lineId(all[line]) })).filter(x => x.m.get('scene') !== x.now); if (!stale.length) return;
  doc.transact(() => stale.forEach(({ id, m, now }) => { const was = [...new Set([String(m.get('scene')), ...earlier(doc, id)])].filter(s => s !== now).slice(0, 12); m.set('was', was.join(' ')); m.set('scene', now); }), KEEP_TAGS);
}
/** How many pictures each scene heading has. */
export function picturesByLine(doc: Y.Doc): Map<number, number> { const out = new Map<number, number>(); taggedLines(doc).forEach(l => out.set(l, (out.get(l) ?? 0) + 1)); return out; }

/** Width and height, if these bytes are a WebP picture of a sensible size. Everything on a board is one: we make them ourselves. */
export function pictureSize(b: Uint8Array): { w: number; h: number } | null {
  const s = (i: number) => String.fromCharCode(...b.subarray(i, i + 4)), n3 = (i: number) => b[i] | b[i + 1] << 8 | b[i + 2] << 16;
  if (b.length < 30 || b.length > MAX_PICTURE || s(0) !== 'RIFF' || s(8) !== 'WEBP') return null;
  let w = 0, h = 0;
  if (s(12) === 'VP8X') { w = n3(24) + 1; h = n3(27) + 1; }
  else if (s(12) === 'VP8L' && b[20] === 0x2f) { w = (b[21] | (b[22] & 63) << 8) + 1; h = (b[22] >> 6 | b[23] << 2 | (b[24] & 15) << 10) + 1; }
  else if (s(12) === 'VP8 ' && n3(23) === 0x2a019d) { w = (b[26] | b[27] << 8) & 0x3fff; h = (b[28] | b[29] << 8) & 0x3fff; }
  return w && h && w <= MAX_SIDE && h <= MAX_SIDE ? { w, h } : null;
}
export async function pictureName(b: Uint8Array): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', b as BufferSource))].map(x => x.toString(16).padStart(2, '0')).join('');
}
