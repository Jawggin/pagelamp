// Small lamps in the margin beside lines that could use a second look. They float over the page,
// stay away from the line being typed, and can be dismissed one at a time or all at once.
import { scaleOf } from './zoom';
import type { EditorView } from 'prosemirror-view';
import * as Y from 'yjs';
import { FRAGMENT } from '../shared/ydoc';
import { Hint, findHints } from '../shared/hints';
import { current, posOf } from './commands';
import { docBlocks } from './schema';
import { h, nav } from './ui';

export function hintDots(view: EditorView, doc: Y.Doc, sheet: HTMLElement, o: { on: () => boolean; muted: (kind: string) => boolean; mute: (kind: string) => void; dismissed: Set<string>; dismiss: (key: string) => void; allOff: () => void }) {
  const layer = h('div', { class: 'layer' }); sheet.append(layer);
  let drawn = '', timer = 0, card: HTMLElement | null = null;
  const close = () => { card?.remove(); card = null; };
  const away = (e: Event) => { if (card && !card.contains(e.target as Node) && !(e.target as Element).closest?.('.hint')) close(); };
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && card) { close(); view.focus(); } };
  document.addEventListener('mousedown', away, true); document.addEventListener('keydown', esc, true);
  // Remembered by the line itself, so a dismissed hint stays gone as the line moves.
  const keyOf = (x: Hint) => { const id = (doc.getXmlFragment(FRAGMENT).get(x.line) as Y.XmlElement)?._item?.id; return `${x.kind}:${id?.client}:${id?.clock}`; };
  function show(dot: HTMLElement, x: Hint) {
    close();
    card = h('div', { class: 'hint-card', role: 'dialog', 'aria-label': 'Suggestion' }, h('p', {}, x.text), h('div', { class: 'row' },
      h('button', { type: 'button', onclick: () => { o.dismiss(keyOf(x)); close(); draw(); view.focus(); } }, 'Dismiss'), h('button', { type: 'button', class: 'quiet', onclick: () => { close(); nav.lesson(x.lesson); } }, 'See the lesson'), h('button', { type: 'button', class: 'quiet soft', onclick: () => { close(); o.allOff(); view.focus(); } }, 'Turn off all hints'), h('button', { type: 'button', class: 'quiet soft', onclick: () => { close(); o.mute(x.kind); draw(); view.focus(); } }, 'Hide this kind')));
    document.body.append(card);
    const r = dot.getBoundingClientRect(); card.style.left = `${Math.max(8, Math.min(r.left, innerWidth - card.offsetWidth - 8))}px`; card.style.top = `${r.bottom + 6 + card.offsetHeight > innerHeight ? r.top - card.offsetHeight - 6 : r.bottom + 6}px`;
  }
  function draw() {
    if (view.isDestroyed) return;
    if (!o.on() || doc.getXmlFragment(FRAGMENT).length !== view.state.doc.childCount) { layer.replaceChildren(); drawn = ''; close(); return; }
    const top = sheet.getBoundingClientRect().top, z = scaleOf(sheet), here = current(view.state).index, used = new Map<number, number>();
    const dots = findHints(docBlocks(view.state.doc)).filter(x => x.line !== here && !o.muted(x.kind) && !o.dismissed.has(keyOf(x))).map(x => {
      const y = ((view.nodeDOM(posOf(view.state.doc, x.line)) as HTMLElement).getBoundingClientRect().top - top) / z, n = used.get(x.line) ?? 0; used.set(x.line, n + 1);
      const dot = h('button', { type: 'button', class: 'hint', 'data-hint': x.kind, style: `top:${y - 2}px;left:${104 - n * 24}px`, 'aria-label': `Suggestion: ${x.text}`, onmousedown: (e: Event) => e.preventDefault(), onclick: () => show(dot, x) }, '?');
      return dot;
    });
    const look = dots.map(x => x.outerHTML).join(); if (look !== drawn) { drawn = look; layer.replaceChildren(...dots); } // leave them alone mid-click
  }
  const refresh = () => { clearTimeout(timer); timer = window.setTimeout(draw, 250); };
  refresh();
  /** Lines get new names when they move; dismissed hints follow. */
  const moved = (ids: Map<string, string>) => { for (const k of [...o.dismissed]) { const [kind, ...id] = k.split(':'), to = ids.get(id.join(':')); if (to) o.dismiss(`${kind}:${to}`); } };
  return { refresh, moved, stop: () => { clearTimeout(timer); close(); document.removeEventListener('mousedown', away, true); document.removeEventListener('keydown', esc, true); } };
}
