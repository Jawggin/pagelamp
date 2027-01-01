// A small picture beside each scene heading that has pictures tagged to it on the Board.
import type { EditorView } from 'prosemirror-view';
import type * as Y from 'yjs';
import { keepTags, picturesByLine } from '../shared/board';
import { keepCards } from '../shared/cards';
import { FRAGMENT } from '../shared/ydoc';
import { posOf } from './commands';
import { h, icon, plural } from './ui';
import { scaleOf } from './zoom';

/** Not a real button in the list of scenes, where every button is a scene. */
export const pictureMark = (n: number, place: string, open: () => void, style = '') => { const go = (e: Event) => { e.preventDefault(); e.stopPropagation(); open(); }; return h('span', { class: place, role: 'button', tabindex: '0', title: `${plural(n, 'picture')} on the Board`, 'aria-label': `Show ${plural(n, 'picture')} for this scene`, style, onmousedown: (e: Event) => e.preventDefault(), onclick: go, onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') go(e); } }, icon('picture')); };
export function scenePics(view: EditorView, doc: Y.Doc, sheet: HTMLElement, open: (line: number) => void) {
  const layer = h('div', { class: 'layer' }); sheet.append(layer); let timer = 0, drawn = '';
  function draw() {
    if (view.isDestroyed || doc.getXmlFragment(FRAGMENT).length !== view.state.doc.childCount) return;
    keepTags(doc); keepCards(doc);
    const top = sheet.getBoundingClientRect().top, z = scaleOf(sheet);
    const found = [...picturesByLine(doc)].sort((a, b) => a[0] - b[0]), marks = found.map(([line, n]) => pictureMark(n, 'scene-pic', () => open(line), `top:${Math.round(((view.nodeDOM(posOf(view.state.doc, line)) as HTMLElement).getBoundingClientRect().top - top) / z)}px`));
    const look = found.map(x => x[0]) + marks.map(x => x.outerHTML).join(); if (look !== drawn) { drawn = look; layer.replaceChildren(...marks); }
  }
  const refresh = () => { clearTimeout(timer); timer = window.setTimeout(draw, 120); };
  refresh();
  return { refresh, stop: () => clearTimeout(timer) };
}
