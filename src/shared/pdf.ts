import { PDFDocument, PDFFont, PDFPage, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { Script, TitlePage, parseCue, textOf } from './script';
import { layout, printable, wrap } from './layout';

export interface Fonts { regular: Uint8Array; bold: Uint8Array; italic: Uint8Array; boldItalic: Uint8Array }
/** Extras for different readers. None of them move a single line of the script. */
export interface PdfExtras {
  label?: string;                                      // added to the suggested file name
  sceneNumbers?: boolean;
  highlight?: string;                                  // whose lines to mark
  anonymous?: boolean;                                 // title only, no name anywhere, even in the file's details
  notes?: { page: string; quote: string; text: string; by: string }[];
}
const CH = 7.2, LINE = 12, W = 612, H = 792, LEFT = 108, TOP = 72, ASCENT = 9.4;
const ink = rgb(0, 0, 0);

export async function toPdf(s: Script, fonts: Fonts, creator: string, x: PdfExtras = {}): Promise<{ bytes: Uint8Array; pages: number; notePages: number; missing: string[] }> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit as any);
  pdf.setTitle(s.titlePage.title || 'Untitled'); pdf.setCreator(creator); pdf.setProducer(creator);
  if (s.titlePage.author && !x.anonymous) pdf.setAuthor(s.titlePage.author.replace(/\n/g, ', '));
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

  if (s.titlePage.include || x.anonymous) titlePage(x.anonymous ? { title: s.titlePage.title } : s.titlePage, pdf.addPage([W, H]), (pg, t, c, r) => draw(pg, regular, t, c, r));
  const pages = printable(layout(s.blocks)), numbers = new Map<number, number>(), mine = new Set<number>();
  let speaking = false;
  s.blocks.forEach((b, i) => {
    if (b.el === 'scene' && textOf(b).trim()) numbers.set(i, numbers.size + 1);
    if (b.el === 'character') speaking = !!x.highlight && parseCue(textOf(b)).name === x.highlight; else if (b.el !== 'dialogue' && b.el !== 'paren') speaking = false;
    if (speaking) mine.add(i);
  });
  pages.forEach((p, n) => {
    const pg = pdf.addPage([W, H]);
    if (n > 0) { const label = `${n + 1}.`; draw(pg, regular, label, 60 - label.length, -3); }
    for (const l of p.lines) {
      let col = l.col;
      const width = l.runs.reduce((n, r) => n + Array.from(r.t).length, 0);
      if (mine.has(l.block) && width) pg.drawRectangle({ x: LEFT + col * CH - 2, y: H - TOP - (l.row + 1) * LINE - 0.4, width: width * CH + 4, height: LINE, color: rgb(1, 0.93, 0.55) });
      const no = x.sceneNumbers && l.el === 'scene' && l.kind === 'text' && l.from === 0 ? numbers.get(l.block) : undefined;
      if (no) { draw(pg, regular, String(no), -5, l.row); draw(pg, regular, String(no), 62, l.row); }
      for (const r of l.runs) {
        draw(pg, r.b ? (r.i ? boldItalic : bold) : r.i ? italic : regular, r.t, col, l.row, r.u);
        col += Array.from(r.t).length;
      }
    }
  });
  let notePages = 0;
  if (x.notes?.length) {
    let pg!: PDFPage, row = 99;
    const line = (t: string, font = regular, col = 0) => { if (row > 53) { pg = pdf.addPage([W, H]); notePages++; row = 0; } draw(pg, font, t, col, row++); };
    line('NOTES', bold); row++;
    for (const n of x.notes) {
      const body = wrap(n.text, 56).map(([a, b]) => n.text.slice(a, b).trimEnd());
      if (row + 2 + Math.min(body.length, 4) > 54) row = 99;
      line(`${n.page}  ${n.quote}`.slice(0, 60), italic); body.forEach(t => line(t, regular, 4)); line(`- ${n.by}`.slice(0, 56), regular, 4); row++;
    }
  }
  return { bytes: await pdf.save(), pages: pages.length, notePages, missing: [...missing] };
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
