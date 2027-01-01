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
  return Object.fromEntries(FIELDS.map(k => [k, m.get(k) ?? (k === 'include' ? false : '')])) as unknown as TitlePage;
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
export const peekDocId = (doc: Y.Doc) => doc.getMap('meta').get('doc') as string | undefined;
export const readScript = (doc: Y.Doc): Script => ({ blocks: readBlocks(doc), titlePage: readTitlePage(doc) });
export const load = (bytes: Uint8Array) => { const d = new Y.Doc(); Y.applyUpdate(d, bytes); return d; };
export const save = (d: Y.Doc) => Y.encodeStateAsUpdate(d);
