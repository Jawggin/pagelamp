import { afterEach, beforeEach, expect, it } from 'vitest';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Library, today } from '../src/main/library';
import { block } from '../src/shared/script';
import * as ydoc from '../src/shared/ydoc';

let dir: string, clock: Date, lib: Library;
beforeEach(async () => { dir = await mkdtemp(path.join(tmpdir(), 'lib-')); clock = new Date(2026, 0, 1, 12); lib = new Library(dir, () => clock); });
afterEach(() => rm(dir, { recursive: true, force: true }));
const s = (t: string) => ({ blocks: [block('action', t)], titlePage: { title: 'One' } });
const state = (t: string) => ydoc.save(ydoc.newDoc(s(t)));
const read = async (id: string) => ydoc.readBlocks(ydoc.load((await lib.open(id)).state))[0].runs[0].t;

it('creates, saves, reopens', async () => {
  const { id } = await lib.add(s('a'));
  await lib.save(id, state('b'), { title: 'Two', pages: 3 });
  expect(await read(id)).toBe('b');
  expect((await new Library(dir).list())[0]).toMatchObject({ title: 'Two', pages: 3 });
});
it('renames the document itself, and duplicates', async () => {
  const { id } = await lib.add(s('a'));
  await lib.rename(id, ' New name ');
  expect(ydoc.readTitlePage(ydoc.load((await lib.open(id)).state)).title).toBe('New name');
  await lib.duplicate(id);
  expect((await lib.list()).map(x => x.title).sort()).toEqual(['New name', 'New name copy']);
});
it('trashes and restores', async () => {
  const { id } = await lib.add(s('a'));
  await lib.setTrashed(id, true); expect((await lib.list())[0].trashedAt).toBeTruthy();
  await lib.setTrashed(id, false); expect((await lib.list())[0].trashedAt).toBeUndefined();
});
it('keeps one backup a day, the last 10', async () => {
  const { id } = await lib.add(s('day0'));
  for (let d = 1; d <= 14; d++) { clock = new Date(2026, 0, d, 12); await lib.save(id, state(`day${d}`), { title: 'x', pages: 1 }); await lib.save(id, state(`day${d}`), { title: 'x', pages: 1 }); }
  const b = await lib.backups(id);
  expect(b.length).toBe(10); expect(b[0]).toBe(today(clock));
  const copy = await lib.openBackup(id, b[0]);
  expect(await read(copy.id)).toBe('day13');
  expect(await read(id)).toBe('day14');
});
it('recovers from a damaged file using the newest backup, keeping the damaged one', async () => {
  const { id } = await lib.add(s('good')); await lib.save(id, state('newer'), { title: 'x', pages: 1 });
  await writeFile(path.join(dir, id, 'script.bin'), 'garbage');
  expect((await lib.open(id)).recovered).toBe(true); expect(await read(id)).toBe('good');
  expect((await readdir(path.join(dir, id))).some(n => n.startsWith('damaged'))).toBe(true);
});
it('refuses to overwrite a good script with garbage, or leave its folder', async () => {
  const { id } = await lib.add(s('a'));
  await expect(lib.save(id, new Uint8Array([9, 9, 9]), { title: 'x', pages: 1 })).rejects.toThrow();
  expect(await read(id)).toBe('a');
  await expect(lib.open('../../etc')).rejects.toThrow();
  await expect(lib.openBackup(id, '../script')).rejects.toThrow();
});
it('saves in order when they pile up', async () => {
  const { id } = await lib.add(s('a'));
  await Promise.all(Array.from({ length: 20 }, (_, i) => lib.save(id, state(`v${i}`), { title: 'x', pages: 1 })));
  expect(await read(id)).toBe('v19');
});
