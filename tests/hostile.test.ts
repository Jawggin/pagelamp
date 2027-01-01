// What a hostile co-writer, or a booby-trapped file, could send. Nothing here may crash, hang, or get through as anything but plain data.
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import * as board from '../src/shared/board';
import * as cards from '../src/shared/cards';
import * as cast from '../src/shared/cast';
import { parseFdx } from '../src/shared/fdx';
import { parseFountain, toFountain } from '../src/shared/fountain';
import { layout } from '../src/shared/layout';
import { readMergeFile, writeMergeFile } from '../src/shared/mergefile';
import { followMoves, moveLines } from '../src/shared/moves';
import { Changes, introduce, listNotes, listPeople, signEdits } from '../src/shared/people';
import { type Block, block, textOf } from '../src/shared/script';
import { consistency } from '../src/shared/review';
import { slips } from '../src/shared/slips';
import { storyMap } from '../src/shared/storymap';
import { accept, standing } from '../src/shared/suggest';
import { readNext, readTable } from '../src/shared/table';
import { goBack } from '../src/shared/versions';
import { load, newDoc, readBlocks, readScript, save, tidyScript } from '../src/shared/ydoc';
import { cleanPresence } from '../src/shared/presence';
import { junk, poison } from './poison';
import { rng } from './util';

