// The Board tab: pictures and notes to drag around, beside the script they belong to.
import * as Y from 'yjs';
import { BOARD, BOARD_EDIT, type Item, MAX_ITEMS, MAX_PICTURE, MAX_TEXT, REACH, addItems, changeItem, listScenes, pictureName, pictureSize, readBoard, removeItem, tagScene, taggedLines } from '../shared/board';
import { appear, slideFrom } from './motion';
import { upper } from '../shared/script';
import { FRAGMENT, readTitlePage, save } from '../shared/ydoc';
import { api, attempt, btn, h, key, menu, toast } from './ui';

const LONG = 1600, WIDE = 280, GAP = 20, ROOM = 600, STEPS = [.25, .5, .75, 1, 1.25, 1.5, 2];
/** Any picture becomes a WebP of a sensible size. Redrawing it also drops hidden details such as where a photo was taken. */
export async function prepare(f: File): Promise<{ bytes: Uint8Array; w: number; h: number }> {
  if (f.size > 100e6) throw new Error(`“${f.name}” is too big.`);
  let pic = await createImageBitmap(f).catch(() => null);
  if (!pic) { const b = await api.convertPicture(f).catch(() => null); if (b) pic = await createImageBitmap(new Blob([b as BlobPart])).catch(() => null); }
  if (!pic) throw new Error(`“${f.name || 'That'}” is not a picture that can be opened here. Try a JPEG or PNG.`);
  const s = Math.min(1, LONG / Math.max(pic.width, pic.height)), c = h('canvas', { width: Math.max(1, Math.round(pic.width * s)), height: Math.max(1, Math.round(pic.height * s)) });
  const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.drawImage(pic, 0, 0, c.width, c.height); pic.close();
  for (const q of [.86, .7, .5]) {
    const blob = await new Promise<Blob | null>(r => c.toBlob(r, 'image/webp', q)), bytes = blob && new Uint8Array(await blob.arrayBuffer());
    if (bytes && bytes.length <= MAX_PICTURE && pictureSize(bytes)) return { bytes, w: c.width, h: c.height };
  }
  throw new Error('That picture could not be added.');
}

