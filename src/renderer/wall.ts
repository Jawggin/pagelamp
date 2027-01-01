// The story as a wall of cards, one for each scene. The cards are the scenes: move one and its scene moves.
import type { EditorView } from 'prosemirror-view';
import type * as Y from 'yjs';
import { lineName, pictureSize, sceneItems } from '../shared/board';
import { MAX_ABOUT, aboutScenes, promptsFor, sayLength, sceneLengths, setAbout } from '../shared/cards';
import { scenes } from '../shared/moves';
import { SCENE_COLORS } from '../shared/scenecolors';
import { charactersIn, isBlank, tidyHeading, upper } from '../shared/script';
import { FRAGMENT } from '../shared/ydoc';
import * as cmd from './commands';
import { appear, slideFrom } from './motion';
import { pagesKey } from './pages';
import { drawMap } from './storymap';
import { api, btn, h, icon, key, mac, menu, toast } from './ui';

export interface WallTools { plain: () => boolean; move: (n: number, before: number) => void; go: (line: number) => void }
interface Card { el: HTMLElement; n: number; line: number; set: (s: Scene, n: number) => void; head: HTMLInputElement; about: HTMLTextAreaElement }
interface Scene { name: string; line: number; text: string; about: string; color: string; part: string; ask: string; length: string; who: string; pic?: string }

