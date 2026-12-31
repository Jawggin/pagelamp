import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as Y from 'yjs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { Awareness } from 'y-protocols/awareness';
import { Block, block, textOf } from '../src/shared/script';
import { FRAGMENT, load, newDoc, readBlocks, save, toElement } from '../src/shared/ydoc';
import { MOVE, followMoves, moveLines, scenes } from '../src/shared/moves';
import { Sync } from '../src/shared/sync';
import { Changes, addNote, introduce, listNotes, signEdits } from '../src/shared/people';
import { assignVoices, pieces, sayLine } from '../src/shared/speech';
import { toPdf } from '../src/shared/pdf';
import { layout } from '../src/shared/layout';
import { randomScript, rng } from './util';

const THREE = [block('action', 'FADE IN'), block('scene', 'INT. A - DAY'), block('action', 'aaa one'), block('scene', 'INT. B - DAY'), block('action', 'bbb two'), block('character', 'JO'), block('dialogue', 'hey'), block('scene', 'INT. C - DAY'), block('action', 'ccc three')];
const make = (b: Block[] = THREE) => newDoc({ blocks: b, titlePage: { title: 'T' } });
const copy = (d: Y.Doc) => load(save(d)), texts = (d: Y.Doc) => readBlocks(d).map(textOf), f = (d: Y.Doc) => d.getXmlFragment(FRAGMENT);
const txt = (d: Y.Doc, i: number) => (f(d).get(i) as Y.XmlElement).get(0) as Y.XmlText;
const stops: (() => void)[] = []; afterEach(() => stops.splice(0).forEach(s => s()));
const swap = (a: Y.Doc, b: Y.Doc) => { for (let i = 0; i < 4; i++) { Y.applyUpdate(b, save(a), 'x'); Y.applyUpdate(a, save(b), 'x'); } };
const apart = (d: Y.Doc) => { const b = copy(d); stops.push(followMoves(d), followMoves(b)); return b; };

