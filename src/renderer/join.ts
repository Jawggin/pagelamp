// Shown after entering a code, until the script has arrived. There is nothing to type into yet, on purpose.
import * as Y from 'yjs';
import { Awareness } from 'y-protocols/awareness';
import type { Opened, Settings } from '../shared/api';
import { FRAGMENT, peekDocId, save } from '../shared/ydoc';
import { Link } from './link';
import { status } from './share';
import { api, attempt, h } from './ui';
import type { Writer } from './write';

export interface Session { doc: Y.Doc; awareness: Awareness; link: Link }
export function waitToJoin(root: HTMLElement, code: string, settings: Settings, ready: (o: Opened, s: Session) => void, home: () => void): Writer {
  const doc = new Y.Doc(), awareness = new Awareness(doc);
  awareness.setLocalStateField('user', { id: settings.me.id, name: settings.me.name, color: '#0f766e' });
  const link = new Link(doc, awareness, code), state = h('div', { class: 'share-state', role: 'status' }), extra = h('p', {});
  let taking = false;
  const check = async () => {
    state.replaceChildren(...status(link));
    extra.textContent = link.blocked ? 'Some networks block direct connections. Ask your co-writer to send a script file instead, then use Import.' : 'The script appears here as soon as you are both online and your co-writer has it open.';
    if (taking || link.state !== 'connected' || !doc.getXmlFragment(FRAGMENT).length || !peekDocId(doc)) return;
    taking = true;
    const o = await attempt(() => api.finishJoin(code, save(doc)));
    if (!o) { taking = false; return; }
    doc.off('update', check); link.onChange = () => {};
    Y.applyUpdate(doc, o.state); // anything I already had
    ready(o, { doc, awareness, link });
  };
  link.onChange = check; doc.on('update', check);
  root.replaceChildren(h('div', { class: 'home' }, h('div', { class: 'drag' }), h('main', { class: 'waiting' }, h('h1', {}, 'Joining a script'), state, extra,
    h('div', { class: 'row' }, h('button', { type: 'button', onclick: home }, 'Back to my scripts'), h('button', { type: 'button', class: 'quiet danger', onclick: async () => { await api.setJoin(code, false); home(); } }, 'Cancel joining')))));
  check();
  return { id: '', focus: () => {}, quiet: () => {}, menu: () => false, merge: () => {}, flush: async () => {}, close: async () => { doc.off('update', check); await link.close(); awareness.destroy(); doc.destroy(); } };
}
