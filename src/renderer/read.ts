// The Read tab: finds scripts of real films, and opens them in the browser.
import { FILMS, KINDS, LOOK_FOR, PLACES, filmPage, searchPage } from '../shared/reading';
import { api, attempt, h, nav } from './ui';

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f’'.,:#&-]/g, '').replace(/\s+/g, ' ').trim();
export function readView(root: HTMLElement) {
  const go = (url: string) => attempt(() => api.openScriptPage(url));
  const box = h('input', { type: 'text', placeholder: 'Find a film', 'aria-label': 'Find a film', maxlength: 100, oninput: () => draw(), onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && box.value.trim()) { const f = found(); go(f.length === 1 ? filmPage(f[0]) : searchPage(box.value)); } } });
  const kind = h('select', { 'aria-label': 'Kind of film', onchange: () => draw() }, h('option', { value: '' }, 'Every kind'), KINDS.map(k => h('option', { value: k }, k)));
  const list = h('ul', { class: 'films' }), more = h('button', { type: 'button', class: 'film-search', onclick: () => go(searchPage(box.value)) });
  const found = () => FILMS.filter(f => (!kind.value || f.kind === kind.value) && plain(`${f.title} ${f.year}`).includes(plain(box.value)));
  function draw() {
    const all = found(), q = box.value.trim();
    list.replaceChildren(...all.map(f => h('li', {}, h('button', { type: 'button', class: 'film', onclick: () => go(filmPage(f)) }, h('span', { class: 'film-title' }, f.title), h('span', { class: 'soft' }, `${f.year} · ${f.kind}`)))));
    more.hidden = !q; more.textContent = all.length ? `Search Deadline for “${q}” as well` : `Not in this list. Search Deadline for “${q}”`;
  }
  root.append(h('div', { class: 'read' }, h('main', {}, h('h1', {}, 'Read film scripts'), h('p', { class: 'soft' }, 'The best way to learn the shape of a script is to read a few. Each one opens in your browser, on the site that published it.'),
    h('div', { class: 'row read-find' }, box, kind), more, list,
    h('h2', {}, 'More places to look'), h('ul', { class: 'places' }, PLACES.map(p => h('li', {}, h('button', { type: 'button', class: 'film', onclick: () => go(p.url) }, h('span', { class: 'film-title' }, p.name), h('span', { class: 'soft' }, p.about))))),
    h('h2', {}, 'While you read'), h('ul', { class: 'look-for' }, LOOK_FOR.map(l => h('li', {}, l.look, ' ', h('button', { type: 'button', class: 'linkish', onclick: () => nav.lesson(l.lesson) }, 'See the lesson')))),
    h('p', { class: 'soft note' }, 'These scripts belong to the people who made the films. They are there to read and learn from. Sites sometimes take them down after awards season.'))));
  draw();
  return { focus: () => box.focus() };
}
