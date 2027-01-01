import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { blocksToFountain, parseFountain, toFountain } from '../src/shared/fountain';
import { layout } from '../src/shared/layout';
import { readingPage } from '../src/shared/reading';
import { textOf } from '../src/shared/script';
import { LICENSES, SHELF, shelfCopy, shelved } from '../src/shared/shelf';
const read = (id: string) => readFileSync(`assets/shelf/${id}.fountain`, 'utf8');
it('has exactly the scripts it lists, each with a license and a source', () => {
  expect(readdirSync('assets/shelf').sort()).toEqual(SHELF.map(s => `${s.id}.fountain`).sort()); for (const s of SHELF) { expect(existsSync(`assets/shelf/${s.id}.fountain`)).toBe(true); expect(s.source).toMatch(/^https:/); expect(s.credit).toContain(s.id === 'sintel' ? 'Blender Foundation' : s.by); expect(readingPage(s.source)).toBe(s.source); if (LICENSES[s.license].url) expect(readingPage(LICENSES[s.license].url)).toBe(LICENSES[s.license].url); else expect(s.year).toBeLessThan(1930); }
  expect(readingPage('https://evil.test/')).toBeNull(); expect(shelved('../main')).toBeUndefined();
});
it.each(SHELF.map(s => [s.id, s] as const))('%s is a proper script', (_, s) => {
  const t = read(s.id), { blocks, skipped } = parseFountain(t); expect(skipped).toBe(0); expect(blocks[0].el).toBe('scene'); expect(layout(blocks).count).toBe(s.pages); const again = parseFountain(blocksToFountain(blocks)).blocks; expect(again.map(b => [b.el, textOf(b)])).toEqual(blocks.map(b => [b.el, textOf(b)]));
  expect(t).not.toMatch(/gutenberg|@\w+\.|\(MORE\)|\b\d{3}-\d{4}|[_\[\]]/i); // no one else's trademark, no email or phone number, no leftovers
  blocks.forEach((b, i) => { if (b.el === 'character') expect([s.id, i, blocks[i + 1]?.el]).toEqual([s.id, i, expect.stringMatching(/dialogue|paren/)]); });
});
it('keeps the credit on a copy, wherever it goes', () => { for (const s of SHELF) { const c = shelfCopy(s, parseFountain(read(s.id)).blocks), out = toFountain(c); expect(c.titlePage.include).toBe(true); expect(out.slice(0, 700)).toContain(s.by); expect(out.slice(0, 700)).toContain(LICENSES[s.license].name); expect(out.slice(0, 700)).toContain('Changed from the original'); } });
