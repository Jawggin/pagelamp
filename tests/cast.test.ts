import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import * as Y from 'yjs';
import { Library } from '../src/main/library';
import { pictureName, picturesIn } from '../src/shared/board';
import { CAST, CAST_EDIT, castIn, copyCast, forget, named, planned, profile, renameCast, scenesNaming, setField, tidyName } from '../src/shared/cast';
import { type El, block } from '../src/shared/script';
import * as ydoc from '../src/shared/ydoc';
const L = (...l: [El, string][]) => l.map(([el, text]) => ({ el, text }));

it('gathers what everyone says and where', () => {
  const l = L(['action', 'Art hangs on the wall.'], ['scene', 'INT. A'], ['action', 'BEN waits. Some art.'], ['character', 'ana (V.O.)'], ['paren', '(quietly)'], ['dialogue', 'Hello there.'], ['character', "ANA (CONT'D)"], ['dialogue', 'Again'], ['dialogue', 'and again.'], ['scene', 'INT. B'], ['action', 'Ana listens.'], ['character', 'BEN'], ['dialogue', 'Hi.'], ['action', 'x'], ['dialogue', 'orphan'], ['scene', 'INT. C'], ['action', 'Banana. Benny. An anagram.'], ['character', 'ART'], ['character', 'CARA'], ['dialogue', ' ']), c = castIn(l), by = (n: string) => c.find(p => p.name === n)!;
  expect(c.map(p => p.name)).toEqual(['ANA', 'BEN', 'ART', 'CARA']); expect(by('ANA').speeches.map(s => [s.line, s.scene, s.text, s.ext])).toEqual([[5, 0, 'Hello there.', 'V.O.'], [7, 0, 'Again and again.', '']]); expect(by('ANA').words).toBe(5); expect(by('ANA').scenes).toEqual([{ scene: 0, speeches: 2 }, { scene: 1, speeches: 0 }]); expect(by('BEN').scenes).toEqual([{ scene: 0, speeches: 0 }, { scene: 1, speeches: 1 }]); expect(by('ART').scenes).toEqual([{ scene: -1, speeches: 0 }]); expect(castIn([])).toEqual([]);
});
it('knows a name from a word', () => { expect([['Ana waits.', 'ANA'], ['ANA’S coat', 'ANA'], ['Banana', 'ANA'], ['the art of it', 'ART'], ['Dr Shah sits', 'DR SHAH'], ['Mary-Jane nods', 'MARY-JANE'], ['Élodie', 'ÉLODIE']].map(([t, n]) => named(t, n))).toEqual([true, true, false, false, true, true, true]); expect(scenesNaming(L(['scene', 'A'], ['action', 'Zoe runs.'], ['scene', 'B'], ['action', 'Nobody.']), 'zoe')).toEqual([0]); });
it('keeps a page for each person, filled in by two people at once, and undone', () => {
  const a = new Y.Doc(), b = new Y.Doc(), swap = () => { Y.applyUpdate(a, Y.encodeStateAsUpdate(b)); Y.applyUpdate(b, Y.encodeStateAsUpdate(a)); }, undo = new Y.UndoManager(a.getMap(CAST), { trackedOrigins: new Set([CAST_EDIT]), captureTimeout: 0 });
  setField(a, ' ana  (V.O.)', 'who', 'A lodger.'); setField(b, 'Ana', 'want', 'To leave.'); swap(); expect(profile(a, 'ANA')).toEqual({ who: 'A lodger.', want: 'To leave.', pic: '' }); expect(profile(b, 'ana')).toEqual(profile(a, 'ANA')); undo.undo(); expect(profile(a, 'ANA').who).toBe(''); undo.redo(); setField(a, 'ANA', 'pic', '../evil'); expect(profile(a, 'ANA').pic).toBe(''); setField(a, '  ', 'who', 'x'); setField(a, 'ANA', 'who', 'y'.repeat(9999)); expect(profile(a, 'ANA').who.length).toBe(2000); a.getMap<any>(CAST).set('ZED\nwho', 5); expect(planned(a)).toEqual(['ANA']); expect(tidyName('  old   man (o.s.) ')).toBe('OLD MAN');
});
it('follows a new name without writing over someone else', () => { const d = new Y.Doc(); setField(d, 'ANA', 'who', 'A lodger.'); setField(d, 'ANA', 'want', 'Out.'); setField(d, 'ANNA', 'who', 'A cook.'); renameCast(d, 'ANA', 'ANNA'); expect(planned(d)).toEqual(['ANNA']); expect(profile(d, 'ANNA')).toEqual({ who: 'A cook.', want: 'Out.', pic: '' }); renameCast(d, 'ANNA', 'anna'); expect(profile(d, 'ANNA').who).toBe('A cook.'); forget(d, 'ANNA'); expect(planned(d)).toEqual([]); });
it('counts a face as one of the script’s pictures, and copies it along', async () => {
  const b = new Uint8Array(60); b.set([...'RIFF'].map(c => c.charCodeAt(0))); b.set([...'WEBPVP8X'].map(c => c.charCodeAt(0)), 8); b.set([9, 0, 0, 9, 0, 0], 24); const n = await pictureName(b), dir = await mkdtemp(path.join(tmpdir(), 'cast-'));
  try { const lib = new Library(dir), { id } = await lib.add({ blocks: [block('action', 'a')], titlePage: { title: 'One' } } as any), d = ydoc.load((await lib.open(id)).state); await lib.keepPicture(id, n, b); setField(d, 'ANA', 'pic', n); setField(d, 'ANA', 'who', 'Her.'); expect(picturesIn(d)).toEqual([n]); await lib.save(id, ydoc.save(d), { title: 'One', pages: 1 });
    const c = await lib.duplicate(id); expect(profile(ydoc.load((await lib.open(c.id)).state), 'ANA')).toEqual({ who: 'Her.', want: '', pic: n }); expect(await lib.picture(c.id, n)).toEqual(b); const e = new Y.Doc(); copyCast(d, e); expect(profile(e, 'ANA').pic).toBe(n); } finally { await rm(dir, { recursive: true, force: true }); }
});
