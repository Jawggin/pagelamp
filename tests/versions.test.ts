import { mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { Library } from '../src/main/library';
import { addItems, pictureName, tagScene, taggedLines } from '../src/shared/board';
import { aboutScenes, setAbout } from '../src/shared/cards';
import { byScene, compare, compareWords } from '../src/shared/compare';
import { addNote, listNotes } from '../src/shared/people';
import { type Block, block } from '../src/shared/script';
import { RESTORE, goBack } from '../src/shared/versions';
import * as ydoc from '../src/shared/ydoc';
import { rng } from './util';

const S = (...l: [Block['el'], string][]) => l.map(([e, t]) => block(e, t)), A = S(['scene', 'INT. A - DAY'], ['action', 'Dust hangs in the light.'], ['character', 'ANA'], ['dialogue', 'Did you hear that?'], ['scene', 'EXT. B - DAY'], ['action', 'Gulls.'], ['scene', 'INT. C - NIGHT'], ['action', 'Rain.'], ['action', 'More rain.']);
const make = (b: Block[]) => ydoc.newDoc({ blocks: b, titlePage: { title: 'T' } } as any), copy = (d: Y.Doc) => ydoc.load(ydoc.save(d)), plain = (b: Block[]) => b.map(x => [x.el, x.runs, x.color ?? null]);

describe('comparing', () => {
  it('pairs up reworded lines and leaves the rest alone', () => {
    const B = S(['scene', 'INT. A - DAY'], ['action', 'Dust hangs in the cold light.'], ['character', 'ANA'], ['dialogue', 'Did you hear that?'], ['scene', 'EXT. B - DAY'], ['action', 'Gulls.'], ['action', 'A horn.']);
    expect(compare(A, B).map(o => o.kind)).toEqual(['same', 'change', 'same', 'same', 'same', 'same', 'cut', 'cut', 'cut', 'add']); expect(byScene(A, B).map(c => [c.title, c.kind])).toEqual([['INT. A - DAY', 'changed'], ['EXT. B - DAY', 'changed'], ['INT. C - NIGHT', 'cut']]); expect(byScene(A, A)).toEqual([]);
    expect(compareWords('Dust hangs in the light.', 'Dust hangs in the cold light.')).toEqual([{ text: 'Dust hangs in the ', kind: 'same' }, { text: 'cold ', kind: 'add' }, { text: 'light.', kind: 'same' }]);
  });
  it('says a moved scene moved, once', () => { const B = [...A.slice(6), ...A.slice(0, 6)]; expect(byScene(A, B).map(c => c.kind)).toEqual(['moved']); expect(byScene([], A).map(c => c.kind)).toEqual(['new', 'new', 'new']); });
  it('does not fuss over empty lines', () => { expect(byScene(A, [...A, block('action')])).toEqual([]); expect(byScene([...A.slice(0, 4), block('action', ' '), ...A.slice(4)], A)).toEqual([]); });
  it('notices bold and line type', () => { const B = [...A]; B[1] = { el: 'action', runs: [{ t: 'Dust hangs in the light.', b: true }] }; expect(compare(A, B)[1].kind).toBe('change'); B[1] = block('dialogue', 'Dust hangs in the light.'); expect(compare(A, B).filter(o => o.kind !== 'same').length).toBe(2); });
  it('puts both drafts back together from any two', () => {
    const r = rng(5), w = ['rain', 'door', 'light', 'Ana', 'waits', 'again', 'slowly'], any = () => Array.from({ length: 2 + Math.floor(r() * 5) }, () => w[Math.floor(r() * w.length)]).join(' ');
    for (let n = 0; n < 300; n++) { const a = Array.from({ length: Math.floor(r() * 14) }, () => block(r() < .3 ? 'scene' : 'action', any())), b = a.filter(() => r() > .2).flatMap(x => (r() < .2 ? [block('action', any()), x] : r() < .15 ? [block(x.el, x.runs[0].t + ' ' + any())] : [x])), ops = compare(a, b);
      expect(ops.flatMap(o => ('a' in o ? [o.a] : []))).toEqual(a.map((_, i) => i)); expect(ops.flatMap(o => ('b' in o ? [o.b] : []))).toEqual(b.map((_, i) => i)); byScene(a, b, ops); const x = any(), y = any(), c = compareWords(x, y); expect(c.filter(p => p.kind !== 'add').map(p => p.text).join('')).toBe(x); expect(c.filter(p => p.kind !== 'cut').map(p => p.text).join('')).toBe(y); }
  });
  it('is quick on a whole film', () => { const a = Array.from({ length: 3000 }, (_, i) => block('action', `Line ${i} of this.`)), b = a.filter((_, i) => i % 7).map((x, i) => (i % 11 ? x : block('action', `New ${i}`))), t = performance.now(); compare(a, b); expect(performance.now() - t).toBeLessThan(1500); });
});
describe('going back', () => {
  it('gives exactly the old script, whatever has happened since, and undoes in one step', () => {
    const r = rng(9), els = ['scene', 'action', 'character', 'dialogue'] as const;
    for (let n = 0; n < 200; n++) {
      const old = Array.from({ length: 1 + Math.floor(r() * 12) }, (_, i): Block => ({ el: els[Math.floor(r() * 4)], runs: r() < .1 ? [] : [{ t: `word${Math.floor(r() * 9)} ` }, { t: `more${i}`, b: r() < .3 || undefined, i: r() < .2 || undefined } as any], ...(r() < .2 && { color: 'red' }) })).map(b => (b.el === 'scene' ? b : { el: b.el, runs: b.runs })), d = make(old), then = copy(d), f = d.getXmlFragment(ydoc.FRAGMENT);
      for (let k = Math.floor(r() * 8); k--;) { const i = Math.floor(r() * f.length); if (r() < .4 && f.length > 1) f.delete(i, 1); else if (r() < .6) f.insert(i, [ydoc.toElement(block('action', `new ${k}`))]); else (f.get(i) as Y.XmlElement).setAttribute('el', 'action'); }
      const now = plain(ydoc.readBlocks(d)), undo = new Y.UndoManager([f, d.getMap('moves')], { trackedOrigins: new Set([RESTORE]), captureTimeout: 0 }); expect(goBack(d, then)).toBe(true); expect(plain(ydoc.readBlocks(d))).toEqual(plain(ydoc.readBlocks(then))); expect(plain(ydoc.readBlocks(copy(d)))).toEqual(plain(ydoc.readBlocks(then))); if (undo.undoStack.length) undo.undo(); expect(plain(ydoc.readBlocks(d))).toEqual(now);
    }
  });
  it('keeps notes, tagged pictures and cards with their lines, even where scenes were reordered', async () => {
    const d = make(A), then = copy(d), f = d.getXmlFragment(ydoc.FRAGMENT), [p] = addItems(d, [{ kind: 'picture', pic: await pictureName(new Uint8Array([1])), x: 0, y: 0, w: 100, h: 100 }]); tagScene(d, p, 6); setAbout(d, 6, 'It pours.'); addNote(d, 1, 'Nice', 'a', '');
    const { moveLines } = await import('../src/shared/moves'); moveLines(d, 6, 3, 0); f.delete(7, 2); expect(goBack(d, then)).toBe(true); expect(plain(ydoc.readBlocks(d))).toEqual(plain(A)); expect(taggedLines(d).get(p)).toBe(6); expect(aboutScenes(d).get(6)).toBe('It pours.'); expect(listNotes(d)[0].line).toBe(1);
  });
  it('brings back what an old card said, without touching one that says something now', () => { const d = make(A); setAbout(d, 0, 'Old A'); setAbout(d, 4, 'Old B'); const then = copy(d); d.getXmlFragment(ydoc.FRAGMENT).delete(4, 2); setAbout(d, 0, 'New A'); goBack(d, then); expect([...aboutScenes(d)].sort((x, y) => x[0] - y[0])).toEqual([[0, 'New A'], [4, 'Old B']]); });
  it('refuses an empty one', () => { const d = make(A); expect(goBack(d, new Y.Doc())).toBe(false); expect(ydoc.readBlocks(d).length).toBe(A.length); });
});
describe('on disk', () => {
  const use = async (f: (lib: Library, id: string, dir: string) => Promise<void>) => { const dir = await mkdtemp(path.join(tmpdir(), 'ver-')); let t = Date.now(); try { const lib = new Library(dir, () => new Date(t += 1000)), { id } = await lib.add({ blocks: A, titlePage: { title: 'One' } } as any); await f(lib, id, dir); } finally { await rm(dir, { recursive: true, force: true }); } };
  it('saves, lists, renames and opens as a copy', () => use(async (lib, id) => {
    expect(await lib.versions(id)).toEqual([]); const st = (await lib.open(id)).state, a = await lib.saveVersion(id, st, { name: '  First ', pages: 1 }), b = await lib.saveVersion(id, st, { name: 'x'.repeat(200), pages: NaN }); expect((await lib.versions(id)).map(v => v.name)).toEqual(['x'.repeat(80), 'First']); await lib.renameVersion(id, b.id, 'Second'); await lib.renameVersion(id, b.id, '  '); expect((await lib.versions(id))[0].name).toBe('Second');
    expect(ydoc.readBlocks(ydoc.load(await lib.olderCopy(id, a.id))).length).toBe(A.length); const c = await lib.openOlder(id, a.id); expect(c.title).toBe('One (First)'); expect(c.id).not.toBe(id); for (const bad of ['../info', '../../x', '', 'list']) { await expect(lib.olderCopy(id, bad)).rejects.toThrow(); } await expect(lib.saveVersion(id, new Uint8Array([1, 2]), { name: 'x', pages: 1 })).rejects.toThrow();
  }));
  it('still finds versions when their list is lost or damaged', () => use(async (lib, id, dir) => { const v = await lib.saveVersion(id, (await lib.open(id)).state, { name: 'Keep', pages: 1 }), f = path.join(dir, id, 'versions', 'list.json'); await writeFile(f, '{oops'); expect((await lib.versions(id)).map(x => [x.id, x.name])).toEqual([[v.id, 'Saved version']]); await rm(f); expect((await lib.versions(id)).length).toBe(1); await rm(lib.versionFile(id, v.id)); await lib.forgetVersion(id, v.id); expect(await lib.versions(id)).toEqual([]); expect(await readdir(path.join(dir, id, 'versions'))).toEqual(['list.json']); }));
  it('keeps a picture that only a version still has', () => use(async (_l, _i, dir) => {
    let t = new Date(); const lib = new Library(dir, () => t), { id } = await lib.add({ blocks: A, titlePage: { title: 'P' } } as any), b = new Uint8Array(60); b.set([...'RIFF'].map(c => c.charCodeAt(0))); b.set([...'WEBPVP8X'].map(c => c.charCodeAt(0)), 8); b.set([9, 0, 0, 9, 0, 0], 24); const n = await pictureName(b); await lib.keepPicture(id, n, b); const old = new Date(t.getTime() - 9 * 864e5); await utimes(path.join(dir, id, 'pictures', n + '.webp'), old, old);
    const d = ydoc.load((await lib.open(id)).state), bare = ydoc.save(d); addItems(d, [{ kind: 'picture', pic: n, x: 0, y: 0, w: 100, h: 100 }]); const v = await lib.saveVersion(id, ydoc.save(d), { name: 'With picture', pages: 1 }); for (let i = 0; i < 14; i++) { t = new Date(t.getTime() + 864e5); await lib.save(id, bare, { title: 'P', pages: 1 }); } expect(await lib.pictures(id)).toEqual([n]); await rm(lib.versionFile(id, v.id)); t = new Date(t.getTime() + 864e5); await lib.save(id, bare, { title: 'P', pages: 1 }); expect(await lib.pictures(id)).toEqual([]);
  }));
});
