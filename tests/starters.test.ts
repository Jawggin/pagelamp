import { expect, it } from 'vitest';
import * as Y from 'yjs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Library } from '../src/main/library';
import { aboutScenes, promptsFor, setAbout, setPrompts } from '../src/shared/cards';
import { followMoves, moveLines } from '../src/shared/moves';
import { STARTERS, startFrom } from '../src/shared/starters';
import { layout } from '../src/shared/layout';
import * as ydoc from '../src/shared/ydoc';

it('are short, friendly and all different', () => {
  expect(new Set(STARTERS.map(s => s.id)).size).toBe(STARTERS.length); expect(new Set(STARTERS.flatMap(s => s.cards.map(c => c.ask)).filter(Boolean)).size).toBe(STARTERS.flatMap(s => s.cards).filter(c => c.ask).length);
  for (const s of STARTERS) { expect(s.cards.length).toBeGreaterThanOrEqual(5); expect(s.cards.length).toBeLessThanOrEqual(12); for (const c of s.cards) { expect(c.part.length).toBeLessThanOrEqual(24); expect(c.ask.split(' ').length).toBeLessThan(26); expect(c.ask).not.toMatch(/\b(must|always|never|should)\b/i); if (s.id !== 'blank') expect(c.ask + c.part).toBeTruthy(); } }
});
it('make a script with a question on each card, which stays when answered, moved or copied', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'start-')); try {
    const lib = new Library(dir), s = STARTERS[0], { id } = await lib.add(startFrom(s)), d = ydoc.load((await lib.open(id)).state), parts = (x: Y.Doc) => [...promptsFor(x)].sort((a, b) => a[0] - b[0]).map(p => p[1].part);
    expect(parts(d)).toEqual(s.cards.map(c => c.part)); expect(layout(ydoc.readBlocks(d)).count).toBe(1); expect([...aboutScenes(d).values()].filter(Boolean)).toEqual([]);
    setAbout(d, 1, 'The bus is full.'); expect(parts(d)).toEqual(s.cards.map(c => c.part)); moveLines(d, 1, 1, 0); expect(parts(d).slice(0, 2)).toEqual([s.cards[1].part, s.cards[0].part]); expect(aboutScenes(d).get(0)).toBe('The bus is full.');
    await lib.save(id, ydoc.save(d), { title: 'x', pages: 1 }); const e = ydoc.load((await lib.open((await lib.duplicate(id)).id)).state); expect(parts(e)).toEqual(parts(d)); expect(aboutScenes(e).get(0)).toBe('The bus is full.');
    const odd = ydoc.newDoc({ blocks: startFrom(s).blocks, titlePage: { title: 'x' } } as any); setPrompts(odd, [null, { part: 5, ask: 'y'.repeat(999) }] as any); expect([...promptsFor(odd)]).toEqual([[1, { part: '5', ask: 'y'.repeat(300) }]]); void followMoves;
  } finally { await rm(dir, { recursive: true, force: true }); }
});
