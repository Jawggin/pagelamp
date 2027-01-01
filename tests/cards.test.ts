import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import * as Y from 'yjs';
import { Library } from '../src/main/library';
import { CARDS, CARD_EDIT, aboutScenes, copyCards, keepCards, sayLength, sceneLengths, setAbout } from '../src/shared/cards';
import { layout } from '../src/shared/layout';
import { MOVE, followMoves, moveLines } from '../src/shared/moves';
import { block } from '../src/shared/script';
import * as ydoc from '../src/shared/ydoc';

const script = { blocks: [block('scene', 'INT. A'), block('action', 'a'), block('scene', 'INT. B'), block('action', 'b'), block('scene', 'INT. B')], titlePage: { title: 'One' } } as any;
const make = () => ydoc.newDoc(script), copy = (d: Y.Doc) => ydoc.load(ydoc.save(d)), said = (d: Y.Doc) => [...aboutScenes(d)].sort((a, b) => a[0] - b[0]);

it('remembers what each scene is about, through moves, undo and closing the app', () => {
  const d = make(), undo = new Y.UndoManager([d.getXmlFragment(ydoc.FRAGMENT), d.getMap(CARDS)], { trackedOrigins: new Set([MOVE, CARD_EDIT]), captureTimeout: 0 });
  setAbout(d, 0, 'They meet.'); setAbout(d, 2, 'They part.'); setAbout(d, 99, 'nowhere'); expect(said(d)).toEqual([[0, 'They meet.'], [2, 'They part.']]);
  moveLines(d, 2, 2, 0); expect(said(d)).toEqual([[0, 'They part.'], [2, 'They meet.']]); setAbout(d, 0, 'They part, badly.'); expect(d.getMap(CARDS).size).toBe(2); // still one card
  const both = (want: unknown) => { expect(said(d)).toEqual(want); keepCards(d); expect(said(copy(d))).toEqual(want); };
  undo.undo(); both([[0, 'They part.'], [2, 'They meet.']]); undo.undo(); both([[0, 'They meet.'], [2, 'They part.']]); undo.redo(); both([[0, 'They part.'], [2, 'They meet.']]);
  d.getXmlFragment(ydoc.FRAGMENT).delete(0, 2); expect(said(d)).toEqual([[0, 'They meet.']]); // gone with its scene, not handed to the other INT. B
});
it('keeps one card when two people start on the same scene', () => {
  const a = make(), b = copy(a), swap = () => { Y.applyUpdate(a, Y.encodeStateAsUpdate(b)); Y.applyUpdate(b, Y.encodeStateAsUpdate(a)); }, stop = [followMoves(a), followMoves(b)];
  setAbout(a, 0, 'Mine'); setAbout(b, 0, 'Yours'); swap(); expect(said(a)).toEqual(said(b)); expect(a.getMap(CARDS).size).toBe(1); setAbout(a, 2, 'Later'); moveLines(b, 2, 2, 0); swap(); expect(said(a)).toEqual(said(b)); expect(said(a)[0]).toEqual([0, 'Later']); stop.forEach(f => f());
});
it('ignores rubbish, and comes along with a copy', async () => {
  const d = make(); d.getMap<any>(CARDS).set('x', 5); d.getMap<any>(CARDS).set('y', { about: 3, names: [] }); d.getMap<any>(CARDS).set('z', { about: 'lost', names: ['9:9', 7] }); expect(said(d)).toEqual([]); setAbout(d, 2, 'x'.repeat(9999)); expect(said(d)[0][1].length).toBe(600);
  const e = ydoc.newDoc(script); copyCards(d, e); expect(said(e)).toEqual(said(d)); const dir = await mkdtemp(path.join(tmpdir(), 'cards-'));
  try { const lib = new Library(dir), { id } = await lib.add(script); await lib.save(id, ydoc.save(d), { title: 'One', pages: 1 }); expect(said(ydoc.load((await lib.open((await lib.duplicate(id)).id)).state))).toEqual(said(d)); } finally { await rm(dir, { recursive: true, force: true }); }
});
it('measures scenes in pages', () => {
  const long = [block('scene', 'INT. A - DAY'), ...Array.from({ length: 40 }, () => block('action', 'Hi.')), block('scene', 'INT. B - DAY'), block('action', 'Hi.')], l = layout(long), [a, b] = sceneLengths(l, [0, 41]); expect(a).toBeGreaterThan(1.4); expect(a).toBeLessThan(1.7); expect(b).toBeLessThan(.1); expect(Math.abs(a + b - l.rows / 54)).toBeLessThan(.001);
  expect([.01, .25, .5, 1, 1.24, 2.5, 10].map(sayLength)).toEqual(['¼ page', '¼ page', '½ page', '1 page', '1¼ pages', '2½ pages', '10 pages']);
});
