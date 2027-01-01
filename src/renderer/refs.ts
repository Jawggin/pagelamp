// The pictures tagged to one scene, beside the page while you write. It stays with that scene wherever it goes.
import type * as Y from 'yjs';
import { lineFinder, lineName, listScenes, pictureSize, sceneItems } from '../shared/board';
import { upper } from '../shared/script';
import { glide } from './motion';
import { api, btn, h, icon, nav, plural } from './ui';

export function sceneRefs(doc: Y.Doc, id: string, o: { paper: () => HTMLElement | null; opened: () => void; back: () => void }) {
  const title = h('h2', {}), where = h('p', { class: 'refs-scene' }), list = h('div', { class: 'refs-list' });
  const panel = h('aside', { class: 'notes refs', hidden: true, 'aria-label': 'Scene pictures', onkeydown: (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); close(); o.back(); } } },
    h('div', { class: 'refs-top' }, title, btn(icon('close'), 'Close', () => { close(); o.back(); }, { class: 'quiet tip-left' })), where, list);
  const urls = new Map<string, string>(), loading = new Set<string>(); let names: string[] = [], drawn = '', gone = false;

  async function load(name: string) {
    if (urls.has(name) || loading.has(name)) return; loading.add(name);
    const b = await api.picture(id, name).catch(() => null); loading.delete(name); if (gone || !b || !pictureSize(b)) return;
    urls.set(name, URL.createObjectURL(new Blob([b as BlobPart], { type: 'image/webp' }))); draw();
  }
  function enlarge(url: string) {
    const d = h('dialog', { class: 'viewer', 'aria-label': 'Picture', onclick: () => d.close(), onclose: () => d.remove() }, h('img', { src: url, alt: '' }), h('button', { type: 'button', class: 'quiet', autofocus: true }, 'Close'));
    document.body.append(d); d.showModal();
  }
  function draw() {
    if (panel.hidden || gone) return;
    const line = lineFinder(doc)(names), scenes = listScenes(doc), n = scenes.findIndex(s => s.line === line), items = n < 0 ? [] : sceneItems(doc, line);
    if (!items.length) { close(); return; } // the scene went, or its last picture did
    const now = lineName(doc, line); if (names[0] !== now) names = [now, ...names.filter(x => x !== now)].slice(0, 12);
    const look = JSON.stringify([n, scenes[n].text, items.map(i => [i.id, i.w, i.h, urls.has(i.pic!)])]); if (look === drawn) return; drawn = look;
    title.textContent = plural(items.length, 'picture'); where.textContent = `${n + 1}  ${upper(scenes[n].text) || 'New scene'}`;
    list.replaceChildren(...items.map(i => {
      const url = urls.get(i.pic!); if (!url) load(i.pic!);
      return h('figure', { class: 'ref', 'data-id': i.id }, url ? h('button', { type: 'button', class: 'ref-open', 'aria-label': 'See it bigger', onmousedown: (e: Event) => e.preventDefault(), onclick: () => enlarge(url) }, h('img', { src: url, alt: '', draggable: 'false', style: `aspect-ratio:${i.w}/${i.h}` })) : h('div', { class: 'ref-wait', style: `aspect-ratio:${i.w}/${i.h}` }, 'This picture has not arrived yet'),
        btn('Show on the Board', '', () => nav.board(i.id), { class: 'quiet soft' }));
    }));
  }
  function close() { if (panel.hidden) return; glide(o.paper(), () => { panel.hidden = true; }); names = []; drawn = ''; }
  return {
    panel, close, refresh: draw,
    /** Open it for the scene headed by this line, or close it if it is already showing that one. */
    toggle(line: number) {
      if (!panel.hidden && lineFinder(doc)(names) === line) { close(); return; }
      names = [lineName(doc, line)]; drawn = ''; o.opened(); if (panel.hidden) glide(o.paper(), () => { panel.hidden = false; }); draw(); panel.scrollTop = 0;
    },
    stop() { gone = true; urls.forEach(u => URL.revokeObjectURL(u)); },
  };
}
