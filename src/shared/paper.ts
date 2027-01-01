// Pages drawn as plain HTML, for the system's print window and for the Board's PDF. The same layout as everywhere else, so nothing shifts.
import { type Item } from './board';
import { type Placed, layout, printable } from './layout';
import { titleLines } from './pdf';
import { type Script } from './script';
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const face = (n: string, w: number, s: string) => `@font-face{font-family:C;src:url(app://paper/fonts/CourierPrime-${n}.ttf);font-weight:${w};font-style:${s}}`;
const FACES = [['Regular', 400, 'normal'], ['Bold', 700, 'normal'], ['Italic', 400, 'italic'], ['BoldItalic', 700, 'italic']].map(f => face(...(f as [string, number, string]))).join('');
const page = (title: string, css: string, body: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${esc(title)}</title><style>*{margin:0;padding:0;box-sizing:border-box}html,body{background:#fff;color:#000}${css}</style><body>${body}</body></html>`;
const CH = 7.2, LINE = 12;
const at = (col: number, row: number, html: string) => `<p style="left:${(108 + col * CH).toFixed(1)}pt;top:${72 + row * LINE}pt">${html}</p>`;
const runs = (l: Placed) => l.runs.map(r => { let t = esc(r.t); if (r.u) t = `<u>${t}</u>`; if (r.i) t = `<i>${t}</i>`; return r.b ? `<b>${t}</b>` : t; }).join('');

/** The script, a sheet of US Letter at a time. */
export function scriptSheets(s: Script): string {
  const sheets = printable(layout(s.blocks)).map((p, n) => (n ? at(60 - `${n + 1}.`.length, -3, `${n + 1}.`) : '') + p.lines.map(l => at(l.col, l.row, runs(l))).join(''));
  if (s.titlePage.include) sheets.unshift(titleLines(s.titlePage).map(l => at(l.col, l.row, esc(l.text))).join(''));
  return page(s.titlePage.title || 'Script', `${FACES}@page{size:8.5in 11in;margin:0}section{position:relative;width:612pt;height:791pt;overflow:hidden;break-after:page}section:last-child{break-after:auto}p{position:absolute;font:12pt/12pt C;white-space:pre;font-variant-ligatures:none;font-kerning:none}`, sheets.map(x => `<section>${x}</section>`).join(''));
}

const EDGE = 48, HEAD = 44, MOST = 60 * 96; // no side longer than 60 inches
/** The Board on one big sheet, cut to fit what is on it. */
export function boardSheet(title: string, items: Item[], tags: Map<string, string>): { html: string; width: number; height: number } {
  // A note shows all of its words here, even the ones you would have to scroll to
  const tall = (i: Item) => (i.kind === 'picture' ? i.h : Math.max(i.h, 26 + 21 * (i.text ?? '').split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length * 7.8 / Math.max(40, i.w - 24))), 0)));
  const left = Math.min(...items.map(i => i.x)), top = Math.min(...items.map(i => i.y)), w = Math.max(480, ...items.map(i => i.x + i.w - left)) + 2 * EDGE, t = Math.max(...items.map(i => i.y + tall(i) - top)) + 2 * EDGE + HEAD, s = Math.min(1, MOST / Math.max(w, t)), px = (n: number) => `${(n * s).toFixed(1)}px`;
  const body = items.map(i => { const box = `left:${px(i.x - left + EDGE)};top:${px(i.y - top + EDGE + HEAD)};width:${px(i.w)};`, tag = tags.get(i.id);
    return i.kind === 'picture' ? `<figure style="${box}height:${px(i.h)}"><img src="app://paper/picture/${i.pic}" alt="">${tag ? `<figcaption>${esc(tag)}</figcaption>` : ''}</figure>` : `<div style="${box}min-height:${px(i.h)}">${esc(i.text ?? '')}</div>`; }).join('');
  const width = Math.ceil(w * s), height = Math.ceil(t * s);
  return { width, height, html: page(title, `@page{size:${width}px ${height}px;margin:0}body{position:relative;width:${width}px;height:${height - 1}px;overflow:hidden;font:${px(14)}/1.5 -apple-system,'Segoe UI',system-ui,sans-serif}h1{position:absolute;left:${px(EDGE)};top:${px(EDGE - 8)};font-size:${px(22)};white-space:nowrap}figure,div{position:absolute;border-radius:${px(6)}}img{width:100%;height:100%;object-fit:cover;border-radius:inherit}figcaption{position:absolute;left:${px(6)};bottom:${px(6)};max-width:calc(100% - ${px(12)});overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:#000c;color:#fff;border-radius:99px;padding:${px(2)} ${px(9)};font-size:${px(11)}}div{background:#fff3c4;padding:${px(12)};white-space:pre-wrap;overflow-wrap:anywhere}`, `<h1>${esc(title)}</h1>${body}`) };
}
