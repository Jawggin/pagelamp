import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { Block, Script, block, textOf } from '../src/shared/script';
import { blocksToFountain, formatInline, parseFountain, parseInline, parsePasted, toFountain } from '../src/shared/fountain';
import { parseFdx, toFdx } from '../src/shared/fdx';
import { layout, printable } from '../src/shared/layout';
import { toPdf } from '../src/shared/pdf';
import { load, newDoc, readScript, save } from '../src/shared/ydoc';
import { randomScript } from './util';

const font = (n: string) => new Uint8Array(readFileSync(`assets/fonts/CourierPrime-${n}.ttf`));
const fonts = { regular: font('Regular'), bold: font('Bold'), italic: font('Italic'), boldItalic: font('BoldItalic') };
const script = (blocks: Block[], t = {}): Script => ({ blocks, titlePage: { title: 'Test', ...t } });
const brief = (b: Block[]) => b.map(x => [x.el, textOf(x)]);
async function readPdf(bytes: Uint8Array) {
  const pdf = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const p = await pdf.getPage(i), c = await p.getTextContent();
    const rows = new Map<number, { x: number; s: string }[]>();
    for (const it of c.items as any[]) if (it.str.trim()) { const y = Math.round(it.transform[5]); rows.set(y, [...(rows.get(y) ?? []), { x: it.transform[4], s: it.str }]); }
    pages.push({ size: p.view, rows: [...rows].sort((a, b) => b[0] - a[0]).map(([y, r]) => ({ y, x: Math.min(...r.map(q => q.x)), s: r.sort((a, b) => a.x - b.x).map(q => q.s).join('') })) });
  }
  return pages;
}
const squash = (s: string) => s.replace(/\s+/g, '');

const EVERYTHING: Block[] = [
  block('scene', 'INT. KITCHEN - NIGHT'), block('action', 'Jake enters.\nHe stops.'), block('character', 'JAKE'), block('paren', '(quietly)'), block('dialogue', "Who's there?"),
  block('character', 'MARY (V.O.)'), block('dialogue', 'Me.'), block('transition', 'SMASH CUT TO:'), block('scene', 'THE VOID'), block('action', 'BANG!'), block('action', 'INT. is a word here.'),
  block('action', 'NOT A NAME\nbut two lines'), block('action', '2 * 3 * 4 and snake_case and back\\slash'), block('character', '1984'), block('dialogue', 'War.'), block('transition', 'FADE OUT.'),
  { el: 'action', runs: [{ t: 'Some ' }, { t: 'bold', b: true }, { t: ' and ' }, { t: 'all three', b: true, i: true, u: true }, { t: ' plus ' }, { t: 'it', i: true }, { t: 'bo', b: true }, { t: '.' }] },
];

describe('emphasis', () => {
  it('reads markers', () => expect(parseInline('a **b** *c* _d_ ***e***')).toEqual([{ t: 'a ' }, { t: 'b', b: true }, { t: ' ' }, { t: 'c', i: true }, { t: ' ' }, { t: 'd', u: true }, { t: ' ' }, { t: 'e', b: true, i: true }]));
  it('leaves stray markers alone', () => { for (const s of ['5 * 3', 'a* b', '_x', '**']) expect(parseInline(s).map(r => r.t).join('')).toBe(s); });
  it('keeps spaces outside', () => expect(formatInline([{ t: 'a' }, { t: ' b ', b: true }, { t: 'c' }])).toBe('a **b** c'));
});

describe('Fountain', () => {
  it('round trips every element', () => expect(parseFountain(toFountain(script(EVERYTHING))).blocks).toEqual(EVERYTHING));
  it('round trips the title page', () => {
    const t = { title: 'Big Night', author: 'A. Writer', basedOn: 'a true lie', contact: 'a@b.c\n555', draft: 'Draft 2', include: true };
    expect(parseFountain(toFountain(script([], t))).titlePage).toEqual(t);
  });
  it.each(Array.from({ length: 60 }, (_, i) => i))('random round trip %i', s => {
    const b = randomScript(s, 60, true), back = parseFountain(toFountain(script(b))).blocks;
    expect(brief(back)).toEqual(brief(b));
    const look = (x: Block[]) => x.map(k => k.runs.flatMap(r => Array.from(r.t).filter(c => c !== ' ').map(c => c + (r.b ? 'b' : '') + (r.i ? 'i' : '') + (r.u ? 'u' : ''))).join());
    expect(look(back)).toEqual(look(b));
  });
  it('reads a file from another app', () => {
    const r = parseFountain(`Title: _**BRICK**_\nCredit: Written by\nAuthor: Someone\n\n# Act 1\n\n= synopsis\n\nEXT. ROAD - DAY #1#\n\nA car. [[note]] /* gone */\n\nSTEEL (O.S.) ^\n(beat)\nHey.\n(louder)\nHey!\n\n.FLASHBACK\n\n@McAVOY\nYo\n\n> THE END <\n\n===\n\n> WIPE TO BLACK\n`);
    expect(brief(r.blocks)).toEqual([['scene', 'EXT. ROAD - DAY'], ['action', 'A car.'], ['character', 'STEEL (O.S.)'], ['paren', '(beat)'], ['dialogue', 'Hey.'], ['paren', '(louder)'], ['dialogue', 'Hey!'], ['scene', 'FLASHBACK'], ['character', 'MCAVOY'], ['dialogue', 'Yo'], ['action', 'THE END'], ['transition', 'WIPE TO BLACK']]);
    expect(r.titlePage.title).toBe('BRICK');
    expect(r.skipped).toBeGreaterThan(0);
  });
  it('handles Windows line endings and an empty file', () => {
    expect(brief(parseFountain('INT. A - DAY\r\n\r\nHi there.\r\n').blocks)).toEqual([['scene', 'INT. A - DAY'], ['action', 'Hi there.']]);
    expect(parseFountain('').blocks).toEqual([]);
  });
});

