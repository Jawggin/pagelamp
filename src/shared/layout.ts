// The one source of truth for pages. The editor draws its page breaks from this,
// and the PDF prints it line by line, so the two always agree.
import breaks from './breaks.json';
import { Block, El, Run, contdCue, duals, isCaps, opensLeft, upper } from './script';

export const ROWS = 54;            // 9 inches of 12pt lines
export const COLS = 60;            // 6 inches at 10 characters per inch
export const GEOMETRY: Record<El, { col: number; width: number; space: number }> = {
  scene:      { col: 0,  width: 60, space: 2 },
  action:     { col: 0,  width: 60, space: 1 },
  character:  { col: 22, width: 38, space: 1 },
  paren:      { col: 15, width: 25, space: 0 },
  dialogue:   { col: 10, width: 35, space: 0 },
  transition: { col: 30, width: 30, space: 1 }, // right aligned
};

/** Two people at once: each gets a column of its own. */
export const DUAL = { right: 32, most: 40, character: { col: 8, width: 20 }, paren: { col: 4, width: 20 }, dialogue: { col: 0, width: 28 } };
export interface Dual { a: number; b: number; end: number; left: number; right: number } // lines of the script, then how many rows each side takes

export interface Placed {
  row: number; col: number; el: El;
  kind: 'text' | 'more' | 'contd';
  block: number; from: number; to: number;   // offsets into the block's text
  runs: Run[];
}
export interface Page { lines: Placed[]; used: number }
export interface Layout {
  pages: Page[];       // everything on screen, including blank lines at the very end
  count: number;       // real pages: what the PDF has
  minutes: number;
  /** How far down the last real page it gets, in lines from the top of the first. */
  rows: number;
  duals: Dual[];
}

/** Greedy wrap. Matches how the browser wraps the same text in the same width. */
export function wrap(text: string, width: number): [number, number][] {
  const out: [number, number][] = [];
  let base = 0;
  for (const para of text.split('\n')) {
    let start = 0; const full = para.trimEnd().length;
    for (;;) {
      if (full - start <= width) { out.push([base + start, base + para.length]); break; }
      let cut = -1;
      for (let i = start + 1, end = start; i < para.length; i++) {
        if (para[i - 1] !== ' ') end = i; if (end - start > width) break; // nothing further on can fit
        if (canBreak(para, i)) cut = i;
      }
      if (cut < 0) {
        cut = start + width;
        const c = para.charCodeAt(cut); if (c >= 0xdc00 && c <= 0xdfff) cut--;
      }
      out.push([base + start, base + cut]);
      start = cut;
    }
    base += para.length + 1;
  }
  return out;
}
// Which pairs of characters a line may break between, read from the browser itself (scripts/line-breaks.mjs).
const CLASS = new Map(Array.from(breaks.chars, (c, i) => [c, i]));
const classOf = (c: string) => (/[0-9]/.test(c) ? 1 : CLASS.get(c) ?? (c > '\x7f' ? 2 : 0));
const WORD = /[A-Za-z0-9]/;
function canBreak(s: string, i: number): boolean {
  const a = s[i - 1], b = s[i];
  if (b === ' ') return false;
  if (a === ' ') return true;
  const before = i > 1 ? s[i - 2] : ' ';
  if (a === '-' && /[0-9]/.test(b)) return WORD.test(before); // a minus sign stays with its number
  if (a === '–' && before === ' ' && !/[0-9]/.test(b) && !'([{“‘«¿¡—'.includes(b)) return false;
  return breaks.rows[classOf(a)][classOf(b)] === '1';
}

export function sliceRuns(runs: Run[], from: number, to: number, caps = false): Run[] {
  const out: Run[] = [];
  let p = 0;
  for (const r of runs) {
    const a = Math.max(from, p), b = Math.min(to, p + r.t.length);
    if (a < b) { const t = r.t.slice(a - p, b - p); out.push({ ...r, t: caps ? upper(t) : t }); }
    p += r.t.length;
  }
  return out;
}