export async function saveBoard(doc: Y.Doc, id: string) {
  if (!readBoard(doc).length) { toast('There is nothing on the Board yet.'); return; }
  const f = await attempt(() => api.exportBoard(readTitlePage(doc).title, save(doc), id)); if (f) toast(`Exported to ${f.split(/[\\/]/).pop()}`);
}
export interface Board { el: HTMLElement; show(on: boolean): void; reveal(item: string): void; menu(c: string): boolean; arrived(): void; stop(): void }
export function board(doc: Y.Doc, id: string): Board {
  const map = doc.getMap(BOARD), undo = new Y.UndoManager(map, { trackedOrigins: new Set([BOARD_EDIT]), captureTimeout: 0 });
  const surface = h('div', { class: 'board-surface' }), paper = h('div', { class: 'board-paper' }, surface), scroller = h('div', { class: 'board-scroller', tabindex: '-1' }, paper);
  const nodes = new Map<string, HTMLElement>(), urls = new Map<string, string>(), loading = new Set<string>();
  let items: Item[] = [], chosen = '', z = 1, shown = false, held = '', editing = '', gone = false, settled = false;
  const find = (i: string) => items.find(x => x.id === i);

  // ---------- drawing ----------
  async function load(name: string) {
    if (urls.has(name) || loading.has(name)) return; loading.add(name);
    const b = await api.picture(id, name).catch(() => null); loading.delete(name); if (gone || !b || !pictureSize(b)) return;
    urls.set(name, URL.createObjectURL(new Blob([b as BlobPart], { type: 'image/webp' }))); draw();
  }
  const place = (el: HTMLElement, i: Pick<Item, 'x' | 'y' | 'w' | 'h'>) => { el.style.left = `${i.x}px`; el.style.top = `${i.y}px`; el.style.width = `${i.w}px`; el.style.height = `${i.h}px`; };
  const size = () => {
    const w = Math.max(scroller.clientWidth / z, ...items.map(i => i.x + i.w + ROOM)), t = Math.max(scroller.clientHeight / z, ...items.map(i => i.y + i.h + ROOM));
    surface.style.width = `${w}px`; surface.style.height = `${t}px`; surface.style.transform = z === 1 ? '' : `scale(${z})`; paper.style.width = `${w * z}px`; paper.style.height = `${t * z}px`;
  };
  function draw() {
    if (!shown || gone) return;
    items = readBoard(doc); const here = new Set(items.map(i => i.id)), tags = taggedLines(doc), scenes = new Map(listScenes(doc).map((s, n) => [s.line, `${n + 1}  ${upper(s.text) || 'New scene'}`]));
    for (const [n, el] of nodes) if (!here.has(n)) { el.remove(); nodes.delete(n); if (chosen === n) chosen = ''; if (held === n) held = ''; if (editing === n) editing = ''; }
    items.forEach((i, n) => {
      let el = nodes.get(i.id); const isNew = !el; if (!el) { el = make(i); nodes.set(i.id, el); surface.append(el); }
      const x = el.offsetLeft, y = el.offsetTop; if (held !== i.id) place(el, i);
      if (isNew) { if (settled) appear(el); } else if (held !== i.id) slideFrom(el, x - i.x, y - i.y); // undone, or moved by a co-writer
      el.style.zIndex = String(n + 1); el.classList.toggle('chosen', chosen === i.id);
      if (i.kind === 'picture') {
        const tag = el.querySelector('.board-tag') as HTMLElement, line = tags.get(i.id), words = line === undefined ? 'Tag a scene' : scenes.get(line)!; el.classList.toggle('tagged', line !== undefined);
        if (tag.textContent !== words) { tag.textContent = words; tag.setAttribute('aria-label', line === undefined ? words : `Scene ${words}. Change`); }
        const img = el.querySelector('img')!, url = urls.get(i.pic!); el.classList.toggle('waiting', !url);
        if (url) { if (img.src !== url) img.src = url; } else load(i.pic!);
      } else if (editing !== i.id) { const t = el.querySelector('textarea')!; if (t.value !== i.text) t.value = i.text!; }
    });
    settled = true; empty.hidden = items.length > 0; size();
  }
  function choose(n: string) { chosen = n; nodes.forEach((el, k) => el.classList.toggle('chosen', k === n)); }
  function make(i: Item): HTMLElement {
    const grip = h('div', { class: 'board-grip', 'aria-hidden': 'true', onpointerdown: (e: PointerEvent) => { e.stopPropagation(); drag(e, i.id, true); } });
    const bin = btn('×', 'Remove', () => remove(i.id), { class: 'board-remove', onpointerdown: (e: Event) => e.stopPropagation() });
    const inside = i.kind === 'picture' ? [h('img', { alt: '', draggable: 'false' }), h('span', { class: 'board-wait' }, 'This picture has not arrived yet'), h('button', { type: 'button', class: 'board-tag', onpointerdown: (e: Event) => e.stopPropagation(), ondblclick: (e: Event) => e.stopPropagation(), onkeydown: (e: Event) => e.stopPropagation(), onclick: (e: MouseEvent) => tagMenu(e.currentTarget as HTMLElement, i.id) }, 'Tag a scene')] : [noteBox(i.id)];
    return h('div', { class: `board-item board-${i.kind}`, tabindex: '0', role: 'group', 'aria-label': i.kind === 'picture' ? 'Picture' : 'Note', 'data-id': i.id,
      onfocus: () => choose(i.id), onpointerdown: (e: PointerEvent) => drag(e, i.id, false), ondblclick: () => { if (i.kind === 'note') write(i.id); }, onkeydown: (e: KeyboardEvent) => keys(e, i.id) }, inside, grip, bin);
  }
  function tagMenu(at: HTMLElement, n: string) {
    choose(n); const now = taggedLines(doc).get(n), all = listScenes(doc); if (!all.length) { toast('This script has no scenes yet.'); return; }
    menu(at, [...all.map((s, k) => ({ label: `${k + 1}  ${upper(s.text) || 'New scene'}`, checked: s.line === now, do: () => tagScene(doc, n, s.line) })), ...(now === undefined ? [] : [null, { label: 'No scene', do: () => tagScene(doc, n, null) }])]);
  }
  function noteBox(n: string) {
    let timer = 0; const keep = () => { clearTimeout(timer); if (!gone && find(n)) changeItem(doc, n, { text: t.value.slice(0, MAX_TEXT) }); };
    const t = h('textarea', { readOnly: true, tabindex: '-1', maxlength: MAX_TEXT, placeholder: 'Write a note', 'aria-label': 'Note', spellcheck: true,
      oninput: () => { clearTimeout(timer); timer = window.setTimeout(keep, 400); }, onblur: () => { if (editing !== n) return; keep(); undo.stopCapturing(); editing = ''; t.readOnly = true; draw(); },
      onkeydown: (e: KeyboardEvent) => { if (editing !== n) return; e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); t.blur(); nodes.get(n)?.focus({ preventScroll: true }); } } });
    return t;
  }
  function write(n: string) { const t = nodes.get(n)?.querySelector('textarea'); if (!t) return; editing = n; t.readOnly = false; t.focus({ preventScroll: true }); t.setSelectionRange(t.value.length, t.value.length); }
  const leaveNote = () => { if (editing) (document.activeElement as HTMLElement | null)?.blur(); };

  // ---------- moving things ----------
  function drag(e: PointerEvent, n: string, sizing: boolean) {
    if (e.button || editing === n) return;
    e.preventDefault(); e.stopPropagation(); leaveNote();
    const el = nodes.get(n)!, was = find(n); if (!was) return; el.focus({ preventScroll: true }); choose(n);
    const x = e.clientX, y = e.clientY, sl = scroller.scrollLeft, st = scroller.scrollTop; let now = { x: was.x, y: was.y, w: was.w, h: was.h }, moved = false;
    const move = (m: PointerEvent) => {
      const dx = (m.clientX - x + scroller.scrollLeft - sl) / z, dy = (m.clientY - y + scroller.scrollTop - st) / z; if (!moved && Math.hypot(dx * z, dy * z) < 4) return;
      if (!moved) el.classList.add('lifted'); moved = true; held = n;
      if (!sizing) now = { ...now, x: Math.min(REACH, Math.max(0, Math.round(was.x + dx))), y: Math.min(REACH, Math.max(0, Math.round(was.y + dy))) };
      else if (was.kind === 'picture') { const s = Math.min(3000 / Math.max(was.w, was.h), Math.max(60 / Math.min(was.w, was.h), (was.w + dx) / was.w, (was.h + dy) / was.h)); now = { ...now, w: Math.round(was.w * s), h: Math.round(was.h * s) }; }
      else now = { ...now, w: Math.min(3000, Math.max(120, Math.round(was.w + dx))), h: Math.min(3000, Math.max(60, Math.round(was.h + dy))) };
      place(el, now);
    };
    const end = (ok: boolean) => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', off); held = ''; el.classList.remove('lifted');
      if (ok && moved && find(n)) { const top = items.at(-1)!; changeItem(doc, n, { ...now, ...(top.id !== n && !sizing && { z: top.z + 1 }) }); }
      draw();
    };
    const up = () => end(true), off = () => end(false);
    el.setPointerCapture(e.pointerId); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', off);
  }
  function remove(n: string) { removeItem(doc, n); toast(`Removed. ${key('Mod+Z')} brings it back.`); scroller.focus({ preventScroll: true }); }
  function keys(e: KeyboardEvent, n: string) {
    const i = find(n); if (!i || editing === n || e.metaKey || e.ctrlKey) return;
    const by = e.shiftKey ? 50 : 10, to: Record<string, [number, number]> = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] };
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(n); }
    else if (e.key === 'Enter' && i.kind === 'note') { e.preventDefault(); write(n); }
    else if (e.key === 'Escape') scroller.focus({ preventScroll: true });
    else if (to[e.key]) { e.preventDefault(); changeItem(doc, n, { x: Math.min(REACH, Math.max(0, i.x + to[e.key][0])), y: Math.min(REACH, Math.max(0, i.y + to[e.key][1])) }); }
  }
  // The empty part of the board can be dragged to look around
  scroller.onpointerdown = e => {
    if (e.button || (e.target !== surface && e.target !== paper)) return;
    e.preventDefault(); leaveNote(); choose(''); scroller.focus({ preventScroll: true }); const x = e.clientX + scroller.scrollLeft, y = e.clientY + scroller.scrollTop;
    scroller.setPointerCapture(e.pointerId); scroller.onpointermove = m => { scroller.scrollLeft = x - m.clientX; scroller.scrollTop = y - m.clientY; }; scroller.onpointerup = scroller.onpointercancel = () => { scroller.onpointermove = null; };
  };

  // ---------- adding things ----------
  const spot = (e?: { clientX: number; clientY: number }) => { const r = surface.getBoundingClientRect(), s = scroller.getBoundingClientRect(); return { x: Math.max(0, Math.round(((e?.clientX ?? s.left + s.width / 2) - r.left) / z)), y: Math.max(0, Math.round(((e?.clientY ?? s.top + s.height / 2) - r.top) / z)) }; };
  /** Somewhere in view that is not on top of anything, or a fresh row underneath. */
  const free = (w: number, t: number) => {
    const r = surface.getBoundingClientRect(), s = scroller.getBoundingClientRect(), x0 = Math.max(GAP, (s.left - r.left) / z + GAP), y0 = Math.max(GAP, (s.top - r.top) / z + GAP), right = Math.max(x0 + w, x0 + s.width / z - 2 * GAP);
    for (let y = y0; y < y0 + s.height / z - t; y += 40) for (let x = x0; x + w <= right; x += 40) if (!items.some(i => x < i.x + i.w + GAP && x + w + GAP > i.x && y < i.y + i.h + GAP && y + t + GAP > i.y)) return { x: Math.round(x), y: Math.round(y) };
    return { x: Math.round(x0), y: Math.round(Math.max(y0, ...items.map(i => i.y + i.h + GAP))) };
  };
  const full = (n = 1) => { if (readBoard(doc).length + n <= MAX_ITEMS) return false; toast(`A board holds up to ${MAX_ITEMS} things.`, true); return true; };
  let adding: Promise<unknown> = Promise.resolve();
  function addFiles(files: File[], e?: { clientX: number; clientY: number }) {
    if (!files.length || full(files.length)) return; const at = e && spot(e);
    adding = adding.then(async () => {
      let n = 0; if (files.length > 1) toast(`Adding ${files.length} pictures…`);
      for (const f of files) await attempt(async () => {
        const p = await prepare(f), name = await pictureName(p.bytes); await api.keepPicture(id, name, p.bytes); if (gone) return;
        const s = Math.min(1, WIDE / p.w, 420 / p.h), w = Math.max(60, Math.round(p.w * s)), t = Math.max(40, Math.round(p.h * s));
        items = readBoard(doc); const where = at ? { x: at.x + (n % 3) * (WIDE + GAP), y: at.y + Math.floor(n / 3) * (WIDE + GAP) } : free(w, t);
        const [made] = addItems(doc, [{ kind: 'picture', pic: name, ...where, w, h: t }]); n++; choose(made); reveal(made);
      });
    });
  }
  function addNote(text = '') {
    if (full()) return; const at = free(220, 140), [n] = addItems(doc, [{ kind: 'note', text: text.slice(0, MAX_TEXT), ...at, w: 220, h: 140 }]);
    draw(); reveal(n); if (text) nodes.get(n)?.focus({ preventScroll: true }); else write(n);
  }
  const reveal = (n: string) => { draw(); nodes.get(n)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); };
  const picker = h('input', { type: 'file', multiple: true, accept: 'image/*,.heic,.heif', hidden: true, 'aria-label': 'Pictures', onchange: () => { addFiles([...picker.files!]); picker.value = ''; } });
  const onPaste = (e: ClipboardEvent) => {
    if (!shown || editing || document.querySelector('dialog[open]')) return; e.preventDefault();
    const files = [...(e.clipboardData?.files ?? [])].filter(f => f.type.startsWith('image/') || /\.(hei[cf]|tiff?)$/i.test(f.name)), text = e.clipboardData?.getData('text/plain').trim();
    if (files.length) addFiles(files); else if (text) addNote(text); else toast('There is no picture or text to paste.');
  };
  const isDrop = (e: DragEvent) => shown && !!e.dataTransfer && [...e.dataTransfer.types].some(t => t === 'Files' || t === 'text/uri-list');

  // ---------- size ----------
  function zoom(to: number, e?: { clientX: number; clientY: number }) {
    to = Math.min(2, Math.max(.25, Math.round(to * 100) / 100)); if (to === z) return;
    const s = scroller.getBoundingClientRect(), x = e?.clientX ?? s.left + s.width / 2, y = e?.clientY ?? s.top + s.height / 2, px = (x - s.left + scroller.scrollLeft) / z, py = (y - s.top + scroller.scrollTop) / z;
    z = to; size(); scroller.scrollLeft = px * z - (x - s.left); scroller.scrollTop = py * z - (y - s.top); now.textContent = `${Math.round(z * 100)}%`; now.setAttribute('aria-label', `Board size, ${now.textContent}`);
  }
  function fit() {
    if (!items.length) { zoom(1); return; }
    const l = Math.min(...items.map(i => i.x)), t = Math.min(...items.map(i => i.y)), r = Math.max(...items.map(i => i.x + i.w)), b = Math.max(...items.map(i => i.y + i.h));
    zoom(Math.min(1, Math.floor(Math.min(scroller.clientWidth / (r - l + 2 * GAP), scroller.clientHeight / (b - t + 2 * GAP)) * 100) / 100)); scroller.scrollLeft = (l - GAP) * z; scroller.scrollTop = (t - GAP) * z;
  }
  const step = (by: number) => zoom(by > 0 ? STEPS.find(s => s > z + .001) ?? 2 : [...STEPS].reverse().find(s => s < z - .001) ?? .25);
  const now = h('button', { type: 'button', class: 'quiet zoom-now', 'aria-label': 'Board size, 100%', onclick: () => menu(now, [{ label: 'Show everything', do: fit }, null, ...[.25, .5, 1, 1.5, 2].map(n => ({ label: `${n * 100}%`, checked: z === n, do: () => zoom(n) }))]) }, '100%');
  let raw = 1;
  scroller.addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); if (Math.round(raw * 100) !== Math.round(z * 100)) raw = z; raw = Math.min(2, Math.max(.25, raw * Math.exp(-Math.max(-25, Math.min(25, e.deltaY)) / 100))); zoom(raw, e); }, { passive: false });

  const choosePictures = () => picker.click();
  const empty = h('div', { class: 'board-empty' }, h('h2', {}, 'A place for the look of your script'), h('p', {}, 'Drop in pictures of places, faces, clothes, light and color. Copy and paste works too.'), h('button', { type: 'button', class: 'primary big', onclick: choosePictures }, 'Add pictures'), h('p', { class: 'note' }, 'The board stays with this script. It is never part of the script itself.'));
  const el = h('div', { class: 'board', role: 'main', 'aria-label': 'Board',
    ondragover: (e: DragEvent) => { if (!isDrop(e)) return; e.preventDefault(); e.dataTransfer!.dropEffect = 'copy'; el.classList.add('dropping'); }, ondragleave: (e: DragEvent) => { if (!el.contains(e.relatedTarget as Node)) el.classList.remove('dropping'); },
    ondrop: (e: DragEvent) => { el.classList.remove('dropping'); if (!isDrop(e)) return; e.preventDefault(); const f = [...e.dataTransfer!.files]; if (f.length) addFiles(f, e); else toast('That only dropped a link. Copy the picture itself and paste it here.', true); } },
    h('h1', { class: 'hidden-text' }, 'Board'), h('div', { class: 'bar', role: 'toolbar', 'aria-label': 'Board' }, h('button', { type: 'button', onclick: choosePictures }, 'Add pictures'), h('button', { type: 'button', onclick: () => addNote() }, 'Add note'), h('span', { class: 'fill' }), btn('Export PDF', 'The whole Board on one sheet, to send or print', () => { leaveNote(); saveBoard(doc, id); }, { class: 'quiet' }),
      btn('Undo', '', () => undo.undo(), { class: 'quiet' }), btn('Redo', '', () => undo.redo(), { class: 'quiet' }), h('div', { class: 'zoom', role: 'group', 'aria-label': 'Board size' }, btn('−', 'Smaller', () => step(-1), { class: 'quiet' }), now, btn('+', 'Bigger', () => step(1), { class: 'quiet' }))),
    h('div', { class: 'board-body' }, scroller, empty), picker);
  const changed = () => draw(), resized = new ResizeObserver(() => { if (shown) size(); });
  const script = doc.getXmlFragment(FRAGMENT); script.observeDeep(changed); // a co-writer may rename or move a scene meanwhile
  map.observeDeep(changed); document.addEventListener('paste', onPaste); resized.observe(scroller);
  return {
    el, arrived: draw, reveal(n) { if (!find(n)) return; reveal(n); nodes.get(n)?.focus({ preventScroll: true }); },
    show(on) { if (!on) leaveNote(); shown = on; if (on) { draw(); scroller.focus({ preventScroll: true }); } },
    menu(c) {
      if (document.querySelector('dialog[open]')) return true;
      switch (c) {
        case 'export-board': leaveNote(); saveBoard(doc, id); return true;
        case 'undo': if (editing) document.execCommand('undo'); else undo.undo(); return true;
        case 'redo': if (editing) document.execCommand('redo'); else undo.redo(); return true;
        case 'zoom-in': step(1); return true; case 'zoom-out': step(-1); return true; case 'zoom-reset': zoom(1); return true; case 'zoom-fit': fit(); return true;
      }
      return false;
    },
    stop() { leaveNote(); gone = true; map.unobserveDeep(changed); script.unobserveDeep(changed); document.removeEventListener('paste', onPaste); resized.disconnect(); undo.destroy(); urls.forEach(u => URL.revokeObjectURL(u)); el.remove(); },
  };
}
