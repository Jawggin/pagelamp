import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { type Item } from '../src/shared/board';
import { copyNames } from '../src/shared/copies';
import { layout } from '../src/shared/layout';
import { boardSheet, scriptSheets } from '../src/shared/paper';
import { titleLines, toPdf } from '../src/shared/pdf';
import { block } from '../src/shared/script';
import { randomScript } from './util';
const font = (n: string) => new Uint8Array(readFileSync(`assets/fonts/CourierPrime-${n}.ttf`)), fonts = { regular: font('Regular'), bold: font('Bold'), italic: font('Italic'), boldItalic: font('BoldItalic') };
it('reads names however they are typed', () => { expect(copyNames(' Ana \n\nBen,  ana ; Dr  Shah')).toEqual(['Ana', 'Ben', 'Dr Shah']); expect(copyNames('\n , ')).toEqual([]); expect(copyNames('x'.repeat(99))[0].length).toBe(60); });
it('draws one sheet a page, and nothing typed can become code', () => {
  const b = randomScript(3, 200), n = layout(b).count, html = scriptSheets({ blocks: b, titlePage: { title: 'T', author: 'A', include: true } }); expect(html.match(/<section>/g)!.length).toBe(n + 1);
  const bad = '<img src=x onerror=alert(1)>"&', out = scriptSheets({ blocks: [block('action', bad)], titlePage: { title: bad, include: true } }); expect(out).not.toMatch(/<img/i); expect(out).toContain('&lt;img src=x');
  const note: Item = { id: 'a', kind: 'note', text: '<script>1</script>', x: 9000, y: 50, w: 200, h: 100, z: 1 }, s = boardSheet(bad, [note], new Map()); expect(s.html).not.toMatch(/<script|<img/i); expect(s.width).toBeLessThan(700);
  const far = boardSheet('T', [note, { ...note, id: 'b', x: 0, y: 19000 }], new Map()); expect(Math.max(far.width, far.height)).toBeLessThanOrEqual(5761); expect(boardSheet('T', [{ ...note, text: 'word '.repeat(300) }], new Map()).height).toBeGreaterThan(900);
});
it('puts the title page where it always was', () => expect(titleLines({ title: 'My Film', author: 'Ana', contact: 'me' }).map(l => [l.text, l.row])).toEqual([['MY FILM', 16], ['written by', 20], ['Ana', 22], ['me', 53]]));
it('puts a name on a copy without moving anything', async () => { const s = { blocks: randomScript(4, 60), titlePage: { title: 'T', include: true } }, a = await toPdf(s, fonts, 'x'), b = await toPdf(s, fonts, 'x', { copyFor: 'Ana 日' }); expect(b.pages).toBe(a.pages); expect(b.missing).toContain('日'); for (const n of ['A', 'W'.repeat(60)]) expect((await toPdf(s, fonts, 'x', { copyFor: n })).pages).toBe(a.pages); });