type W = { block: number; el: El; from: number; to: number; first: boolean; last: boolean; runs: Run[]; len: number };
type Wrapped = { from: number; to: number; runs: Run[]; len: number }[];
const wide = new WeakMap<Block, Wrapped>(), narrow = new WeakMap<Block, Wrapped>();
function wrapped(b: Block, block: number, half = false): W[] {
  const cache = half ? narrow : wide;
  let c = cache.get(b);
  if (!c) {
    const text = b.runs.map(r => r.t).join('');
    c = wrap(text, half ? DUAL[b.el as 'dialogue'].width : GEOMETRY[b.el].width).map(([from, to]) => {
      const end = from + text.slice(from, to).trimEnd().length;
      return { from, to, runs: sliceRuns(b.runs, from, end, isCaps(b.el)), len: end - from };
    });
    cache.set(b, c);
  }
  return c.map((l, i) => ({ ...l, block, el: b.el, first: i === 0, last: i === c!.length - 1 }));
}

interface Unit { kind: 'heading' | 'speech' | 'plain' | 'dual'; el: El; cue: W[]; body: W[]; blank: boolean } // for two at once, cue is the left side and body the right

export function layout(blocks: Block[]): Layout {
  let lastReal = blocks.length - 1;
  while (lastReal >= 0 && !blocks[lastReal].runs.some(r => r.t.trim())) lastReal--;

  // A cue and everything said under it travel together.
  const units: Unit[] = [], both: Dual[] = [], pairs = new Map(duals(blocks).map(d => [d.a, d]));
  for (let i = 0; i < blocks.length; i++) {
    const d = pairs.get(i);
    if (d) {
      const half = (a: number, b: number) => blocks.slice(a, b).flatMap((x, n) => wrapped(x, a + n, true)), cue = half(d.a, d.b), body = half(d.b, d.end);
      if (Math.max(cue.length, body.length) <= DUAL.most) { units.push({ kind: 'dual', el: 'character', cue, body, blank: false }); both.push({ ...d, left: cue.length, right: body.length }); i = d.end - 1; continue; } // longer than that, they go one after the other
    }
    const b = blocks[i], w = wrapped(b, i), blank = !b.runs.some(r => r.t.trim());
    if (b.el === 'character' || b.el === 'dialogue' || b.el === 'paren') {
      const u: Unit = { kind: 'speech', el: b.el, cue: b.el === 'character' ? w : [], body: b.el === 'character' ? [] : w, blank: false };
      while (i + 1 < blocks.length && (blocks[i + 1].el === 'dialogue' || blocks[i + 1].el === 'paren')) { i++; u.body.push(...wrapped(blocks[i], i)); }
      units.push(u);
    } else units.push({ kind: b.el === 'scene' ? 'heading' : 'plain', el: b.el, cue: [], body: w, blank });
  }

  const pages: Page[] = [{ lines: [], used: 0 }];
  let page = pages[0];
  const newPage = () => { page = { lines: [], used: 0 }; pages.push(page); };
  const put = (w: W) => {
    const g = GEOMETRY[w.el];
    page.lines.push({ row: page.used++, col: w.el === 'transition' ? (opensLeft(w.el, w.runs.map(r => r.t).join('')) ? 0 : COLS - w.len) : g.col, el: w.el, kind: 'text', block: w.block, from: w.from, to: w.to, runs: w.runs });
  };
  const putExtra = (kind: 'more' | 'contd', t: string, src: W) => {
    for (const [a, b] of wrap(t, GEOMETRY.character.width))
      page.lines.push({ row: page.used++, col: GEOMETRY.character.col, el: 'character', kind, block: src.block, from: 0, to: 0, runs: [{ t: t.slice(a, b).trimEnd() }] });
  };

  /** Most lines of a paragraph that can stay, leaving at least two on each side. */
  const splitPlain = (n: number, avail: number) => {
    if (n <= avail) return n;
    const k = Math.min(avail, n - 2);
    return k >= 2 ? k : 0;
  };
  /** Most lines of speech that can stay above a (MORE). */
  const splitSpeech = (cue: number, body: W[], avail: number) => {
    if (cue + body.length <= avail) return body.length;
    for (let k = Math.min(avail - cue - 1, body.length - 1); k >= 1; k--) {
      const end = body[k - 1];
      if (end.el === 'paren') continue;
      if (end.last) return k;
      let above = 0, below = 0;
      for (let j = k - 1; j >= 0 && body[j].block === end.block; j--) above++;
      for (let j = k; j < body.length && body[j].block === end.block; j++) below++;
      if (above >= 2 && below >= 2) return k;
    }
    return 0;
  };
  const canStart = (i: number, avail: number): boolean => {
    const u = units[i];
    if (u.kind === 'dual') return Math.max(u.cue.length, u.body.length) <= avail;
    if (u.kind === 'speech') {
      const need = u.cue.length + (u.body.length ? 0 : 1);
      return u.body.length ? splitSpeech(u.cue.length, u.body, avail) > 0 : need <= avail;
    }
    const next = units[i + 1];
    const trailing = u.body[0].block > lastReal;
    if (u.kind === 'heading' || (u.blank && !trailing)) {
      const left = avail - u.body.length;
      if (!next) return left >= (u.kind === 'heading' ? 2 : 0);
      return left >= 0 && canStart(i + 1, left - GEOMETRY[next.el].space);
    }
    return splitPlain(u.body.length, avail) > 0;
  };

  units.forEach((u, i) => {
    let space = page.used ? GEOMETRY[u.el].space : 0;
    if (page.used && !canStart(i, ROWS - page.used - space)) { newPage(); space = 0; }
    page.used += space;
    if (u.kind === 'dual') {
      const from = page.used;
      for (const [side, at] of [[u.cue, 0], [u.body, DUAL.right]] as const) side.forEach((w, n) => page.lines.push({ row: from + n, col: at + DUAL[w.el as 'dialogue'].col, el: w.el, kind: 'text', block: w.block, from: w.from, to: w.to, runs: w.runs }));
      page.used = from + Math.max(u.cue.length, u.body.length); return;
    }
    if (u.kind !== 'speech') {
      let rest = u.body;
      while (rest.length) {
        const k = splitPlain(rest.length, ROWS - page.used) || Math.min(rest.length, Math.max(1, ROWS - page.used));
        rest.slice(0, k).forEach(put);
        rest = rest.slice(k);
        if (rest.length) newPage();
      }
      return;
    }
    u.cue.forEach(put);
    let rest = u.body;
    while (rest.length) {
      const avail = ROWS - page.used;
      const k = splitSpeech(0, rest, avail) || Math.max(1, avail - 1);
      rest.slice(0, k).forEach(put);
      rest = rest.slice(k);
      if (!rest.length) break;
      if (u.cue.length) putExtra('more', '(MORE)', u.cue[0]);
      newPage();
      if (u.cue.length) putExtra('contd', contdCue(blocks[u.cue[0].block].runs.map(r => r.t).join('')), u.cue[0]);
    }
  });

  let count = 1, lastRow = 0;
  pages.forEach((p, n) => p.lines.forEach(l => { if (l.kind === 'text' && l.block <= lastReal) { lastRow = count === n + 1 ? Math.max(lastRow, l.row + 1) : l.row + 1; count = n + 1; } }));
  const minutes = lastReal < 0 ? 0 : Math.max(1, Math.round(count - 1 + lastRow / ROWS));
  return { pages, count, minutes, rows: lastReal < 0 ? 0 : (count - 1) * ROWS + lastRow, duals: both };
}

/** The pages to print: same layout, without blank lines trailing off the end. */
export const printable = (l: Layout) => l.pages.slice(0, l.count);