describe('Final Draft', () => {
  it('round trips every element and style', () => expect(parseFdx(toFdx(script(EVERYTHING))).blocks).toEqual(EVERYTHING));
  it('round trips the title page', () => {
    const t = { title: 'A & B <3', author: 'Me', basedOn: 'a novel', contact: 'a@b.c', draft: 'Draft 2', include: true };
    expect(parseFdx(toFdx(script([], t))).titlePage).toEqual(t);
  });
  it.each(Array.from({ length: 30 }, (_, i) => i))('random round trip %i', s => { const b = randomScript(s, 60, true); expect(parseFdx(toFdx(script(b))).blocks).toEqual(b); });
  it('reads dual dialogue, notes, unknown types', () => {
    const r = parseFdx(`<?xml version="1.0"?><FinalDraft DocumentType="Script"><Content><Paragraph Type="Shot"><Text>CLOSE ON</Text></Paragraph><Paragraph><DualDialogue><Paragraph Type="Character"><Text>A</Text></Paragraph><Paragraph Type="Dialogue"><Text>Hi</Text></Paragraph></DualDialogue></Paragraph><Paragraph Type="Action"><ScriptNote><Paragraph><Text>no</Text></Paragraph></ScriptNote><Text>yes</Text></Paragraph></Content></FinalDraft>`);
    expect(brief(r.blocks)).toEqual([['action', 'CLOSE ON'], ['character', 'A'], ['dialogue', 'Hi'], ['action', 'yes']]);
  });
  it('rejects other files clearly', () => { expect(() => parseFdx('<html/>')).toThrow(/Final Draft/); expect(() => parseFdx('hello')).toThrow(); });
});

describe('pasting', () => {
  const want = [['scene', 'INT. HALL - DAY'], ['action', 'Jake runs.'], ['character', 'JAKE'], ['dialogue', 'Wait for me out there, would you please?'], ['action', 'Nobody waits for him, and the long hall goes quiet.']];
  it('spaced script text', () => expect(brief(parsePasted('INT. HALL - DAY\n\nJake runs.\n\n          JAKE\n     Wait for me out there, would you please?\n\nNobody waits for him, and the long hall goes quiet.'))).toEqual(want));
  it('text copied from a PDF with no spacing', () => expect(brief(parsePasted("2.\nINT. HALL - DAY\nJake runs.\nJAKE (CONT'D)\nWait for me out there, would you\nplease?\nNobody waits for him, and the long hall goes quiet."))).toEqual(want));
  it('our own copied text', () => expect(parsePasted(blocksToFountain(EVERYTHING))).toEqual(EVERYTHING));
});

describe('Yjs document', () => {
  it('saves and loads without loss', () => {
    const s = { blocks: EVERYTHING, titlePage: { title: 'T', author: 'A', basedOn: '', contact: '', draft: '', include: true } };
    expect(readScript(load(save(newDoc(s))))).toEqual(s);
  });
});

describe('PDF', () => {
  it.each([1, 2, 3, 4, 5, 6])('has the same pages and lines as the app (%i)', async s => {
    const b = randomScript(s, 90, true), l = printable(layout(b));
    const pdf = await toPdf(script(b), fonts, 'x'), pages = await readPdf(pdf.bytes);
    expect(pages.length).toBe(layout(b).count);
    expect(pdf.missing).toEqual([]);
    l.forEach((p, n) => {
      const rows = pages[n].rows.slice();
      expect(pages[n].size).toEqual([0, 0, 612, 792]);
      if (n > 0) { const num = rows.shift()!; expect(num.s).toBe(`${n + 1}.`); expect(num.y).toBeGreaterThan(740); expect(num.x + num.s.length * 7.2).toBeCloseTo(540, 0); }
      else expect(rows[0].y).toBeLessThan(720);
      const mine = p.lines.filter(x => x.runs.some(r => r.t.trim()));
      expect(rows.map(r => squash(r.s))).toEqual(mine.map(x => squash(x.runs.map(r => r.t).join(''))));
      rows.forEach((r, i) => { expect(Math.abs(r.x - (108 + mine[i].col * 7.2))).toBeLessThan(1); expect(Math.abs(r.y - (720 - mine[i].row * 12 - 9.4))).toBeLessThan(1); });
    });
  });
  it('puts the title page first and unnumbered', async () => {
    const pages = await readPdf((await toPdf(script([block('action', 'Hi.')], { include: true, title: 'Big Night', author: 'Me' }), fonts, 'x')).bytes);
    expect(pages.length).toBe(2);
    expect(pages[0].rows.map(r => r.s)).toEqual(['BIG NIGHT', 'written by', 'Me']);
    expect(pages[1].rows.map(r => r.s)).toEqual(['Hi.']);
  });
  it('reports characters the font lacks instead of failing', async () => expect((await toPdf(script([block('action', 'Hi 😀')]), fonts, 'x')).missing).toEqual(['😀']));
});