export function wall(view: EditorView, doc: Y.Doc, id: string, o: WallTools) {
  const grid = h('ol', { class: 'wall-grid', 'aria-label': 'Scene cards' }), add = h('button', { type: 'button', class: 'scene-add', onclick: () => insert(all().length) }, '+ Add a scene');
  let mapOn = false; const map = h('div', { class: 'map-box', hidden: true }), seg = (name: string, on: boolean) => h('button', { type: 'button', role: 'tab', class: 'seg', onclick: () => setMap(on) }, name), cardsTab = seg('Cards', false), mapTab = seg('Story map', true);
  function setMap(on: boolean) { mapOn = on; for (const [t, x] of [[cardsTab, !on], [mapTab, on]] as const) { t.classList.toggle('on', x); t.setAttribute('aria-selected', String(x)); } grid.hidden = add.hidden = help.hidden = on; map.hidden = !on; draw(); }
  const help = h('p', { class: 'soft wall-help' }, `Drag a card to move its scene. ${key('Mod+Z')} undoes it. What you write under a heading is only for you and your co-writer, and never in the script.`);
  const el = h('div', { class: 'wall', hidden: true, role: 'region', 'aria-label': 'Scene cards and story map' }, h('div', { class: 'segs wall-tabs', role: 'tablist' }, cardsTab, mapTab), help, grid, add, map);
  const cards = new Map<string, Card>(), urls = new Map<string, string>(), loading = new Set<string>(); let timer = 0, gone = false, dragging = -1, settled = false;
  const ready = () => !view.isDestroyed && doc.getXmlFragment(FRAGMENT).length === view.state.doc.childCount, all = () => scenes(cmd.lines(view.state.doc).map(l => l.el));

  let stale = ''; const docLines = () => cmd.lines(view.state.doc).map((l, i) => ({ ...l, color: view.state.doc.child(i).attrs.color ?? '' }));
  function read(): Scene[] {
    const lines = cmd.lines(view.state.doc), parts = all(), about = aboutScenes(doc), asked = promptsFor(doc), long = sceneLengths(pagesKey.getState(view.state)!.layout, parts.map(p => p[0]));
    return parts.map(([line, n], i) => { const who = charactersIn(lines.slice(line, line + n)); return { name: lineName(doc, line), line, text: lines[line].text, about: about.get(line) ?? '', color: view.state.doc.child(line).attrs.color ?? '', part: asked.get(line)?.part ?? '', ask: asked.get(line)?.ask ?? '', length: lines.slice(line, line + n).every(l => isBlank(l.el, l.text)) ? '' : sayLength(long[i]), who: who.slice(0, 3).join(', ') + (who.length > 3 ? ` +${who.length - 3}` : ''), pic: sceneItems(doc, line)[0]?.pic }; });
  }
  async function load(pic: string) {
    if (loading.has(pic)) return; loading.add(pic); const b = await api.picture(id, pic).catch(() => null); loading.delete(pic); if (gone || !b || !pictureSize(b)) return;
    urls.set(pic, URL.createObjectURL(new Blob([b as BlobPart], { type: 'image/webp' }))); draw();
  }
  function draw() {
    if (el.hidden || gone || !ready()) return;
    if (mapOn) { const look = JSON.stringify(docLines()); if (stale !== look) { stale = look; map.replaceChildren(drawMap(docLines(), o.go)); } return; }
    const now = read(), was = new Map([...cards].map(([k, c]) => [k, [c.el.offsetLeft, c.el.offsetTop, c.head.value, c.el] as const])), held = document.activeElement, spare = new Map<string, readonly [number, number, string, HTMLElement]>();
    for (const [k, c] of cards) if (!now.some(s => s.name === k)) { spare.set(upper(c.head.value.trim()), was.get(k)!); c.el.remove(); cards.delete(k); }
    now.forEach((s, n) => {
      let c = cards.get(s.name); const isNew = !c; if (!c) { c = make(); cards.set(s.name, c); }
      if (grid.children[n] !== c.el) grid.insertBefore(c.el, grid.children[n] ?? null); c.set(s, n);
      if (isNew && settled && !spare.has(upper(s.text.trim()))) appear(c.el);
    });
    if (settled) now.forEach(s => { const c = cards.get(s.name)!, from = was.get(s.name) ?? spare.get(upper(s.text.trim())); if (from) slideFrom(c.el, from[0] - c.el.offsetLeft, from[1] - c.el.offsetTop); });
    settled = true; if (held instanceof HTMLElement && held !== document.activeElement && grid.contains(held)) held.focus({ preventScroll: true });
  }
  const refresh = () => { clearTimeout(timer); timer = window.setTimeout(draw, 60); };

  function make(): Card {
    let me: Scene, saving = 0;
    const no = h('span', { class: 'card-no' }), part = h('span', { class: 'card-part' }), dot = h('button', { type: 'button', class: 'card-dot', 'aria-label': 'Color', title: 'Color', onclick: () => colors(dot, card.line) }), size = h('span', { class: 'soft' }), who = h('span', { class: 'card-who soft' }), pic = h('img', { class: 'card-pic', alt: '', draggable: 'false', hidden: true });
    const head = h('input', { type: 'text', class: 'card-head', placeholder: 'int. where night', 'aria-label': 'Scene heading', spellcheck: 'false', maxlength: 200, onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); about.focus(); } if (e.key === 'Escape') { head.value = me.text; el2.focus(); } }, onblur: () => rename() });
    const about = h('textarea', { class: 'card-about', rows: 3, maxlength: MAX_ABOUT, placeholder: 'What happens here?', 'aria-label': 'What happens in this scene', oninput: () => { clearTimeout(saving); saving = window.setTimeout(keep, 350); }, onblur: () => keep(), onkeydown: (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); el2.focus(); } } });
    const keep = () => { clearTimeout(saving); if (gone || !ready() || !el2.isConnected) return; if (about.value !== me.about) { setAbout(doc, card.line, about.value); me = { ...me, about: about.value }; } };
    const rename = () => { if (gone || !ready() || !el2.isConnected || head.value === me.text) return; const t = head.value.trim(); cmd.step(view.state); cmd.setLineText(view, card.line, t && o.plain() ? tidyHeading(t) : t); cmd.step(view.state); };
    const el2: HTMLLIElement = h('li', { class: 'scene-card', tabindex: '0',
      // Text in a card can be selected with the mouse, so only its empty parts pick it up
      onmousedown: (e: MouseEvent) => { el2.draggable = !(e.target as Element).closest('input, textarea, button'); },
      ondragstart: (e: DragEvent) => { dragging = card.n; el2.classList.add('dragging'); e.dataTransfer!.effectAllowed = 'move'; e.dataTransfer!.setData('text/x-scene', String(card.n)); }, ondragend: () => { dragging = -1; clear(); el2.classList.remove('dragging'); refresh(); },
      ondragover: (e: DragEvent) => { if (dragging < 0) return; e.preventDefault(); clear(); el2.classList.add(after(e) ? 'drop-after' : 'drop-before'); }, ondrop: (e: DragEvent) => { if (dragging < 0) return; e.preventDefault(); const from = dragging, to = card.n + (after(e) ? 1 : 0); dragging = -1; clear(); o.move(from, to); draw(); },
      ondblclick: (e: MouseEvent) => { if (!(e.target as Element).closest('input, textarea, button')) o.go(card.line); },
      onkeydown: (e: KeyboardEvent) => { if (e.target !== el2) return; if (e.key === 'Enter') { e.preventDefault(); o.go(card.line); return; } const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]; if (!by) return; e.preventDefault(); const to = card.n + by; if (to < 0 || to >= cards.size) return; if (e.altKey) { o.move(card.n, by > 0 ? to + 1 : to); draw(); } (grid.children[to] as HTMLElement).focus(); } },
      pic, part, h('div', { class: 'card-top' }, no, head, dot), about, h('div', { class: 'card-foot' }, size, who, h('span', { class: 'fill' }), btn('Open', 'Go to this scene on the page', () => o.go(card.line), { class: 'quiet' }), btn(icon('more'), 'More for this scene', e => more(e.currentTarget as HTMLElement, card.n), { class: 'quiet' })));
    const after = (e: DragEvent) => { const r = el2.getBoundingClientRect(); return e.clientX > r.left + r.width / 2; };
    const card: Card = { el: el2, n: 0, line: 0, head, about, set(s, n) {
      const first = !me; card.n = n; card.line = s.line; if (document.activeElement !== head || first) head.value = upper(s.text); if (document.activeElement !== about || first) about.value = s.about;
      me = { ...s, text: document.activeElement === head && !first ? me.text : upper(s.text), about: document.activeElement === about && !first ? me.about : s.about };
      const put = (e: HTMLElement, t: string) => { if (e.textContent !== t) e.textContent = t; }; put(no, String(n + 1)); put(size, s.length); put(part, s.part); part.hidden = !s.part; about.placeholder = s.ask || 'What happens here?'; about.title = s.about && s.ask ? s.ask : ''; put(who, s.who); el2.setAttribute('aria-label', `Scene ${n + 1}, ${upper(s.text) || s.part || 'New scene'}`);
      if (s.color) { el2.dataset.color = dot.dataset.color = s.color; } else { delete el2.dataset.color; delete dot.dataset.color; }
      const url = s.pic && urls.get(s.pic); pic.hidden = !url; if (url && pic.src !== url) pic.src = url; else if (s.pic && !url) load(s.pic);
    } };
    return card;
  }
  const clear = () => grid.querySelectorAll('.drop-before, .drop-after').forEach(x => x.classList.remove('drop-before', 'drop-after'));
  function colors(at: HTMLElement, line: number) {
    const now = view.state.doc.child(line).attrs.color ?? '', set = (c: string | null) => { cmd.step(view.state); cmd.setLineColor(view, line, c); cmd.step(view.state); }, chip = (c: string, name: string) => h('span', {}, h('span', { class: 'swatch' + (c ? '' : ' none'), 'data-color': c || undefined }), name);
    menu(at, [...SCENE_COLORS.map(c => ({ label: chip(c.id, c.name), checked: now === c.id, do: () => set(c.id) })), { label: chip('', 'None'), checked: !now, do: () => set(null) }]);
  }
  /** A new scene before number `n`, or at the end. */
  function insert(n: number) {
    if (!ready()) return; const parts = all(), at = parts[n]?.[0] ?? view.state.doc.childCount; cmd.step(view.state); cmd.insertScene(view, at); cmd.step(view.state); draw();
    const c = [...cards.values()].find(x => x.n === n); c?.el.scrollIntoView({ block: 'nearest' }); c?.head.focus();
  }
  function more(at: HTMLElement, n: number) {
    menu(at, [{ label: 'Open on the page', do: () => o.go(all()[n][0]) }, { label: 'Add a scene after this', do: () => insert(n + 1) }, null,
      { label: 'Move earlier', hint: mac ? '⌥←' : 'Alt+←', do: () => { if (n) { o.move(n, n - 1); draw(); } } }, { label: 'Move later', hint: mac ? '⌥→' : 'Alt+→', do: () => { if (n + 1 < cards.size) { o.move(n, n + 2); draw(); } } }, null,
      { label: 'Delete scene', danger: true, do: () => { const s = all()[n]; if (!s) return; cmd.step(view.state); cmd.deleteLines(view, s[0], s[1]); cmd.step(view.state); draw(); toast(`Scene ${n + 1} is gone, with everything in it. ${key('Mod+Z')} brings it back.`); } }]);
  }
  setMap(false);
  return {
    el, refresh, get on() { return !el.hidden; },
    /** Switch between the cards and the map. */
    setMap, get mapOn() { return mapOn; },
    show(on: boolean, line = 0) {
      if (!on) (document.activeElement instanceof HTMLElement && el.contains(document.activeElement)) && document.activeElement.blur();
      el.hidden = !on; if (!on) return; settled = false; draw(); const n = Math.max(0, all().findLastIndex(s => s[0] <= line)), c = grid.children[n] as HTMLElement | undefined; c?.scrollIntoView({ block: 'nearest' }); c?.focus({ preventScroll: true });
    },
    /** Ready to answer the first question. */
    begin() { [...cards.values()].find(c => c.n === 0)?.about.focus(); },
    stop() { if (el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur(); gone = true; clearTimeout(timer); urls.forEach(u => URL.revokeObjectURL(u)); },
  };
}
