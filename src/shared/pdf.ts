import { PDFDocument, PDFFont, PDFPage, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { Script, TitlePage } from './script';
import { layout, printable, wrap } from './layout';

export interface Fonts { regular: Uint8Array; bold: Uint8Array; italic: Uint8Array; boldItalic: Uint8Array }
const CH = 7.2, LINE = 12, W = 612, H = 792, LEFT = 108, TOP = 72, ASCENT = 9.4;
const ink = rgb(0, 0, 0);

export async function toPdf(s: Script, fonts: Fonts, creator: string): Promise<{ bytes: Uint8Array; pages: number; missing: string[] }> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit as any);
  pdf.setTitle(s.titlePage.title || 'Untitled'); pdf.setCreator(creator); pdf.setProducer(creator);
  if (s.titlePage.author) pdf.setAuthor(s.titlePage.author.replace(/\n/g, ', '));
  const embed = (b: Uint8Array) => pdf.embedFont(b, { subset: true, features: { liga: false, clig: false, kern: false } as any });
  const [regular, bold, italic, boldItalic] = await Promise.all([embed(fonts.regular), embed(fonts.bold), embed(fonts.italic), embed(fonts.boldItalic)]);
  const glyphs = new Set(regular.getCharacterSet());
  const missing = new Set<string>();
  const safe = (t: string) => Array.from(t.replace(/\u00a0/g, ' '), c => { if (glyphs.has(c.codePointAt(0)!)) return c; missing.add(c); return '?'; }).join('');
  const draw = (pg: PDFPage, font: PDFFont, t: string, col: number, row: number, u?: boolean) => {
    const text = safe(t), x = LEFT + col * CH, y = H - TOP - row * LINE - ASCENT;
    if (text.trim()) pg.drawText(text, { x, y, size: 12, font, color: ink });
    if (u) pg.drawLine({ start: { x, y: y - 1.6 }, end: { x: x + Array.from(text).length * CH, y: y - 1.6 }, thickness: 0.7, color: ink });
  };

  if (s.titlePage.include) titlePage(s.titlePage, pdf.addPage([W, H]), (pg, t, c, r) => draw(pg, regular, t, c, r));
  const pages = printable(layout(s.blocks));
  pages.forEach((p, n) => {
    const pg = pdf.addPage([W, H]);
    if (n > 0) { const label = `${n + 1}.`; draw(pg, regular, label, 60 - label.length, -3); }
    for (const l of p.lines) {
      let col = l.col;
      for (const r of l.runs) {
        draw(pg, r.b ? (r.i ? boldItalic : bold) : r.i ? italic : regular, r.t, col, l.row, r.u);
        col += Array.from(r.t).length;
      }
    }
  });
  return { bytes: await pdf.save(), pages: pages.length, missing: [...missing] };
}

function titlePage(t: TitlePage, pg: PDFPage, draw: (pg: PDFPage, t: string, col: number, row: number) => void) {
  const lines = (v: string | undefined, w: number) => (v?.trim() ? wrap(v.trim(), w).map(([a, b]) => v.trim().slice(a, b).trim()) : []);
  let row = 16;
  const center = (ls: string[]) => ls.forEach(l => draw(pg, l, (60 - l.length) / 2, row++));
  center(lines((t.title || 'Untitled').toUpperCase(), 50));
  if (t.author?.trim()) { row += 3; center(['written by']); row++; center(lines(t.author, 50)); }
  if (t.basedOn?.trim()) { row += 3; center(lines(t.basedOn, 50)); }
  const foot = [...lines(t.draft, 40), ...(t.draft?.trim() && t.contact?.trim() ? [''] : []), ...lines(t.contact, 40)];
  foot.forEach((l, i) => draw(pg, l, 0, 54 - foot.length + i));
}
