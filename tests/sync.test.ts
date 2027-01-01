import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as Y from 'yjs';
import { Awareness } from 'y-protocols/awareness';
import { Block, block, textOf } from '../src/shared/script';
import { FRAGMENT, load, newDoc, readBlocks, save, toElement } from '../src/shared/ydoc';
import { CATCH_UP, Sync } from '../src/shared/sync';
import { newCode, readCode, roomFor } from '../src/shared/code';
import { isMergeFile, readMergeFile, writeMergeFile } from '../src/shared/mergefile';
import { Changes, addNote, addReply, deleteReply, onReply, introduce, listNotes, listPeople, signEdits, editNote } from '../src/shared/people';
import { Library } from '../src/main/library';
import { rng, words } from './util';

const ME = { id: 'a', name: 'Ana' }, YOU = { id: 'b', name: 'Ben' };
const start = () => newDoc({ blocks: [block('scene', 'INT. A - DAY'), block('action', 'One two three.'), block('character', 'JAKE'), block('dialogue', 'Hello.')], titlePage: { title: 'T' } });
const copy = (d: Y.Doc) => load(save(d));
const texts = (d: Y.Doc) => readBlocks(d).map(textOf);
const el = (d: Y.Doc, i: number) => d.getXmlFragment(FRAGMENT).get(i) as Y.XmlElement;
const str = (d: Y.Doc, i: number) => el(d, i).get(0) as Y.XmlText;

/** Two copies and a line between them that can be slow, or cut. */
class Pair {
  queue: (() => void)[] = []; up = false; awA: Awareness; awB: Awareness; sA: Sync; sB: Sync;
  constructor(public a: Y.Doc, public b: Y.Doc) {
    this.awA = new Awareness(a); this.awB = new Awareness(b);
    this.sA = new Sync(a, this.awA, d => this.up && this.queue.push(() => this.sB.receive(d, 'A')));
    this.sB = new Sync(b, this.awB, d => this.up && this.queue.push(() => this.sA.receive(d, 'B')));
  }
  connect() { this.up = true; this.sA.join('B'); this.sB.join('A'); }
  cut() { this.up = false; this.queue = []; this.sA.leave('B'); this.sB.leave('A'); }
  run(n = Infinity) { while (n-- > 0 && this.queue.length) this.queue.shift()!(); }
  close() { this.sA.close(); this.sB.close(); this.awA.destroy(); this.awB.destroy(); }
}
let pairs: Pair[] = []; const pair = (a: Y.Doc, b: Y.Doc) => { const p = new Pair(a, b); pairs.push(p); return p; };
afterEach(() => { pairs.forEach(p => p.close()); pairs = []; });
const edit = (d: Y.Doc, r: () => number) => {
  const f = d.getXmlFragment(FRAGMENT), i = Math.floor(r() * f.length), x = r();
  if (x < .15 || !f.length) f.insert(i, [toElement(block('action', words(r, 4)))]);
  else if (x < .22 && f.length > 3) f.delete(i, 1);
  else if (x < .32) el(d, i).setAttribute('el', ['action', 'dialogue', 'scene'][Math.floor(r() * 3)]);
  else { let t = el(d, i).get(0) as Y.XmlText; if (!t) { t = new Y.XmlText(); el(d, i).insert(0, [t]); } const at = Math.floor(r() * (t.length + 1)); if (x < .8) t.insert(at, words(r, 1)); else if (t.length > at) t.delete(at, Math.min(3, t.length - at)); }
};

describe('share codes', () => {
  it('are unique, forgiving, and catch typos', () => {
    const codes = Array.from({ length: 200 }, newCode); expect(new Set(codes).size).toBe(200);
    for (const c of codes) { expect(readCode(c)).toBe(c); expect(readCode(' ' + c.toLowerCase().replaceAll('-', ' ').replaceAll('0', 'o').replaceAll('1', 'l'))).toBe(c); }
    let caught = 0; for (const c of codes) { const i = 7, w = c[i] === 'A' ? 'B' : 'A'; if (!readCode(c.slice(0, i) + w + c.slice(i + 1))) caught++; } expect(caught).toBe(200);
    for (const bad of ['', 'hello', codes[0].slice(1)]) expect(readCode(bad)).toBeNull();
  });
  it('relays never see the code', async () => { const c = newCode(), r = await roomFor(c); expect(r).toMatch(/^[0-9a-f]{40}$/); expect(r).toBe(await roomFor(c)); });
});

