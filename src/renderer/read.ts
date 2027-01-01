// The Read tab: finds scripts of real films, and opens them in the browser.
import { FILMS, KINDS, LOOK_FOR, PLACES, filmPage, searchPage } from '../shared/reading';
import { parseFountain } from '../shared/fountain';
import { type Script, textOf, upper } from '../shared/script';
import { LICENSES, SHELF, type Shelved, shelfCopy } from '../shared/shelf';
import { page } from './learn';
import { api, attempt, h, icon, nav, plural } from './ui';

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f’'.,:#&-]/g, '').replace(/\s+/g, ' ').trim();
export function readView(root: HTMLElement, openCopy: (s: Script) => void) {
  const go = (url: string) => attempt(() => api.openScriptPage(url));
  const box = h('input', { type: 'text', placeholder: 'Find a film', 'aria-label': 'Find a film', maxlength: 100, oninput: () => draw(), onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && box.value.trim()) { const f = found(); go(f.length === 1 ? filmPage(f[0]) : searchPage(box.value)); } } });
  const kind = h('select', { 'aria-label': 'Kind of film', onchange: () => draw() }, h('option', { value: '' }, 'Every kind'), KINDS.map(k => h('option', { value: k }, k)));
  const list = h('ul', { class: 'films recent' }), more = h('button', { type: 'button', class: 'film-search', onclick: () => go(searchPage(box.value)) });
  const found = () => FILMS.filter(f => (!kind.value || f.kind === kind.value) && plain(`${f.title} ${f.year}`).includes(plain(box.value)));
  function draw() {
    const all = found(), q = box.value.trim();
    list.replaceChildren(...all.map(f => h('li', {}, h('button', { type: 'button', class: 'film', onclick: () => go(filmPage(f)) }, h('span', { class: 'film-title' }, f.title), h('span', { class: 'soft' }, `${f.year} · ${f.kind}`)))));
    more.hidden = !q; more.textContent = all.length ? `Search Deadline for “${q}” as well` : `Not in this list. Search Deadline for “${q}”`;
  }
  // ---------- reading one here ----------
  const PART = 60, reading = h('div', { class: 'read shelf-reader', hidden: true }); let back: HTMLElement | null = null, leaving = () => {};
  const placeOf = (id: string) => { try { return Number(localStorage.getItem(`shelf:${id}`)) || 0; } catch { return 0; } }, setPlace = (id: string, n: number) => { try { localStorage.setItem(`shelf:${id}`, String(n)); } catch { /* it starts from the top next time */ } };
  async function open(s: Shelved, from: HTMLElement) {
    const text = await attempt(() => api.shelfScript(s.id)); if (text === undefined) return; const { blocks } = parseFountain(text), l = LICENSES[s.license]; back = from;
    const scenes = blocks.flatMap((b, i) => (b.el === 'scene' ? [{ i, text: upper(textOf(b)) }] : [])), pages = h('div', { class: 'shelf-text', tabindex: '0', role: 'document', 'aria-label': s.title }); for (let i = 0; i < blocks.length; i += PART) pages.append(page(blocks.slice(i, i + PART), i));
    const to = (n: number) => { const p = pages.querySelector(`[data-line="${n}"]`); p?.scrollIntoView({ block: 'start' }); }, jump = h('select', { 'aria-label': 'Go to scene', onchange: () => to(Number(jump.value)) }, scenes.map((x, n) => h('option', { value: x.i }, `${n + 1}  ${x.text}`)));
    const link = (label: string, url: string) => h('button', { type: 'button', class: 'linkish', onclick: () => go(url) }, label);
    reading.replaceChildren(h('div', { class: 'shelf-bar', role: 'navigation', 'aria-label': 'This script' }, h('button', { type: 'button', class: 'quiet shelf-back', onclick: () => close() }, icon('back'), 'Back'), h('span', { class: 'film-title' }, s.title), h('span', { class: 'fill' }), scenes.length > 1 && jump, h('button', { type: 'button', class: 'primary', onclick: () => openCopy(shelfCopy(s, blocks)) }, 'Open a copy')),
      h('main', {}, h('h1', {}, s.title), h('p', { class: 'soft' }, `${s.by}, ${s.year} · ${s.kind} · ${plural(s.pages, 'page')}${s.warn ? ` · ${s.warn}` : ''}`), h('p', {}, s.about), pages,
        h('p', { class: 'soft note shelf-credit' }, `${s.credit}. `, l.url ? link(l.name, l.url) : l.name, `. ${l.means} `, link('Where it comes from', s.source), `. ${s.license === 'free' ? 'This was written for the stage. The words are unchanged, set out here like a film script with a few headings added.' : 'The words are unchanged. Only the layout was redone, to fit here.'}`)));
    front.hidden = true; reading.hidden = false; root.scrollTop = 0; const at = placeOf(s.id); if (at > 3 && at < blocks.length) to(at); pages.focus({ preventScroll: true });
    let timer = 0; const onScroll = () => { clearTimeout(timer); timer = window.setTimeout(keep, 250); }, keep = () => { clearTimeout(timer); if (reading.hidden || !root.clientHeight) return; const top = root.getBoundingClientRect().top + 56; for (const part of pages.children) { if (part.getBoundingClientRect().bottom < top) continue; for (const p of part.children) if (p.getBoundingClientRect().bottom > top) { const n = Number((p as HTMLElement).dataset.line), here = scenes.findLast(x => x.i <= n); setPlace(s.id, root.scrollTop < 40 ? 0 : n); if (here) jump.value = String(here.i); return; } } };
    root.addEventListener('scroll', onScroll); leaving = () => { keep(); root.removeEventListener('scroll', onScroll); };
  }
  function close() { if (reading.hidden) return; leaving(); leaving = () => {}; reading.hidden = true; reading.replaceChildren(); front.hidden = false; root.scrollTop = 0; back?.focus(); }
  root.addEventListener('keydown', e => { if (e.key === 'Escape' && !reading.hidden && !e.defaultPrevented) { e.preventDefault(); close(); } });
  const front = h('div', { class: 'read' }, h('main', {}, h('h1', {}, 'Read scripts'), h('p', { class: 'soft' }, 'The best way to learn the shape of a script is to read a few.'),
    h('h2', { id: 'shelf-title' }, 'Read here'), h('ul', { class: 'films shelf', 'aria-labelledby': 'shelf-title' }, SHELF.map(s => h('li', {}, h('button', { type: 'button', class: 'film', onclick: (e: Event) => open(s, e.currentTarget as HTMLElement) }, h('span', { class: 'film-title' }, s.title), h('span', { class: 'soft' }, `${s.by}, ${s.year} · ${s.kind} · ${plural(s.pages, 'page')}`), h('span', { class: 'shelf-about' }, s.about), s.warn && h('span', { class: 'soft' }, s.warn))))),
    h('p', { class: 'soft note shelf-why' }, 'Their writers let anyone share them, or they are old enough to belong to everyone.'),
    h('h2', {}, 'Recent films'), h('p', { class: 'soft' }, 'Each one opens in your browser, on the site that published it.'),
    h('div', { class: 'row read-find' }, box, kind), more, list,
    h('h2', {}, 'More places to look'), h('ul', { class: 'places' }, PLACES.map(p => h('li', {}, h('button', { type: 'button', class: 'film', onclick: () => go(p.url) }, h('span', { class: 'film-title' }, p.name), h('span', { class: 'soft' }, p.about))))),
    h('h2', {}, 'While you read'), h('ul', { class: 'look-for' }, LOOK_FOR.map(l => h('li', {}, l.look, ' ', h('button', { type: 'button', class: 'linkish', onclick: () => nav.lesson(l.lesson) }, 'See the lesson')))),
    h('p', { class: 'soft note' }, 'The scripts of recent films belong to the people who made them. They are there to read and learn from. Sites sometimes take them down after awards season.'))); root.append(front, reading);
  draw();
  return { focus: () => { if (reading.hidden) box.focus({ preventScroll: true }); else (reading.querySelector('.shelf-text') as HTMLElement).focus({ preventScroll: true }); } };
}