describe('moving scenes', () => {
  it('knows where scenes are', () => expect(scenes(THREE.map(b => b.el))).toEqual([[1, 2], [3, 4], [7, 2]]));
  it('moves up and down, whole, with styles', () => {
    const d = make(); txt(d, 4).format(0, 3, { strong: {} }); const b = readBlocks(d);
    moveLines(d, 3, 4, 1); expect(readBlocks(d)).toEqual([b[0], ...b.slice(3, 7), b[1], b[2], b[7], b[8]]);
    moveLines(d, 1, 4, 9); expect(readBlocks(d)).toEqual([b[0], b[1], b[2], b[7], b[8], ...b.slice(3, 7)]);
    const was = texts(d); for (const [a, n, t] of [[1, 2, 1], [1, 2, 2], [1, 2, 3], [0, 99, 0], [-1, 1, 0], [1, 1, 99]]) moveLines(d, a, n, t); expect(texts(d)).toEqual(was);
  });
  it('is undone in one step', () => { const d = make(), was = readBlocks(d), um = new Y.UndoManager(f(d), { trackedOrigins: new Set([MOVE]) }); moveLines(d, 3, 4, 1); um.undo(); expect(readBlocks(d)).toEqual(was); um.redo(); expect(texts(d)[1]).toBe('INT. B - DAY'); });
  it('carries along what a partner wrote in it while apart', () => {
    const a = make(), b = apart(a); txt(a, 4).insert(0, 'ANA '); moveLines(a, 3, 4, 1); txt(a, 2).insert(txt(a, 2).length, ' after');
    txt(b, 4).insert(3, ' BEN'); txt(b, 6).insert(3, ' you'); swap(a, b);
    expect(texts(a)).toEqual(texts(b)); expect(texts(a).slice(1, 5)).toEqual(['INT. B - DAY', 'ANA bbb BEN two after', 'JO', 'hey you']); expect(texts(a).length).toBe(9);
  });
  it('does not bring back what the mover deleted', () => { const a = make(), b = apart(a); txt(a, 4).delete(0, 4); moveLines(a, 3, 4, 1); swap(a, b); expect(texts(b)[2]).toBe('two'); expect(texts(a)).toEqual(texts(b)); });
  it('both moving the same scene leaves one copy', () => { const a = make(), b = apart(a); moveLines(a, 3, 4, 1); moveLines(b, 3, 4, 9); swap(a, b); expect(texts(a)).toEqual(texts(b)); expect(texts(a).filter(t => t === 'INT. B - DAY').length).toBe(1); expect(texts(a).length).toBe(9); });
  it('notes travel with their line, also through undo', () => {
    const d = make(), um = new Y.UndoManager(f(d), { trackedOrigins: new Set([MOVE]) }); addNote(d, 4, 'hm', 'a', ''); moveLines(d, 3, 4, 1); expect(listNotes(d)[0].line).toBe(2); expect(listNotes(copy(d))[0].line).toBe(2); um.undo(); expect(listNotes(d)[0].line).toBe(4);
  });
  it('shows a partner one "moved" mark, not a page of changes', () => {
    const a = make(), b = apart(a); introduce(b, { id: 'b', name: 'Ben' }); signEdits(b, { id: 'b', name: 'Ben' }); const c = new Changes(a, 'a'); moveLines(b, 3, 4, 1);
    const wa = new Awareness(a), wb = new Awareness(b); let sa: Sync, sb: Sync; const q: (() => void)[] = []; sa = new Sync(a, wa, x => q.push(() => sb.receive(x, 'a'))); sb = new Sync(b, wb, x => q.push(() => sa.receive(x, 'b'))); stops.push(() => { sa.close(); sb.close(); wa.destroy(); wb.destroy(); });
    sa.join('b'); sb.join('a'); while (q.length) q.shift()!();
    const r = c.find(); expect(r.changed.map(x => [x.line, x.kind, x.by?.name])).toEqual([[1, 'moved', 'Ben']]); expect(r.removed).toEqual([]);
  });
  it.each(Array.from({ length: 80 }, (_, i) => i))('random moves and typing apart: no word is lost, both agree (%i)', seed => {
    const r = rng(seed), a = make(randomScript(seed, 30)), b = apart(a); let n = 0;
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < 12; i++) {
        const [d, mover] = r() < .5 ? [a, seed % 2 === 0] : [b, seed % 2 === 1];
        if (r() < .3 && (mover || seed % 5 === 0)) { const s = scenes(readBlocks(d).map(x => x.el)); if (s.length > 1) { const [x, c] = s[Math.floor(r() * s.length)], t = s[Math.floor(r() * s.length)][0]; moveLines(d, x, c, t); } }
        else { const at = Math.floor(r() * f(d).length); let t = txt(d, at); if (!t) continue; const w = `<w${n++}>`; t.insert(Math.floor(r() * (t.length + 1)), w); }
      }
      swap(a, b); expect(readBlocks(a)).toEqual(readBlocks(b));
      if (seed % 5) { const all = texts(a).join('\n'); for (const c of ['<', '>']) expect(all.split(c).length - 1).toBe(n); }
    }
  });
});