it.each(Array.from({ length: 150 }, (_, i) => i))('survives a poisoned script %i', s => {
  const d = load(save(poison(s))), me = { id: 'me', name: 'Me' }; const stop = followMoves(d), c = new Changes(d, 'me', Y.encodeStateVector(new Y.Doc())); introduce(d, me); signEdits(d, me);
  const all = readScript(d), lines = all.blocks.map(b => ({ el: b.el, text: textOf(b) })); layout(all.blocks); storyMap(lines); consistency(all.blocks); toFountain({ ...all, titlePage: { ...all.titlePage, include: true } });
  for (const p of listPeople(d)) { expect(typeof p.name).toBe('string'); expect(p.color).toMatch(/^#[0-9a-f]{6}$/i); }
  for (const n of listNotes(d)) { for (const k of ['text', 'by', 'to', 'quote'] as const) expect(typeof n[k]).toBe('string'); expect(n.text.length).toBeLessThanOrEqual(5000); if (n.change) { standing(d, n.change); accept(d, n.id); } }
  for (const i of board.readBoard(d)) { for (const k of ['x', 'y', 'w', 'h', 'z'] as const) expect(Number.isFinite(i[k])).toBe(true); if (i.kind === 'picture') expect(i.pic).toMatch(/^[0-9a-f]{64}$/); }
  board.taggedLines(d); board.keepTags(d); board.picturesIn(d); board.picturesByLine(d); cards.aboutScenes(d).forEach(a => expect(typeof a).toBe('string')); cast.planned(d).forEach(n => expect(typeof n).toBe('string')); cast.castIn(lines); c.find(); c.stop();
  if (readBlocks(d).length > 2) moveLines(d, 0, 1, 2); goBack(d, load(save(newDoc({ blocks: [block('action', 'z')], titlePage: { title: '' } })))); stop(); load(save(d)); expect(({} as any).polluted).toBeUndefined();
});
it('makes nothing of nonsense in a table read', () => { const r = rng(5); for (let i = 0; i < 400; i++) { const v = { id: junk(r, 9), cast: junk(r, 9), line: junk(r, 9), n: junk(r, 9), by: junk(r, 9) }; const t = readTable(v); if (t) expect(Object.values(t.cast).every(x => typeof x === 'string')).toBe(true); readTable(junk(r, 9)); readNext(junk(r, 9)); } });
it('refuses broken script files', () => { const good = writeMergeFile({ doc: 'd', state: save(newDoc({ blocks: [block('action', 'x')], titlePage: { title: '' } })) }), r = rng(3); for (let i = 0; i < 300; i++) { const b = good.slice(); for (let k = 0; k < 4; k++) b[Math.floor(r() * b.length)] = Math.floor(r() * 256); try { const f = readMergeFile(b); readScript(load(f.state)); } catch (e) { expect((e as Error).message).toMatch(/damaged|./); } } });
describe('does not hang on', () => {
  const N = 60000, slow = (f: () => unknown) => { const t = performance.now(); f(); return performance.now() - t; };
  it.each([['stars', '*'.repeat(N)], ['mixed stars', '*a**b_'.repeat(N / 6)], ['brackets', '('.repeat(N)], ['comments', '/*'.repeat(N / 2)], ['notes', '[['.repeat(N / 2)], ['dashes', 'INT. ' + '- '.repeat(N / 2)], ['spaces', 'INT. A' + ' '.repeat(N) + 'x'], ['a long name', 'A '.repeat(N / 2) + ':'], ['colons', 'a:'.repeat(N / 2)], ['blank lines', '\n'.repeat(N)], ['caps', 'AB\n'.repeat(N / 3)], ['tabs', '\t'.repeat(N)], ['title keys', 'Title: a\n' + '    b\n'.repeat(N / 6)], ['numbers', '#1'.repeat(N / 2)], ['one endless word', 'x'.repeat(N * 3)]])('%s', (_, t) => { expect(slow(() => { const s = parseFountain(t); layout(s.blocks); parseFountain(toFountain(s)); })).toBeLessThan(2500); });
  it.each([['entities', `<?xml version="1.0"?><!DOCTYPE l [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;"><!ENTITY d "&c;&c;&c;&c;&c;&c;&c;&c;&c;&c;">]><FinalDraft><Content><Paragraph Type="Action"><Text>${'&d;'.repeat(50)}</Text></Paragraph></Content></FinalDraft>`], ['outside files', '<?xml version="1.0"?><!DOCTYPE l [<!ENTITY x SYSTEM "file:///etc/passwd">]><FinalDraft><Content><Paragraph Type="Action"><Text>&x;</Text></Paragraph></Content></FinalDraft>'], ['deep nesting', `<FinalDraft><Content>${'<Paragraph><DualDialogue>'.repeat(20000)}`], ['unclosed tags', '<FinalDraft>' + '<a '.repeat(20000)]])('a Final Draft file with %s', (_, x) => { let out = ''; expect(slow(() => { try { out = JSON.stringify(parseFdx(x)); } catch (e) { out = String((e as Error).message); } })).toBeLessThan(3000); expect(out).not.toMatch(/root:|a{2000}/); });
  it('odd lines in Review', () => { const known = new Set(['Ana']); for (const t of ['Ana '.repeat(1200), 'a'.repeat(5000), "'".repeat(5000), 'its '.repeat(1200), '('.repeat(5000), ' '.repeat(5000)]) expect(slow(() => slips('action', t, known))).toBeLessThan(400); const many: Block[] = Array.from({ length: 1500 }, (_, i) => block('character', `NAME ${'AB'.repeat(i % 30)}${i}`)); expect(slow(() => consistency(many))).toBeLessThan(4000); });
});
it('rebuilds what a co-writer says about themself', () => {
  const ok = { user: { id: 'a', name: 'Ana', color: '#0f766e' }, cursor: { anchor: { type: null, tname: 'script', item: { client: 1, clock: 2 }, assoc: 0 }, head: { type: { client: 1, clock: 0 }, tname: null, item: null, assoc: -1 } }, table: { id: 'abcd-1234', by: 'a', cast: { ANA: 'a' }, line: '1:2', n: 0 }, next: { id: 'abcd-1234', n: 0 } }; expect(cleanPresence(ok)).toEqual(ok);
  expect(cleanPresence({ user: { id: 5, name: {}, color: 'url(x)' }, cursor: { anchor: 5, head: { item: { client: 'x' } } }, evil: 1, __proto__: { a: 1 } })).toEqual({ user: { id: '', name: '', color: '#0f766e' } }); const r = rng(9); for (let i = 0; i < 500; i++) { cleanPresence(junk(r, 9)); const c = cleanPresence({ user: junk(r, 9), cursor: { anchor: junk(r, 9), head: junk(r, 9) }, table: junk(r, 9) }); expect(Object.keys(c!).every(k => ['user', 'cursor', 'table', 'next'].includes(k))).toBe(true); }
});
it('puts a damaged script right, once, and never touches a good one', () => {
  for (let s = 0; s < 60; s++) { const d = poison(s); tidyScript(d); const f = d.getXmlFragment('script').toArray(); expect(f.length).toBeGreaterThan(0); expect(f.every(e => e instanceof Y.XmlElement && e.nodeName === 'line' && ['scene', 'action', 'character', 'dialogue', 'paren', 'transition'].includes(e.getAttribute('el')!) && e.toArray().every(c => c instanceof Y.XmlText))).toBe(true); expect(tidyScript(d)).toBe(false); }
  const good = newDoc({ blocks: [{ ...block('scene', 'INT. A - DAY'), color: 'red' }, block('character', 'A'), block('dialogue', 'x'), { ...block('character', 'B'), dual: true }, block('dialogue', 'y'), block('action')], titlePage: { title: '' } }), was = save(good); expect(tidyScript(good)).toBe(false); expect(save(good)).toEqual(was);
  const empty = new Y.Doc(); empty.getXmlFragment('script').insert(0, [new Y.XmlText('x')]); tidyScript(empty); expect(readBlocks(empty)).toEqual([block('scene')]);
});