describe('live sync', () => {
  it('a new partner receives the script', () => {
    const p = pair(start(), new Y.Doc()); p.connect(); expect(p.sB.synced).toBe(false); p.run();
    expect(p.sB.synced).toBe(true); expect(readBlocks(p.b)).toEqual(readBlocks(p.a));
  });
  it('both typing in the same line at once keeps every word', () => {
    const a = start(), p = pair(a, copy(a)); p.connect(); p.run();
    str(p.a, 1).insert(3, ' AAA'); str(p.b, 1).insert(14, ' BBB'); p.run();
    expect(texts(p.a)).toEqual(texts(p.b)); expect(texts(p.a)[1]).toBe('One AAA two three. BBB');
  });
  it('one changes the kind of line while the other types in it', () => {
    const a = start(), p = pair(a, copy(a)); el(p.a, 1).setAttribute('el', 'dialogue'); str(p.b, 1).insert(0, 'X'); p.connect(); p.run();
    for (const d of [p.a, p.b]) expect(readBlocks(d)[1]).toEqual(block('dialogue', 'XOne two three.'));
  });
  it('shows and clears presence', () => {
    const a = start(), p = pair(a, copy(a)); p.awA.setLocalStateField('user', { name: 'Ana' }); p.connect(); p.run();
    expect([...p.awB.getStates().values()].some(s => s.user?.name === 'Ana')).toBe(true); p.cut(); expect([...p.awB.getStates().values()].some(s => s.user)).toBe(false);
  });
  it('survives messages that are not ours', () => { const a = start(), p = pair(a, copy(a)); p.connect(); p.run(); p.sA.receive(new Uint8Array([1, 250, 3, 9]), 'B'); p.sA.receive(new Uint8Array([]), 'B'); expect(texts(p.a)).toEqual(texts(p.b)); });
  it.each(Array.from({ length: 60 }, (_, i) => i))('random edits, delays and dropouts %i', seed => {
    const r = rng(seed), a = start(), p = pair(a, copy(a)); p.connect();
    for (let i = 0; i < 150; i++) { edit(r() < .5 ? p.a : p.b, r); if (r() < .4) p.run(Math.floor(r() * 5)); if (r() < .04) p.up ? p.cut() : p.connect(); }
    if (p.up) p.cut(); p.connect(); p.run();
    expect(readBlocks(p.a)).toEqual(readBlocks(p.b)); expect(Y.decodeStateVector(Y.encodeStateVector(p.a))).toEqual(Y.decodeStateVector(Y.encodeStateVector(p.b)));
  });
});

describe('merge file', () => {
  it('merges, and importing it again changes nothing', () => {
    const a = start(), b = copy(a); str(a, 1).insert(0, 'A '); str(b, 3).insert(0, 'B ');
    b.getXmlFragment(FRAGMENT).insert(4, [toElement(block('action', 'New.'))]);
    const f = readMergeFile(writeMergeFile({ doc: 'x', state: save(b) })); expect(f.doc).toBe('x');
    for (let i = 0; i < 3; i++) Y.applyUpdate(a, f.state);
    expect(texts(a)).toEqual(['INT. A - DAY', 'A One two three.', 'JAKE', 'B Hello.', 'New.']);
    Y.applyUpdate(b, save(a)); expect(texts(b)).toEqual(texts(a));
  });
  it('says so when damaged', () => {
    const f = writeMergeFile({ doc: 'x', state: save(start()) }); expect(isMergeFile(f)).toBe(true); expect(isMergeFile(new Uint8Array([1]))).toBe(false);
    expect(() => readMergeFile(f.slice(0, f.length - 20))).toThrow(/damaged/);
  });
});

describe('notes', () => {
  it('stay on their line as lines move, and survive undo', () => {
    const d = start(), um = new Y.UndoManager(d.getXmlFragment(FRAGMENT)); introduce(d, ME);
    const id = addNote(d, 1, 'Too slow?', 'a', 'b'), f = d.getXmlFragment(FRAGMENT);
    expect(listNotes(d)[0]).toMatchObject({ line: 1, quote: 'One two three.', to: 'b', done: false });
    f.insert(0, [toElement(block('action', 'New'))]); expect(listNotes(d)[0].line).toBe(2);
    um.stopCapturing(); f.delete(2, 1); expect(listNotes(d)[0].line).toBe(-1); um.undo(); expect(listNotes(d)[0].line).toBe(2);
    expect(listNotes(copy(d))[0].line).toBe(2);
    editNote(d, id, { done: true }); expect(listNotes(d)[0].done).toBe(true);
  });
});

describe('people', () => {
  it('two people never keep the same color', () => {
    const a = start(), b = copy(a); introduce(a, ME); introduce(b, YOU); Y.applyUpdate(a, save(b)); Y.applyUpdate(b, save(a));
    introduce(a, ME); introduce(b, YOU); Y.applyUpdate(a, save(b)); Y.applyUpdate(b, save(a));
    expect(listPeople(a)).toEqual(listPeople(b)); expect(new Set(listPeople(a).map(p => p.color)).size).toBe(2);
  });
});

