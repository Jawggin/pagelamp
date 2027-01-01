import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { Library } from '../src/main/library';
import { cleanCuts, cleanIdeas, cutTitle, isGone, isIn, worthKeeping } from '../src/shared/drawer';
import { type Block, block } from '../src/shared/script';
const S = (...l: [Block['el'], string][]) => l.map(([e, t]) => block(e, t));
it('keeps big cuts and ignores everyday corrections', () => {
  expect(worthKeeping(S(['action', 'A short line.']))).toBe(false); expect(worthKeeping(S(['character', 'ANA'], ['dialogue', 'Hi.'], ['action', '']))).toBe(false); expect(worthKeeping(S(['scene', 'INT. A']))).toBe(false); expect(worthKeeping(S(['scene', 'INT. A'], ['action', 'Rain.']))).toBe(true); expect(worthKeeping(S(['action', 'x '.repeat(90)]))).toBe(true); expect(worthKeeping(S(['action', 'a'], ['action', 'b'], ['action', 'c'], ['action', 'd']))).toBe(true); expect(worthKeeping([])).toBe(false);
});
it('can tell when a piece is back in the script', () => {
  const s = S(['scene', 'INT. A'], ['action', 'Dust hangs.'], ['action', ''], ['action', 'Rain falls hard.'], ['action', 'Gulls.']); expect(isIn(s, S(['action', 'Dust hangs.'], ['action', 'Rain falls hard.']))).toBe(true); expect(isIn(s, S(['action', 'hangs.'], ['action', 'Rain']))).toBe(true); expect(isIn(s, S(['action', 'falls']))).toBe(true); expect(isIn(s, S(['action', 'Rain falls hard.'], ['action', 'Dust hangs.']))).toBe(false); expect(isIn(s, S(['action', 'Dust hangs.'], ['action', 'Gulls.']))).toBe(false); expect(isIn([], S(['action', 'x']))).toBe(false);
});
it('knows a piece that was put back and edited from one that left again', () => { const p = S(['scene', 'INT. A'], ['action', 'One.'], ['action', 'Two.'], ['action', 'Three.']); expect(isGone([...p.slice(0, 2), block('action', 'New.'), ...p.slice(2)], p)).toBe(false); expect(isGone(S(['scene', 'INT. A'], ['action', 'One.'], ['action', 'Changed.']), p)).toBe(false); expect(isGone(S(['scene', 'INT. A']), p)).toBe(true); expect(isGone([], p)).toBe(true); });
it('names a cut after its scene', () => { const c = (b: Block[]) => cutTitle({ id: '1', at: 0, blocks: b, about: [] }); expect(c(S(['scene', 'int. a'], ['action', 'x']))).toBe('INT. A'); expect(c(S(['action', 'x'], ['scene', 'INT. B'], ['scene', 'INT. C']))).toBe('INT. B and 1 more'); expect(c(S(['action', 'x']))).toBe(''); });
it('reads only what makes sense, and survives a damaged file', async () => {
  expect(cleanIdeas([{ id: 'a', text: ' hi ', at: 5 }, { id: 'b', text: ' ' }, null, 5, { text: 'x' }, { id: 'c', text: 'y'.repeat(9999), at: 'no' }]).map(i => [i.id, i.text.length, i.at])).toEqual([['a', 2, 5], ['c', 2000, 0]]); expect(cleanIdeas('no')).toEqual([]);
  expect(cleanCuts([{ id: 'a', at: 1, blocks: [{ el: 'action', runs: [{ t: 'x', b: 1 }, { t: 5 }], color: 'red' }, { el: 'evil' }], about: ['k', 5] }, { id: 'b', blocks: [] }])).toEqual([{ id: 'a', at: 1, about: ['k', ''], blocks: [{ el: 'action', runs: [{ t: 'x', b: true }], color: 'red' }] }]);
  const dir = await mkdtemp(path.join(tmpdir(), 'dr-')); try { const lib = new Library(dir), { id } = await lib.add({ blocks: S(['action', 'a']), titlePage: { title: 'x' } } as any); expect(await lib.cuts(id)).toEqual([]); const c = [{ id: 'q', at: 1, blocks: S(['action', 'gone']), about: [] }]; await lib.setCuts(id, c); expect(await lib.cuts(id)).toEqual(c); await writeFile(path.join(dir, id, 'cuts.json'), '{oops'); expect(await lib.cuts(id)).toEqual([]); await expect(lib.setCuts('../x', c)).rejects.toThrow(); } finally { await rm(dir, { recursive: true, force: true }); }
});
