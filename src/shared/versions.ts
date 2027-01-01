// Named drafts, and going back to one.
import * as Y from 'yjs';
import { aboutScenes, setAbout } from './cards';
import { compare } from './compare';
import { lineId, recordMoves } from './moves';
import { type Block, textOf } from './script';
import { FRAGMENT, readBlocks, toElement } from './ydoc';
export interface Version { id: string; name: string; at: number; pages: number }
export const MAX_NAME = 80, MAX_VERSIONS = 200;
/** Going back is one change, so one undo takes it back. */
export const RESTORE = { name: 'restore' };

/** Make the script read as it did in an older copy. Lines that did not change are left alone, so notes, tags and cards stay with them. */
export function goBack(doc: Y.Doc, old: Y.Doc) {
  const f = doc.getXmlFragment(FRAGMENT), now = readBlocks(doc), then = readBlocks(old); if (!then.length || f.length !== now.length) return false;
  const state = Y.encodeStateVector(doc), ops = compare(now, then), gone: { id: string; key: string; text: string }[] = [], made: { el: Y.XmlElement; key: string }[] = [], name = (b: Block) => `${b.el}|${textOf(b)}`;
  doc.transact(() => {
    for (const o of ops) if (o.kind === 'cut') gone.push({ id: lineId(f.get(o.a) as Y.XmlElement), key: name(now[o.a]), text: textOf(now[o.a]) });
    let at = 0;
    for (const o of ops) {
      if (o.kind === 'same') { const e = f.get(at) as Y.XmlElement, c = then[o.b].color; if ((e.getAttribute('color') ?? undefined) !== c) { if (c) e.setAttribute('color', c); else e.removeAttribute('color'); } at++; }
      else if (o.kind === 'change') { const e = f.get(at) as Y.XmlElement; rewrite(e, then[o.b]); at++; }
      else if (o.kind === 'cut') f.delete(at, 1);
      else { const e = toElement(then[o.b]); f.insert(at, [e]); made.push({ el: e, key: name(then[o.b]) }); at++; }
    }
    // A line that was somewhere else is the same line: what was pinned to it comes along
    const pairs = made.flatMap(m => { const i = gone.findIndex(g => g.key === m.key && g.text.trim()); return i < 0 ? [] : [{ from: gone.splice(i, 1)[0], to: lineId(m.el) }]; }); recordMoves(doc, pairs.map(p => ({ from: p.from.id, to: p.to, text: p.from.text })), state);
  }, RESTORE);
  // What the cards said then, for scenes whose card is empty now
  const has = aboutScenes(doc); aboutScenes(old).forEach((about, line) => { if (about && !has.get(line)) setAbout(doc, line, about); });
  return true;
}
function rewrite(e: Y.XmlElement, b: Block) {
  e.setAttribute('el', b.el); if (b.color) e.setAttribute('color', b.color); else e.removeAttribute('color'); if (b.dual) e.setAttribute('dual', true as any); else e.removeAttribute('dual');
  if (e.length) e.delete(0, e.length); if (!b.runs.length) return; const t = new Y.XmlText(); let at = 0; for (const r of b.runs) { t.insert(at, r.t, { ...(r.b && { strong: {} }), ...(r.i && { em: {} }), ...(r.u && { underline: {} }) }); at += r.t.length; } e.insert(0, [t]);
}
