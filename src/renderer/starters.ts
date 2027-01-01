// Choosing a shape to begin from.
import type { Script } from '../shared/script';
import { STARTERS, startFrom } from '../shared/starters';
import { h, plural } from './ui';
export function starterDialog(): Promise<Script | null> {
  return new Promise(done => {
    let picked: Script | null = null;
    const d = h('dialog', { class: 'starters', 'aria-label': 'Start from a story shape', onclose: () => { d.remove(); done(picked); } }, h('h2', {}, 'Start from a story shape'), h('p', {}, 'You get a card for each scene, with a question to answer. Change, move or delete any of them.'),
      h('div', { class: 'starter-grid' }, STARTERS.map((s, i) => h('button', { type: 'button', class: 'starter', autofocus: i === 0, 'data-id': s.id, onclick: () => { picked = startFrom(s); d.close(); } }, h('span', { class: 'film-title' }, s.title), h('span', {}, s.about), h('span', { class: 'soft' }, s.cards[0].part ? s.cards.slice(0, 3).map(c => c.part).join(', ') + '…' : '', s.cards[0].part ? h('br') : null, plural(s.cards.length, 'card'))))),
      h('div', { class: 'dialog-buttons' }, h('button', { type: 'button', onclick: () => d.close() }, 'Cancel')));
    document.body.append(d); d.showModal();
  });
}
