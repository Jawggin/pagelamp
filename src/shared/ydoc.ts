// How a script lives inside a Yjs document. "script" is the text, "meta" the title page.
import * as Y from 'yjs';
import { Block, Run, Script, TitlePage, El, ELEMENTS } from './script';
import { push } from './fountain';
import { isSceneColor } from './scenecolors';

export const FRAGMENT = 'script';
const MARKS = { b: 'strong', i: 'em', u: 'underline' } as const;
const FIELDS = ['title', 'author', 'basedOn', 'contact', 'draft', 'include'] as const;

export function toElement(b: Block): Y.XmlElement {
  const e = new Y.XmlElement('line');
  e.setAttribute('el', b.el);
  if (b.el === 'scene' && isSceneColor(b.color)) e.setAttribute('color', b.color);
  if (b.el === 'character' && b.dual) e.setAttribute('dual', true as any);
  if (b.runs.length) {
    const t = new Y.XmlText();
    let at = 0;
    for (const r of b.runs) {
      const f: Record<string, object> = {};
      for (const k of ['b', 'i', 'u'] as const) if (r[k]) f[MARKS[k]] = {};
      t.insert(at, r.t, f); at += r.t.length;
    }
    e.insert(0, [t]);
  }
  return e;
}
export function newDoc(s: Script): Y.Doc {
  const doc = new Y.Doc();
  doc.transact(() => {
    writeTitlePage(doc, s.titlePage);
    docId(doc);
    doc.getXmlFragment(FRAGMENT).insert(0, (s.blocks.length ? s.blocks : [{ el: 'scene' as El, runs: [] }]).map(toElement));
  });
  return doc;
}
const TIDY = { name: 'tidy-script' };
/** Takes out anything that is not a line of script, and sets right what makes no sense. A proper script is left exactly as it is. */
export function tidyScript(doc: Y.Doc): boolean {
  const f = doc.getXmlFragment(FRAGMENT), fixes: (() => void)[] = []; let good = 0;
  f.toArray().forEach((n, i) => {
    if (!(n instanceof Y.XmlElement) || n.nodeName !== 'line') { fixes.push(() => f.delete(i, 1)); return; } good++;
    const el = n.getAttribute('el') as unknown, color = n.getAttribute('color') as unknown, dual = n.getAttribute('dual') as unknown;
    n.toArray().forEach((c, k) => { if (!(c instanceof Y.XmlText)) fixes.push(() => n.delete(n.toArray().indexOf(c as any) < 0 ? k : n.toArray().indexOf(c as any), 1)); });
    if (!ELEMENTS.includes(el as El)) fixes.push(() => n.setAttribute('el', 'action')); if (color != null && !isSceneColor(color)) fixes.push(() => n.removeAttribute('color')); if (dual != null && dual !== true) fixes.push(() => n.removeAttribute('dual'));
  });
  if (!fixes.length && good) return false; doc.transact(() => { fixes.reverse().forEach(x => x()); if (!good) f.insert(0, [toElement({ el: 'scene', runs: [] })]); }, TIDY); return true;
}
/** Keeps it that way while others write. */
export function keepTidy(doc: Y.Doc): () => void { const watch = (tr: Y.Transaction) => { if (!tr.local && tr.changed.size) tidyScript(doc); }; doc.on('afterTransaction', watch); return () => doc.off('afterTransaction', watch); }
export function readBlocks(doc: Y.Doc): Block[] {
  return doc.getXmlFragment(FRAGMENT).toArray().filter((n): n is Y.XmlElement => n instanceof Y.XmlElement).map(n => {
    const runs: Run[] = [];
    for (const t of n.toArray()) if (t instanceof Y.XmlText)
      for (const d of t.toDelta()) if (typeof d.insert === 'string') push(runs, { t: d.insert, b: !!d.attributes?.strong, i: !!d.attributes?.em, u: !!d.attributes?.underline });
    const el = n.getAttribute('el') as El;
    const color = n.getAttribute('color');
    return { el: ELEMENTS.includes(el) ? el : 'action', runs, ...(el === 'scene' && isSceneColor(color) && { color }), ...(el === 'character' && !!n.getAttribute('dual') && { dual: true }) };
  });
}
export function readTitlePage(doc: Y.Doc): TitlePage {
  const m = doc.getMap('meta');
  return Object.fromEntries(FIELDS.map(k => { const v = m.get(k); return [k, k === 'include' ? v === true : typeof v === 'string' ? v.slice(0, 5000) : '']; })) as unknown as TitlePage;
}
export function writeTitlePage(doc: Y.Doc, t: Partial<TitlePage>) {
  const m = doc.getMap('meta');
  doc.transact(() => { for (const k of FIELDS) if (t[k] !== undefined && m.get(k) !== t[k]) m.set(k, t[k]); });
}
/** Names the document itself. Every copy of it, on any computer, has the same one. */
export function docId(doc: Y.Doc): string {
  const m = doc.getMap('meta');
  if (!m.get('doc')) m.set('doc', crypto.randomUUID());
  return String(m.get('doc'));
}
export const peekDocId = (doc: Y.Doc) => { const v = doc.getMap('meta').get('doc'); return typeof v === 'string' && v ? v.slice(0, 100) : undefined; };
export const readScript = (doc: Y.Doc): Script => ({ blocks: readBlocks(doc), titlePage: readTitlePage(doc) });
export const load = (bytes: Uint8Array) => { const d = new Y.Doc(); Y.applyUpdate(d, bytes); return d; };
export const save = (d: Y.Doc) => Y.encodeStateAsUpdate(d);
