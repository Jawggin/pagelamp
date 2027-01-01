// A page for each character: what you know about them, and everything they say and do in the script.
import type { EditorView } from 'prosemirror-view';
import type * as Y from 'yjs';
import { pictureName, pictureSize, readBoard } from '../shared/board';
import { type Person, MAX_SAID, castIn, forget, planned, profile, scenesNaming, setField, tidyName } from '../shared/cast';
import { upper } from '../shared/script';
import { prepare } from './board';
import * as cmd from './commands';
import { appear } from './motion';
import { api, askText, attempt, btn, h, icon, menu, plural, toast } from './ui';

export interface CastTools { go: (line: number) => void; rename: (name: string) => Promise<string | null> }
export function castPages(view: EditorView, doc: Y.Doc, id: string, o: CastTools) {
  const list = h('ul', { class: 'cast-list' }), page = h('div', { class: 'cast-page' }), urls = new Map<string, string>(), loading = new Set<string>(); let chosen = '', shownFor = '', timer = 0, gone = false, drawnList = '', drawnFacts = '';
  const el = h('div', { class: 'cast', hidden: true }, h('nav', { class: 'cast-side', 'aria-label': 'Characters' }, h('h2', {}, 'Characters'), list, h('button', { type: 'button', class: 'scene-add cast-add', onclick: () => addOne() }, '+ Add a character')), page);
  const lines = () => cmd.lines(view.state.doc), heads = () => lines().flatMap((l, i) => (l.el === 'scene' ? [{ line: i, text: upper(l.text.trim()) || 'New scene' }] : []));
  function everyone(): Person[] { const l = lines(), speak = castIn(l); return [...speak, ...planned(doc).filter(n => !speak.some(p => p.name === n)).map(name => ({ name, speeches: [], words: 0, scenes: scenesNaming(l, name).map(scene => ({ scene, speeches: 0 })) }))]; }
  async function load(pic: string) {
    if (urls.has(pic) || loading.has(pic)) return; loading.add(pic); const b = await api.picture(id, pic).catch(() => null); loading.delete(pic); if (gone || !b || !pictureSize(b)) return;
    urls.set(pic, URL.createObjectURL(new Blob([b as BlobPart], { type: 'image/webp' }))); draw();
  }
  const face = (pic: string, name: string, cls: string) => { const url = pic && urls.get(pic); if (pic && !url) load(pic); return url ? h('img', { class: cls, src: url, alt: '', draggable: 'false' }) : h('span', { class: cls + ' no-face', 'aria-hidden': 'true' }, name.slice(0, 1)); };

  // ---------- the page on the right ----------
  const box = (f: 'who' | 'want', label: string, hint: string) => { let t = 0, typed = false; /* Only what was typed here is saved: anything else could be out of date, and would wipe what a co-writer just wrote. */ const keep = () => { clearTimeout(t); if (typed && !gone && shownFor) setField(doc, shownFor, f, a.value); typed = false; }; const a = h('textarea', { rows: 3, maxlength: MAX_SAID, placeholder: hint, oninput: () => { typed = true; clearTimeout(t); t = window.setTimeout(keep, 350); }, onblur: () => keep() }); return { a, keep, el: h('label', { class: 'field' }, label, a) }; };
  const who = box('who', 'Who they are', 'How old, what they do, what you notice first, what they hide…'), want = box('want', 'What they want', 'In the whole story, and what they would do to get it…');
  const picker = h('input', { type: 'file', accept: 'image/*,.heic,.heif', hidden: true, 'aria-label': 'Character picture', onchange: () => { const f = picker.files?.[0], n = shownFor; picker.value = ''; if (f && n) attempt(async () => { const p = await prepare(f), name = await pictureName(p.bytes); await api.keepPicture(id, name, p.bytes); if (!gone) setField(doc, n, 'pic', name); }); } });
  const photo = h('button', { type: 'button', class: 'cast-photo', onclick: () => { const has = profile(doc, shownFor).pic, board = [...new Set(readBoard(doc).flatMap(i => i.pic ?? []))]; if (!has && !board.length) { picker.click(); return; } menu(photo, [{ label: 'Choose a picture…', do: () => picker.click() }, ...(board.length ? [{ label: 'Use one from the Board…', do: () => fromBoard(board) }] : []), ...(has ? [null, { label: 'Remove picture', danger: true, do: () => setField(doc, shownFor, 'pic', '') }] : [])]); } });
  const title = h('h1', {}), sum = h('p', { class: 'soft cast-sum' }), more = btn(icon('more'), 'More for this character', e => menu(e.currentTarget as HTMLElement, options()), { class: 'quiet' }), facts = h('div', { class: 'cast-facts' }), none = h('div', { class: 'none cast-none' }, h('p', {}, 'Nobody here yet. People appear on their own once they speak in the script.'), h('button', { type: 'button', class: 'primary', onclick: () => addOne() }, 'Add a character'));
  const body = h('div', { class: 'cast-body' }, h('div', { class: 'cast-head' }, photo, h('div', { class: 'cast-name' }, h('div', { class: 'cast-title' }, title, more), sum)), h('div', { class: 'cast-about' }, who.el, want.el), facts, picker); page.append(none, body);
  function options() {
    const p = everyone().find(x => x.name === shownFor), n = shownFor;
    return [{ label: 'Rename everywhere…', do: async () => { if (!p?.speeches.length) { const t = await askText('Rename character', n, 'Rename', 'Name'); if (t) { const to = tidyName(t), was = profile(doc, n); if (to && to !== n) { for (const f of ['who', 'want', 'pic'] as const) if (was[f] && !profile(doc, to)[f]) setField(doc, to, f, was[f]); setField(doc, to, 'made', '1'); forget(doc, n); chosen = to; draw(); } } return; } const to = await o.rename(n); if (to) { chosen = to; draw(); } } },
      ...(p && !p.speeches.length ? [null, { label: 'Remove this page', danger: true, do: () => { forget(doc, n); toast(`${n}’s page is gone. Undo brings it back.`); } }] : [])];
  }
  function fromBoard(all: string[]) {
    const n = shownFor, d = h('dialog', { class: 'pick-pic', 'aria-label': 'Use a picture from the Board', onclose: () => d.remove() }, h('h2', {}, 'Use a picture from the Board'), h('div', { class: 'pick-grid' }, all.map((p, i) => h('button', { type: 'button', autofocus: i === 0, 'aria-label': `Picture ${i + 1}`, onclick: () => { setField(doc, n, 'pic', p); d.close(); } }, urls.has(p) ? h('img', { src: urls.get(p)!, alt: '' }) : 'Loading…'))), h('div', { class: 'dialog-buttons' }, h('button', { type: 'button', onclick: () => d.close() }, 'Cancel')));
    Promise.all(all.map(load)).then(() => { d.querySelectorAll('.pick-grid button').forEach((b, i) => { const u = urls.get(all[i]); if (u) b.replaceChildren(h('img', { src: u, alt: '' })); }); }); document.body.append(d); d.showModal();
  }
  async function addOne() { const t = await askText('Add a character', '', 'Add', 'Name'), n = t && tidyName(t); if (!n) return; if (!everyone().some(p => p.name === n)) setField(doc, n, 'made', '1'); pick(n); who.a.focus(); }
  function pick(n: string) { who.keep(); want.keep(); chosen = n; draw(); }

  function draw() {
    if (el.hidden || gone || view.isDestroyed) return;
    const all = everyone(); if (!all.some(p => p.name === chosen)) chosen = all[0]?.name ?? ''; none.hidden = all.length > 0; body.hidden = !all.length;
    const look = JSON.stringify([chosen, all.map(p => { const c = profile(doc, p.name); return [p.name, p.speeches.length, c.pic, urls.has(c.pic)]; })]);
    if (look !== drawnList) { drawnList = look; const had = list.contains(document.activeElement); list.replaceChildren(...all.map(p => h('li', {}, h('button', { type: 'button', class: p.name === chosen ? 'on' : '', 'aria-current': p.name === chosen ? 'true' : undefined, onclick: () => pick(p.name) }, face(profile(doc, p.name).pic, p.name, 'face'), h('span', { class: 'cast-li' }, h('span', {}, p.name), h('span', { class: 'soft' }, p.speeches.length ? plural(p.speeches.length, 'line') : 'no lines yet')))))); if (had) (list.querySelector('.on') as HTMLElement | null)?.focus({ preventScroll: true }); }
    const p = all.find(x => x.name === chosen); if (!p) { shownFor = ''; return; }
    const c = profile(doc, p.name), fresh = shownFor !== p.name; shownFor = p.name; if (title.textContent !== p.name) title.textContent = p.name;
    for (const [b, v] of [[who, c.who], [want, c.want]] as const) if (fresh || (document.activeElement !== b.a && b.a.value !== v)) b.a.value = v;
    const pic = JSON.stringify([p.name, c.pic, urls.has(c.pic)]); if (photo.dataset.k !== pic) { photo.dataset.k = pic; photo.replaceChildren(face(c.pic, p.name, 'face')); photo.setAttribute('aria-label', c.pic ? 'Change the picture' : 'Add a picture'); photo.title = c.pic ? 'Change the picture' : 'Add a picture'; }
    const hs = heads(), now = JSON.stringify([p, hs]); if (now === drawnFacts) return; drawnFacts = now;
    const place = (n: number) => (n < 0 ? 'Before the first scene' : `${n + 1}  ${hs[n]?.text ?? ''}`); sum.textContent = [p.speeches.length ? plural(p.speeches.length, 'line') : 'No lines yet', p.words ? plural(p.words, 'word') : '', p.scenes.length ? `in ${plural(p.scenes.length, 'scene')}` : ''].filter(Boolean).join(' · ');
    facts.replaceChildren(h('section', {}, h('h2', {}, 'Scenes'), p.scenes.length ? h('ul', { class: 'cast-scenes' }, p.scenes.map(s => h('li', {}, h('button', { type: 'button', class: 'quiet', onclick: () => o.go(s.scene < 0 ? 0 : hs[s.scene].line) }, h('span', {}, place(s.scene)), h('span', { class: 'soft' }, s.speeches ? plural(s.speeches, 'line') : 'named, no lines'))))) : h('p', { class: 'soft' }, 'Not in any scene yet.')),
      h('section', {}, h('h2', {}, 'Everything they say'), p.speeches.length ? p.speeches.map((s, i) => [i && p.speeches[i - 1].scene === s.scene ? null : h('h3', {}, place(s.scene)), h('button', { type: 'button', class: 'quiet speech', title: 'Go to this line', onclick: () => o.go(s.line) }, s.text, s.ext && h('span', { class: 'soft' }, ` ${s.ext}`))]).flat() : h('p', { class: 'soft' }, 'They have not spoken yet.')));
    if (fresh) { page.scrollTop = 0; appear(body); }
  }
  const refresh = () => { clearTimeout(timer); timer = window.setTimeout(draw, 80); };
  return {
    el, refresh, get on() { return !el.hidden; },
    show(on: boolean, name = '') { if (!on && el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur(); el.hidden = !on; if (!on) return; if (name) chosen = name; draw(); (list.querySelector('.on') as HTMLElement | null)?.focus({ preventScroll: true }); },
    stop() { who.keep(); want.keep(); gone = true; clearTimeout(timer); urls.forEach(u => URL.revokeObjectURL(u)); },
  };
}
