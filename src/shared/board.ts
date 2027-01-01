// The board: pictures and notes laid out beside a script. Where things are lives in the document, like the script does,
// so it is saved and shared the same way. The pictures themselves are files, named after their own contents.
import * as Y from 'yjs';

export const BOARD = 'board';
/** Marks my own changes to the board, so that undoing never touches a co-writer's. */
export const BOARD_EDIT = { name: 'board-edit' };
export const MAX_PICTURE = 4e6, MAX_SIDE = 2400, MAX_ITEMS = 300, MAX_TEXT = 2000, REACH = 20000;
export interface Item { id: string; kind: 'picture' | 'note'; pic?: string; text?: string; x: number; y: number; w: number; h: number; z: number }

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
    out.push(kind === 'picture' ? { id, kind, pic: pic as string, ...at } : { id, kind: 'note', text: String(m.get('text') ?? '').slice(0, MAX_TEXT), ...at });
  });
  return out.sort((a, b) => a.z - b.z || (a.id < b.id ? -1 : 1));
}
export const picturesIn = (doc: Y.Doc) => [...new Set(readBoard(doc).flatMap(i => i.pic ?? []))];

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
  to.transact(() => { for (const { id, ...it } of readBoard(from)) to.getMap(BOARD).set(id, new Y.Map(Object.entries(it))); });
}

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
