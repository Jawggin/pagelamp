// What is kept beside a script but not in it: ideas for later, and big pieces that were cut.
import { type Block, ELEMENTS, type Run, isBlank, textOf } from './script';
export interface Idea { id: string; text: string; at: number }
export interface Cut { id: string; at: number; blocks: Block[]; /** What the cards said, for each scene in it. */ about: string[] }
export const MAX_IDEAS = 500, MAX_IDEA = 2000, MAX_CUTS = 100, MAX_LINES = 3000;
const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : ''), when = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0), list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
export const cleanIdeas = (v: unknown): Idea[] => list(v).map(i => ({ id: str(i?.id, 40), text: str(i?.text, MAX_IDEA).trim(), at: when(i?.at) })).filter(i => i.id && i.text).slice(0, MAX_IDEAS);
const run = (r: any): Run => ({ t: str(r?.t, 20000), ...(r?.b && { b: true }), ...(r?.i && { i: true }), ...(r?.u && { u: true }) });
export const cleanCuts = (v: unknown): Cut[] => list(v).map(c => ({ id: str(c?.id, 40), at: when(c?.at), about: list(c?.about).map(a => str(a, 600)).slice(0, 300), blocks: list(c?.blocks).filter(b => ELEMENTS.includes(b?.el)).slice(0, MAX_LINES).map((b): Block => ({ el: b.el, runs: list(b.runs).map(run).filter(r => r.t), ...(typeof b.color === 'string' && { color: b.color.slice(0, 20) }), ...(b.dual === true && { dual: true }) })) })).filter(c => c.id && c.blocks.some(b => textOf(b).trim())).slice(0, MAX_CUTS);

/** Big enough to miss: a few lines, a long passage, or a scene with something in it. Everyday corrections are not kept. */
export function worthKeeping(blocks: Block[]): boolean {
  const said = blocks.filter(b => !isBlank(b.el, textOf(b))), letters = said.reduce((n, b) => n + textOf(b).trim().length, 0);
  return said.length >= 4 || letters >= 160 || (said.some(b => b.el === 'scene') && said.length >= 2);
}
/** Are these lines, in this order, in the script right now? Empty lines and the edges of the first and last line do not matter. */
export function isIn(script: Block[], piece: Block[]): boolean {
  const a = script.map(b => textOf(b).trim()).filter(Boolean), b = piece.map(x => textOf(x).trim()).filter(Boolean); if (!b.length) return true;
  for (let i = 0; i + b.length <= a.length; i++) { let ok = b.length === 1 ? a[i].includes(b[0]) : a[i].endsWith(b[0]) && a[i + b.length - 1].startsWith(b[b.length - 1]); for (let k = 1; ok && k < b.length - 1; k++) ok = a[i + k] === b[k]; if (ok) return true; }
  return false;
}
/** Has most of this left the script? A piece that was put back and then worked on is still there. */
export function isGone(script: Block[], piece: Block[]): boolean { const a = new Set(script.map(b => textOf(b).trim())), b = piece.map(x => textOf(x).trim()).filter(Boolean); return b.filter(t => a.has(t)).length * 2 < b.length; }
export const cutTitle = (c: Cut) => { const s = c.blocks.find(b => b.el === 'scene' && textOf(b).trim()), n = c.blocks.filter(b => b.el === 'scene').length; return s ? textOf(s).trim().toUpperCase() + (n > 1 ? ` and ${n - 1} more` : '') : ''; };
