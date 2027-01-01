// Draws the pages worked out by shared/layout.ts around the live text.
import { Plugin, PluginKey } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import type { Node } from 'prosemirror-model';
import { DUAL, GEOMETRY, Layout, ROWS, layout } from '../shared/layout';
import { opensLeft } from '../shared/script';
import { docBlocks } from './schema';

const LINE = 16, CH = 9.6, MARGIN = 96, GAP = 28;
export const pagesKey = new PluginKey<{ layout: Layout; decos: DecorationSet; bottom: number }>('pages');

function gap(tag: 'div' | 'span', page: number, blank: number, more: boolean, contd: string[], indent: number) {
  return () => {
    const mk = (cls: string, text = '', style: Partial<CSSStyleDeclaration> = {}) => { const e = document.createElement('span'); e.className = cls; e.textContent = text; Object.assign(e.style, style); return e; };
    const el = document.createElement(tag);
    el.className = 'gap'; el.contentEditable = 'false'; el.setAttribute('aria-hidden', 'true');
    const cut = blank * LINE + MARGIN;
    el.style.height = `${cut + GAP + MARGIN + contd.length * LINE}px`;
    el.style.marginLeft = `${-indent * CH}px`;
    if (more) el.append(mk('gap-text', '(MORE)', { top: '0', left: `${GEOMETRY.character.col * CH}px` }));
    el.append(mk('gap-band', '', { top: `${cut}px`, height: `${GAP}px` }), mk('gap-number', `${page}.`, { top: `${cut + GAP + MARGIN / 2}px` }));
    contd.forEach((t, i) => el.append(mk('gap-text', t, { top: `${cut + GAP + MARGIN + i * LINE}px`, left: `${GEOMETRY.character.col * CH}px` })));
    return el;
  };
}
function build(doc: Node) {
  const l = layout(docBlocks(doc)), decos: Decoration[] = [];
  const starts: number[] = []; doc.forEach((_, p) => starts.push(p));
  const top = (i: number) => decos.push(Decoration.node(starts[i], starts[i] + doc.child(i).nodeSize, { class: 'page-top' }));
  top(0);
  doc.forEach((n, p) => { if (opensLeft(n.attrs.el, n.textContent)) decos.push(Decoration.node(p, p + n.nodeSize, { class: 'opens-left' })); });
  // The second speaker is lifted up beside the first, and keeps the space the longer of the two needs.
  for (const d of l.duals) for (let i = d.a; i < d.end; i++) {
    const right = i >= d.b, style = (i === d.b ? `margin-top:-${d.left * LINE}px;` : '') + (i === d.end - 1 && d.left > d.right ? `padding-bottom:${(d.left - d.right) * LINE}px;` : '');
    decos.push(Decoration.node(starts[i], starts[i] + doc.child(i).nodeSize, { class: right ? 'dual dual-right' : 'dual', style: `${style}margin-left:${((right ? DUAL.right : 0) + DUAL[doc.child(i).attrs.el as 'dialogue'].col) * CH}px;width:${DUAL[doc.child(i).attrs.el as 'dialogue'].width * CH}px` }));
  }
  l.pages.forEach((p, n) => {
    if (!n) return;
    const prev = l.pages[n - 1], first = p.lines.find(x => x.kind === 'text'); if (!first) return;
    const contd = p.lines.filter(x => x.kind === 'contd').map(x => x.runs[0].t), more = prev.lines.some(x => x.kind === 'more');
    const blank = ROWS - prev.used + (more ? 1 : 0), key = `${n}|${blank}|${contd.join('/')}|${more}`;
    const inside = first.from > 0;
    if (inside) decos.push(Decoration.widget(starts[first.block] + 1 + first.from, gap('span', n + 1, blank, more, contd, GEOMETRY[first.el].col), { side: -1, key: 'in' + key, ignoreSelection: true, marks: [] }));
    else { decos.push(Decoration.widget(starts[first.block], gap('div', n + 1, blank, more, contd, 0), { side: -1, key, ignoreSelection: true })); top(first.block); }
  });
  return { layout: l, decos: DecorationSet.create(doc, decos), bottom: (ROWS - l.pages[l.pages.length - 1].used) * LINE + MARGIN };
}
export const pagesPlugin = () => new Plugin({
  key: pagesKey,
  state: { init: (_, s) => build(s.doc), apply: (tr, v) => (tr.docChanged ? build(tr.doc) : v) },
  props: {
    decorations: s => pagesKey.getState(s)!.decos,
    attributes: s => ({ style: `padding-bottom:${pagesKey.getState(s)!.bottom}px` }),
  },
});