describe('read aloud', () => {
  const B = [block('scene', 'INT. HOUSE - KITCHEN - NIGHT'), block('action', 'Rain.'), block('character', 'JAKE (V.O.)'), block('paren', '(low)'), block('dialogue', 'Hello.'), block('action', ''), block('transition', 'CUT TO:'), block('dialogue', 'Who?')];
  it('says the right things in the right voice', () => {
    expect(B.map((_, i) => sayLine(B, i))).toEqual([{ who: '', text: 'Interior. House, kitchen. Night.' }, { who: '', text: 'Rain.' }, null, null, { who: 'JAKE', text: 'Hello.' }, null, { who: '', text: 'Cut to.' }, { who: '', text: 'Who?' }]);
    expect(sayLine(B, 2, true)).toEqual({ who: '', text: 'Jake.' });
  });
  it('splits long speeches without losing words', () => { const t = 'One two. Three! ' + 'word '.repeat(100); expect(pieces(t).join(' ').replace(/\s+/g, ' ').trim()).toBe(t.trim()); expect(pieces(t).every(p => p.length <= 190)).toBe(true); });
  const V = (name: string, lang = 'en-US', localService = true) => ({ voiceURI: name, name, lang, localService });
  it('gives everyone a different voice, from this computer only', () => {
    const all = [V('Online', 'en-US', false), V('Zarvox'), V('Thomas', 'fr-FR'), V('A'), V('B', 'en-GB'), V('C')], m = assignVoices(['JO', 'AL'], all, 'en-US'), uris = [...m.values()].map(v => v.uri);
    expect(new Set(uris).size).toBe(3); expect(uris.sort()).toEqual(['A', 'B', 'C']);
    expect(assignVoices(['JO'], all, 'en-US', { JO: 'Zarvox' }).get('JO')!.uri).toBe('Zarvox'); expect(assignVoices(['JO'], all, 'en-US', { JO: 'gone' }).get('JO')!.uri).not.toBe('gone');
    const few = [...assignVoices(['JO', 'AL'], [V('A')], 'en-US').values()]; expect(new Set(few.map(v => v.pitch)).size).toBe(3); expect(assignVoices(['JO'], [], 'en-US').size).toBe(0);
  });
});

describe('export presets', () => {
  const font = (n: string) => new Uint8Array(readFileSync(`assets/fonts/CourierPrime-${n}.ttf`)), fonts = { regular: font('Regular'), bold: font('Bold'), italic: font('Italic'), boldItalic: font('BoldItalic') };
  const s = { blocks: randomScript(4, 80), titlePage: { title: 'Big Night', author: 'Zelda Quill', contact: 'z@quill.test', draft: 'Draft 9', include: true } };
  const read = async (b: Uint8Array) => { const pdf = await getDocument({ data: b.slice(), verbosity: 0 }).promise, out: { s: string; x: number }[][] = []; for (let i = 1; i <= pdf.numPages; i++) out.push(((await (await pdf.getPage(i)).getTextContent()).items as any[]).filter(t => t.str.trim()).map(t => ({ s: t.str, x: t.transform[4] }))); return { out, meta: JSON.stringify(await pdf.getMetadata()) }; };
  const body = (p: { s: string; x: number }[][]) => p.map(q => q.filter(t => t.x >= 107 && t.x < 545).map(t => t.s).join('|'));
  it('contest hides who wrote it everywhere', async () => { const { out, meta } = await read((await toPdf(s, fonts, 'App', { anonymous: true })).bytes); expect(JSON.stringify(out) + meta).not.toMatch(/zelda|quill|draft 9/i); expect(out[0].map(t => t.s)).toEqual(['BIG NIGHT']); expect(out.length).toBe(layout(s.blocks).count + 1); });
  it('none of them move the script', async () => {
    const plain = body((await read((await toPdf(s, fonts, 'App')).bytes)).out);
    const actors = await read((await toPdf(s, fonts, 'App', { sceneNumbers: true, highlight: 'JAKE' })).bytes); expect(body(actors.out)).toEqual(plain);
    const nums = actors.out.flat().filter(t => t.x < 100).map(t => t.s); expect(nums).toEqual(s.blocks.filter(b => b.el === 'scene').map((_, i) => String(i + 1)));
    const r = await toPdf(s, fonts, 'App', { notes: Array.from({ length: 30 }, (_, i) => ({ page: `p. ${i}`, quote: 'Some line', text: 'A thought about it. '.repeat(6), by: 'Ana' })) }), mine = await read(r.bytes);
    expect(body(mine.out).slice(0, plain.length)).toEqual(plain); expect(r.notePages).toBeGreaterThan(1); expect(mine.out.length).toBe(plain.length + r.notePages); expect(mine.out.flat().filter(t => t.s.includes('- Ana')).length).toBe(30);
  });
});
