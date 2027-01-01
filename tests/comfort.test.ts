import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { Library } from '../src/main/library';
import { pagesToday, readGoal, readToday, sayPages, wrote } from '../src/shared/goal';
import { layout } from '../src/shared/layout';
import { LESSONS } from '../src/shared/lessons';
import { FILMS, LOOK_FOR, PLACES, filmPage, readingPage, searchPage } from '../src/shared/reading';
import { block } from '../src/shared/script';

it('counts today only, and never goes into debt', () => {
  let t = wrote({ day: '2026-01-01', rows: 50 }, '2026-01-02', 27); expect(pagesToday(t, '2026-01-02')).toBe(.5); expect(pagesToday(t, '2026-01-03')).toBe(0);
  t = wrote(t, '2026-01-02', -500); expect(t.rows).toBe(0); t = wrote(t, '2026-01-02', 54); expect(pagesToday(t, '2026-01-02')).toBe(1);
  expect([.5, 1, 2, .44].map(sayPages)).toEqual(['half a page', '1 page', '2 pages', '0.4 pages']); expect([1, 7, '1', null].map(readGoal)).toEqual([1, 0, 0, 0]); expect([readToday(null), readToday({ day: 'x', rows: NaN }), readToday({ day: '2026-01-01', rows: 3 })].map(x => x.rows)).toEqual([0, 0, 3]);
});
it('knows how far down the script goes', () => {
  expect(layout([block('scene')]).rows).toBe(0); const a = layout([block('scene', 'INT. A - DAY'), block('action', 'Hi.')]).rows; expect(a).toBe(3);
  const long = layout(Array.from({ length: 60 }, () => block('action', 'Hi.'))); expect(long.rows).toBeGreaterThan(54 * 2); expect(long.count).toBe(3);
});
it('remembers a place, whatever it is given', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'place-')); try { const lib = new Library(dir), { id } = await lib.add({ blocks: [block('action', 'a')], titlePage: { title: 'One' } } as any);
    await lib.setPlace(id, { name: '1:2', line: 4, offset: 7 }); expect((await lib.open(id)).info.place).toEqual({ name: '1:2', line: 4, offset: 7 }); await lib.save(id, (await lib.open(id)).state, { title: 'One', pages: 1 }); expect((await lib.info(id)).place?.line).toBe(4);
    await lib.setPlace(id, { name: 'x'.repeat(999), line: -3, offset: NaN }); expect((await lib.info(id)).place).toEqual({ name: 'x'.repeat(40), line: 0, offset: 0 }); expect((await lib.duplicate(id)).place).toBeUndefined();
  } finally { await rm(dir, { recursive: true, force: true }); }
});
it('opens only the pages it is meant to', () => {
  for (const u of [...FILMS.map(filmPage), ...PLACES.map(p => p.url), searchPage('Oppenheimer')]) expect(readingPage(u)).toBe(u);
  for (const u of ['http://deadline.com/', 'https://deadline.com.evil.test/', 'https://evil.test/deadline.com', 'https://me@deadline.com/', 'https://deadline.com:8080/', 'file:///etc/passwd', 'javascript:alert(1)', 'x', null]) expect(readingPage(u)).toBeNull();
  expect(searchPage(' a&b=c#d ')).toBe('https://deadline.com/results/?q=a%26b%3Dc%23d%20screenplay'); expect(new Set(FILMS.map(f => f.path)).size).toBe(FILMS.length); expect(FILMS.map(f => f.title)).toEqual([...new Set(FILMS.map(f => f.title))]);
  for (const f of FILMS) expect(f.path).toMatch(/^20\d\d\/\d\d\/[a-z0-9-]+-\d+\/$/); for (const l of LOOK_FOR) expect(LESSONS.some(x => x.id === l.lesson)).toBe(true);
});
