import { Node, Schema } from 'prosemirror-model';
import type { Block, El } from '../shared/script';
import { ELEMENTS } from '../shared/script';
import { isSceneColor } from '../shared/scenecolors';

// Every line is the same node with an "el" label. Changing a line's element is then a tiny
// edit to one label, which merges cleanly when two people work on the same line.
export const schema = new Schema({
  nodes: {
    doc: { content: 'line+' },
    line: {
      content: 'text*', attrs: { el: { default: 'action' }, color: { default: null }, dual: { default: null } }, whitespace: 'pre', defining: true,
      parseDOM: [{ tag: 'p', preserveWhitespace: 'full', getAttrs: d => { const el = (d as HTMLElement).dataset.el as El, color = (d as HTMLElement).dataset.color ?? ''; return { el: ELEMENTS.includes(el) ? el : 'action', color: isSceneColor(color) ? color : null, dual: el === 'character' && (d as HTMLElement).dataset.dual ? true : null }; } }],
      toDOM: n => ['p', { 'data-el': n.attrs.el, ...(n.attrs.color ? { 'data-color': n.attrs.color } : {}), ...(n.attrs.dual ? { 'data-dual': 'yes' } : {}) }, 0],
    },
    text: {},
  },
  marks: {
    strong: { parseDOM: [{ tag: 'strong' }, { tag: 'b' }], toDOM: () => ['strong', 0] },
    em: { parseDOM: [{ tag: 'em' }, { tag: 'i' }], toDOM: () => ['em', 0] },
    underline: { parseDOM: [{ tag: 'u' }], toDOM: () => ['u', 0] },
  },
});
const blocks = new WeakMap<Node, Block>();
export function toBlock(n: Node): Block {
  const known = blocks.get(n); if (known) return known;
  const b: Block = { el: ELEMENTS.includes(n.attrs.el) ? n.attrs.el : 'action', runs: [], ...(n.attrs.color && { color: n.attrs.color }), ...(n.attrs.dual && n.attrs.el === 'character' && { dual: true }) };
  n.forEach(t => { const has = (m: string) => t.marks.some(x => x.type.name === m); b.runs.push({ t: t.text ?? '', ...(has('strong') && { b: true }), ...(has('em') && { i: true }), ...(has('underline') && { u: true }) }); });
  blocks.set(n, b);
  return b;
}
export const docBlocks = (doc: Node) => { const out: Block[] = []; doc.forEach(n => out.push(toBlock(n))); return out; };
export const fromBlock = (b: Block) => schema.node('line', { el: b.el, color: b.color ?? null, dual: b.dual || null }, b.runs.filter(r => r.t).map(r =>
  schema.text(r.t, [r.b && schema.mark('strong'), r.i && schema.mark('em'), r.u && schema.mark('underline')].filter(Boolean) as any)));
export const line = (el: El, text = '') => schema.node('line', { el }, text ? schema.text(text) : undefined);
