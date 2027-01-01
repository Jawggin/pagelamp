import { afterEach, beforeEach, expect, it } from 'vitest';
import { mkdtemp, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as Y from 'yjs';
import { Library } from '../src/main/library';
import { BOARD, BOARD_EDIT, MAX_ITEMS, addItems, changeItem, pictureName, pictureSize, picturesIn, readBoard, removeItem } from '../src/shared/board';
import { readMergeFile, writeMergeFile } from '../src/shared/mergefile';
import { PictureShare, type Shelf } from '../src/shared/pictures';
import { block } from '../src/shared/script';
import * as ydoc from '../src/shared/ydoc';

/** The start of a WebP, which is all anything here looks at. */
const pic = (seed: number, w = 100, h = 80) => { const b = new Uint8Array(60).fill(seed); b.set([...'RIFF'].map(c => c.charCodeAt(0))); b.set([...'WEBPVP8X'].map(c => c.charCodeAt(0)), 8); b.set([(w - 1) & 255, (w - 1) >> 8, 0, (h - 1) & 255, (h - 1) >> 8, 0], 24); return b; };
const at = { x: 10, y: 20, w: 200, h: 100 }, script = { blocks: [block('action', 'a')], titlePage: { title: 'One' } };
let dir: string, clock: Date, lib: Library;
beforeEach(async () => { dir = await mkdtemp(path.join(tmpdir(), 'board-')); clock = new Date(); lib = new Library(dir, () => clock); });
afterEach(() => rm(dir, { recursive: true, force: true }));
async function scriptWith(p: Uint8Array) {
  const { id } = await lib.add(script), doc = ydoc.load((await lib.open(id)).state), n = await pictureName(p);
  await lib.keepPicture(id, n, p); const [item] = addItems(doc, [{ kind: 'picture', pic: n, ...at }]); addItems(doc, [{ kind: 'note', text: 'Cold light', ...at }]);
  const save = () => lib.save(id, ydoc.save(doc), { title: 'One', pages: 1 }); await save(); return { id, doc, n, item, save };
}

it('reads only what makes sense, back to front', async () => {
  const doc = new Y.Doc(), m = doc.getMap(BOARD), n = await pictureName(pic(1));
  const [a, b] = addItems(doc, [{ kind: 'picture', pic: n, ...at }, { kind: 'note', text: 'x'.repeat(9999), ...at }]);
  m.set('junk', 5); m.set('bad', new Y.Map([['kind', 'picture'], ['pic', '../../etc/passwd']])); m.set('odd', new Y.Map<unknown>([['kind', 'note'], ['x', NaN], ['y', -50], ['w', 1e9], ['z', 'top']]));
  const all = readBoard(doc); expect(all.map(i => i.id)).toEqual(['odd', a, b]); expect(all[0]).toMatchObject({ x: 0, y: 0, w: 3000, z: 0, text: '' }); expect(all[2].text!.length).toBe(2000);
  changeItem(doc, a, { z: 99 }); expect(readBoard(doc).at(-1)!.id).toBe(a); changeItem(doc, 'gone', { x: 1 });
  addItems(doc, Array.from({ length: 400 }, () => ({ kind: 'note' as const, ...at }))); expect(readBoard(doc).length).toBeLessThanOrEqual(MAX_ITEMS);
});
it('undoes my changes and not a co-writer’s', () => {
  const a = new Y.Doc(), b = new Y.Doc(), undo = new Y.UndoManager(a.getMap(BOARD), { trackedOrigins: new Set([BOARD_EDIT]), captureTimeout: 0 });
  const swap = () => { Y.applyUpdate(a, Y.encodeStateAsUpdate(b)); Y.applyUpdate(b, Y.encodeStateAsUpdate(a)); };
  const [id] = addItems(a, [{ kind: 'note', text: 'mine', ...at }]); swap(); addItems(b, [{ kind: 'note', text: 'theirs', ...at }]); swap();
  removeItem(a, id); expect(readBoard(a).map(i => i.text)).toEqual(['theirs']); undo.undo(); expect(readBoard(a).map(i => i.text).sort()).toEqual(['mine', 'theirs']);
  undo.undo(); expect(readBoard(a).map(i => i.text)).toEqual(['theirs']); swap(); expect(readBoard(b)).toEqual(readBoard(a));
});
it('knows a picture from anything else', () => {
  expect(pictureSize(pic(1, 640, 480))).toEqual({ w: 640, h: 480 }); expect(pictureSize(pic(1, 9000, 10))).toBeNull();
  for (const b of [new Uint8Array(), new Uint8Array(100), new TextEncoder().encode('<svg onload=alert(1)>'.repeat(9)), pic(1).slice(0, 20)]) expect(pictureSize(b)).toBeNull();
});
it('keeps pictures only under their own fingerprint', async () => {
  const { id } = await lib.add(script), p = pic(1), n = await pictureName(p);
  await lib.keepPicture(id, n, p); await lib.keepPicture(id, n, p); expect(await lib.picture(id, n)).toEqual(p); expect(await lib.pictures(id)).toEqual([n]);
  await expect(lib.keepPicture(id, n, pic(2))).rejects.toThrow(); await expect(lib.keepPicture(id, '../../x', p)).rejects.toThrow(); await expect(lib.picture(id, '../info')).rejects.toThrow();
  const not = new Uint8Array(50); await expect(lib.keepPicture(id, await pictureName(not), not)).rejects.toThrow();
});
it('brings the board along when a script is duplicated or a backup opened', async () => {
  const { id, n, save } = await scriptWith(pic(3)); clock = new Date(clock.getTime() + 864e5); await save();
  for (const copy of [await lib.duplicate(id), await lib.openBackup(id, (await lib.backups(id))[0])]) {
    const d = ydoc.load((await lib.open(copy.id)).state); expect(readBoard(d).map(i => i.kind)).toEqual(['picture', 'note']); expect(await lib.picture(copy.id, n)).toEqual(pic(3));
  }
});
it('throws out a picture only when nothing could bring it back', async () => {
  const { id, n, doc, item, save } = await scriptWith(pic(4)); const old = new Date(clock.getTime() - 5 * 864e5); await utimes(path.join(dir, id, 'pictures', n + '.webp'), old, old);
  const day = async () => { clock = new Date(clock.getTime() + 864e5); await save(); };
  await day(); removeItem(doc, item); await save(); expect(await lib.pictures(id)).toEqual([n]);
  for (let i = 0; i < 9; i++) { await day(); expect(await lib.pictures(id)).toEqual([n]); } // still in a backup
  for (let i = 0; i < 4; i++) await day(); expect(await lib.pictures(id)).toEqual([]);
});
it('sends pictures inside a script file, which older versions can still read', async () => {
  const { id, n, doc } = await scriptWith(pic(5)), state = ydoc.save(doc), stray = pic(6), f = writeMergeFile({ doc: 'x', state, pictures: [pic(5), stray, new Uint8Array(40)] });
  const got = readMergeFile(f); expect(got.state).toEqual(state); expect(got.pictures!.length).toBe(3);
  const other = new Library(path.join(dir, 'other')), i = await other.receive(got.state, undefined, got.pictures); expect(await other.pictures(i.id)).toEqual([n]); // nothing that is not on the board
  expect(await other.picture(i.id, n)).toEqual(await lib.picture(id, n));
  const before = f.slice(f.indexOf(10, 9) + 1); expect(ydoc.readBlocks(ydoc.load(before))).toEqual(ydoc.readBlocks(doc)); // how 0.1.9 reads it
  expect(() => readMergeFile(f.slice(0, -10))).toThrow(/damaged/);
});

const wait = () => new Promise(r => setTimeout(r, 15));
function shelf(want: string[], have: Record<string, Uint8Array> = {}) { const s: Shelf & { have: typeof have } = { have, missing: async () => want.filter(n => !have[n]), find: async n => (want.includes(n) ? have[n] ?? null : null), keep: async (n, b) => { have[n] = b; } }; return s; }
it('passes pictures between co-writers, and asks someone else if one is without', async () => {
  const ps = [1, 2, 3, 4, 5, 6, 7].map(i => pic(i)), names = await Promise.all(ps.map(pictureName)), all = Object.fromEntries(names.map((n, i) => [n, ps[i]]));
  const a = shelf(names), b = shelf(names, { [names[0]]: ps[0] }), c = shelf(names, { ...all }), on: Record<string, PictureShare> = {}, made = (me: string, s: Shelf) => (on[me] = new PictureShare(s, (d, to) => void on[to]?.receive(d, me)));
  made('a', a); made('b', b); made('c', c); on.a.join('b'); on.a.join('c'); on.b.join('a'); on.c.join('a'); await wait(); await wait();
  expect(Object.keys(a.have).sort()).toEqual([...names].sort()); Object.values(on).forEach(x => x.close());
});
it('takes nothing wrong or unasked for, and gives nothing that is not on the board', async () => {
  const good = pic(1), n = await pictureName(good), secret = pic(9), sn = await pictureName(secret), a = shelf([n]), sent: Uint8Array[] = [], x = new PictureShare(a, d => sent.push(d));
  const msg = (k: number, name: string, body = new Uint8Array()) => { const m = new Uint8Array(33 + body.length); m[0] = k; m.set(Buffer.from(name, 'hex'), 1); m.set(body, 33); return m; };
  await x.receive(msg(1, n, good), 'eve'); expect(a.have).toEqual({}); // not asked for
  x.join('eve'); await wait(); expect(sent.length).toBe(1); await x.receive(msg(1, n, pic(2)), 'eve'); expect(a.have).toEqual({}); // wrong contents
  a.have[sn] = secret; await x.receive(msg(0, sn), 'eve'); expect(sent.at(-1)![0]).toBe(2); await x.receive(new Uint8Array(3), 'eve'); x.close();
});
it('asks again when a co-writer goes quiet or leaves', async () => {
  let t = 0; const n = await pictureName(pic(1)), to: string[] = [], x = new PictureShare(shelf([n]), (_d, p) => to.push(p), () => t);
  x.join('a'); await wait(); x.join('b'); await wait(); expect(to).toEqual(['a']); x.leave('a'); await wait(); expect(to).toEqual(['a', 'b']); t = 61000; await x.look(); expect(to).toEqual(['a', 'b', 'b']); x.close();
});
