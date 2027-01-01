// A small picture beside each scene heading that has pictures tagged to it on the Board.
import type { EditorView } from 'prosemirror-view';
import type * as Y from 'yjs';
import { keepTags, picturesByLine } from '../shared/board';
import { FRAGMENT } from '../shared/ydoc';
import { posOf } from './commands';
import { h, icon, plural } from './ui';
import { scaleOf } from './zoom';

export const pictureMark = (n: number, place: string, style = '') => { const words = `${plural(n, 'picture')} on the Board`; return h('span', { class: place, role: 'img', title: words, 'aria-label': words, style }, icon('picture')); };
export function scenePics(view: EditorView, doc: Y.Doc, sheet: HTMLElement) {
  const layer = h('div', { class: 'layer' }); sheet.append(layer); let timer = 0, drawn = '';
  function draw() {
    if (view.isDestroyed || doc.getXmlFragment(FRAGMENT).length !== view.state.doc.childCount) return;
    keepTags(doc);
    const top = sheet.getBoundingClientRect().top, z = scaleOf(sheet);
    const marks = [...picturesByLine(doc)].map(([line, n]) => pictureMark(n, 'scene-pic', `top:${Math.round(((view.nodeDOM(posOf(view.state.doc, line)) as HTMLElement).getBoundingClientRect().top - top) / z)}px`));
    const look = marks.map(x => x.outerHTML).join(); if (look !== drawn) { drawn = look; layer.replaceChildren(...marks); }
  }
  const refresh = () => { clearTimeout(timer); timer = window.setTimeout(draw, 120); };
  refresh();
  return { refresh, stop: () => clearTimeout(timer) };
}