describe('what changed', () => {
  it('marks their words, not mine, and not live typing', () => {
    const a = start(); introduce(a, ME); const b = copy(a); introduce(b, YOU); signEdits(b, YOU); signEdits(a, ME);
    const c = new Changes(a, ME.id), p = pair(a, b);
    str(a, 1).insert(0, 'Mine. '); str(b, 1).insert(4, 'big '); el(b, 2).setAttribute('el', 'action'); str(b, 3).delete(0, 5);
    p.connect(); p.run();
    const { changed, removed } = c.find();
    expect(changed.map(x => [x.line, textOf(readBlocks(a)[x.line]).slice(x.from, x.to), x.by?.name, x.kind])).toEqual([[1, 'big ', 'Ben', 'text'], [2, 'JAKE', 'Ben', 'type']]);
    expect(removed).toEqual([{ line: 3, at: 0, text: 'Hello' }]);
    str(b, 1).insert(0, 'live '); p.run(); expect(c.find().changed.length).toBe(2);
    c.clear(); expect(c.find()).toEqual({ changed: [], removed: [] });
  });
  it('a removed line is remembered next to where it was', () => {
    const a = start(), b = copy(a), c = new Changes(a, 'a'), p = pair(a, b); b.getXmlFragment(FRAGMENT).delete(1, 1); p.connect(); p.run();
    expect(c.find().removed).toEqual([{ line: 1, at: 0, text: 'One two three.' }]);
  });
});

describe('library', () => {
  let dir: string, lib: Library; beforeEach(async () => { dir = await mkdtemp(path.join(tmpdir(), 'lib-')); lib = new Library(dir); }); afterEach(() => rm(dir, { recursive: true, force: true }));
  const s = { blocks: [block('action', 'Hi.')] as Block[], titlePage: { title: 'One' } };
  it("merges a partner's copy into mine, never beside it", async () => {
    const { id } = await lib.add(s), b = load((await lib.open(id)).state); str(b, 0).insert(3, ' There.');
    for (let i = 0; i < 2; i++) expect((await lib.receive(save(b))).id).toBe(id);
    expect((await lib.list()).length).toBe(1);
    const o = await lib.open(id); expect(texts(load(o.state))).toEqual(['Hi. There.']);
    const c = new Changes(load(o.state), 'me', o.seen); expect(c.find().changed.length).toBe(1);
    expect((await lib.open(id)).seen).toBeUndefined();
  });
  it('takes it back out of the trash, keeps the code, and adds unknown scripts', async () => {
    const { id } = await lib.add(s), st = (await lib.open(id)).state; await lib.setTrashed(id, true);
    expect(await lib.receive(st, 'CODE')).toMatchObject({ id, code: 'CODE' }); expect((await lib.list())[0].trashedAt).toBeUndefined();
    await lib.save(id, st, { title: 'x', pages: 1 }); expect((await lib.info(id)).code).toBe('CODE');
    await lib.receive(save(start())); expect((await lib.list()).length).toBe(2);
    await expect(lib.receive(save(new Y.Doc()))).rejects.toThrow();
  });
  it('a duplicate is a separate script', async () => { const { id } = await lib.add(s); await lib.setCode(id, 'C'); const d = await lib.duplicate(id); expect(d.code).toBeUndefined(); expect(d.doc).not.toBe((await lib.info(id)).doc); });
});

it('lets people reply to notes, even at the same moment', () => {
  const a = start(), b = copy(a), id = addNote(a, 0, 'Too slow?', 'a', ''), swap = (o?: unknown) => { const x = Y.encodeStateAsUpdate(a), y = Y.encodeStateAsUpdate(b); Y.applyUpdate(a, y, o); Y.applyUpdate(b, x, o); }; swap();
  const heard: string[] = [], stop = onReply(a, r => heard.push(r.text)); const mine = addReply(a, id, ' I like it ', 'a')!; addReply(b, id, 'Maybe a bit', 'b'); swap();
  const said = (d: Y.Doc) => listNotes(d)[0].replies.map(r => `${r.by}:${r.text}`).sort(); expect(said(a)).toEqual(['a:I like it', 'b:Maybe a bit']); expect(said(b)).toEqual(said(a)); expect(heard).toEqual(['Maybe a bit']);
  expect(addReply(a, id, '   ', 'a')).toBeNull(); expect(addReply(a, 'gone', 'x', 'a')).toBeNull(); deleteReply(a, id, mine); swap(); expect(said(b)).toEqual(['b:Maybe a bit']);
  (b.getMap('notes').get(id) as Y.Map<unknown>).set('reply:bad', 5); swap(CATCH_UP); expect(said(a)).toEqual(['b:Maybe a bit']); addReply(b, id, 'Later', 'b'); swap(CATCH_UP); expect(heard.length).toBe(1); stop();
});
