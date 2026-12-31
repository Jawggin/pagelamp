// Friends: who is online, and inviting them to a script. One direct, encrypted connection per friend,
// open while the app is open. Public relays only introduce the two computers and never see the code.
import { joinRoom, type Room } from 'trystero';
import type { Settings } from '../shared/api';
import { newFriendCode, readCode, readFriendCode, roomFor } from '../shared/code';
import { Book, Friend, Invite, MAX, Message, accepts, answered, delivered, greet, invited, nameOf, queue, readMessage } from '../shared/friends';
import { saveName } from './share';
import { ago, api, ask, askText, attempt, btn, h, icon, menu, toast } from './ui';

/** The line to one friend. */
class Line {
  peers = new Set<string>();
  private room: Room | null = null; private post: ((m: Message, to?: string) => void) | null = null; private work: Promise<void> = Promise.resolve(); private closed = false;
  constructor(readonly code: string, private hello: () => Message, private hear: (m: Message, peer: string) => void, private changed: () => void) { addEventListener('online', this.up); addEventListener('offline', this.down); if (navigator.onLine) this.up(); }
  private up = () => { this.work = this.work.then(() => this.open()).catch(e => console.warn('Could not reach a friend', e)); };
  private down = () => { this.work = this.work.then(() => this.drop()).catch(() => {}); };
  private async open() {
    if (this.room || this.closed) return;
    const name = await roomFor(this.code); if (this.closed) return;
    const urls = api.app.relays, room = joinRoom({ appId: api.app.id, password: this.code, identity: 'none', relayConfig: { warnOnRelayFailure: false, ...(urls && { urls, redundancy: urls.length }) } }, name);
    const wire = room.makeAction<any>('friend'); this.room = room;
    this.post = (m, to) => { wire.send(m, to ? { target: to } : undefined).catch(() => {}); };
    room.onPeerJoin(({ peerId }) => this.post?.(this.hello(), peerId));
    room.onPeerLeave(({ peerId }) => { if (this.peers.delete(peerId)) this.changed(); });
    wire.onMessage((d, { peerId }) => { const m = readMessage(d); if (m) this.hear(m, peerId); });
  }
  private async drop() { const r = this.room; this.room = null; this.post = null; if (this.peers.size) { this.peers.clear(); this.changed(); } await r?.leave(); }
  /** Only ever to someone who has been recognized. */
  send(m: Message) { for (const p of this.peers) this.post?.(m, p); }
  greet() { this.post?.(this.hello()); }
  async close() { if (this.closed) return; this.closed = true; removeEventListener('online', this.up); removeEventListener('offline', this.down); await this.work; await this.drop(); }
}

export interface Offer { code: string; title: string }
export async function friendsList(o: { join: (code: string) => void; script: () => (() => Promise<Offer | null>) | null }) {
  let book: Book = await api.getFriends(), settings: Settings = await api.getSettings(), redraw: (() => void) | null = null;
  const lines = new Map<string, Line>(), online = (f: Friend) => !!lines.get(f.code)?.peers.size;
  const button = h('button', { type: 'button', class: 'friends-button', onmousedown: (e: Event) => e.preventDefault(), onclick: () => show() }, 'Friends');
  const label = () => { const here = book.friends.filter(online).length, n = book.invites.length; button.replaceChildren(...(here ? [h('span', { class: 'dot dot-connected' })] : []), n ? `Friends · ${n} invite${n === 1 ? '' : 's'}` : 'Friends'); button.classList.toggle('calling', n > 0); redraw?.(); };
  const keep = (b: Book) => { book = b; attempt(() => api.setFriends(b)); label(); };
  const hello = (): Message => ({ t: 'hello', id: settings.me.id, name: settings.me.name });

  function hear(code: string, m: Message, peer: string) {
    const f = book.friends.find(x => x.code === code), line = lines.get(code); if (!f || !line) return;
    if (m.t === 'hello') {
      if (!accepts(f, m.id, settings.me.id)) return;
      const fresh = !f.id; line.peers.add(peer);
      if (fresh || f.name !== m.name || book.friends.some(x => x !== f && x.id === m.id)) { keep(greet(book, code, m.id, m.name)); tune(); } else label();
      const now = book.friends.find(x => x.id === m.id); if (fresh && now) toast(`${nameOf(now)} is now your friend.`);
      if (now) for (const i of now.outbox) lines.get(now.code)?.send({ t: 'invite', ...i });
      return;
    }
    if (!line.peers.has(peer)) return; // not introduced yet
    if (m.t === 'got') { if (f.outbox.some(i => i.code === m.code)) keep(delivered(book, code, m.code)); return; }
    line.send({ t: 'got', code: m.code });
    if (book.invites.some(i => i.code === m.code)) return;
    api.list().then(all => { if (all.some(s => s.code === m.code && !s.trashedAt)) return; keep(invited(book, { code: m.code, title: m.title, from: nameOf(f), at: Date.now() })); toast(`${nameOf(f)} invited you to write “${m.title}”. See Friends, at the top.`); });
  }
  /** Keep exactly the right lines open. */
  function tune() {
    const want = new Set(book.hidden ? [] : book.friends.map(f => f.code));
    for (const [c, l] of lines) if (!want.has(c)) { lines.delete(c); l.close(); }
    for (const c of want) if (!lines.has(c)) lines.set(c, new Line(c, hello, (m, p) => hear(c, m, p), label));
    label();
  }
  async function invite(f: Friend, get: () => Promise<Offer | null>) {
    const offer = await attempt(get); if (!offer) return;
    keep(queue(book, f.code, offer)); lines.get(f.code)?.send({ t: 'invite', ...offer });
    toast(online(f) ? `Invited ${nameOf(f)} to “${offer.title}”.` : `${nameOf(f)} will get the invitation when you are both online.`);
  }

  // ---------- windows ----------
  async function named(): Promise<boolean> {
    settings = await api.getSettings(); if (settings.me.name) return true;
    const n = await askText('What should friends call you?', '', 'Next', 'Your name'); if (!n) return false;
    await saveName(settings, n); lines.forEach(l => l.greet()); return true;
  }
  async function add() {
    if (book.friends.length >= MAX) { toast(`The list holds ${MAX} friends. Remove one to add another.`); return; }
    if (!(await named())) return;
    const code = newFriendCode(), theirs = h('input', { type: 'text', class: 'code-in', placeholder: 'Paste their code here', 'aria-label': "Friend's code", spellcheck: 'false', autocomplete: 'off' });
    let copied = false;
    const check = () => theirs.setCustomValidity(!theirs.value.trim() ? '' : readCode(theirs.value) ? 'That is a script code. Use “Join a script” for it.' : !readFriendCode(theirs.value) ? 'That code is not quite right. Copy the whole thing and try again.' : book.friends.some(f => f.code === readFriendCode(theirs.value)) || readFriendCode(theirs.value) === code ? 'That code is already on your own list. Send it to your friend instead.' : ''); theirs.oninput = check;
    const ok = await ask('Add a friend', [h('p', {}, 'One of you sends a code and the other pastes it. You only do this once.'),
      h('div', { class: 'field' }, h('strong', {}, 'Send your friend this code'), h('div', { class: 'row' }, h('output', { class: 'code' }, code), h('button', { type: 'button', onclick: async (e: Event) => { await api.copy(code); copied = true; (e.target as HTMLElement).textContent = 'Copied'; } }, 'Copy'))),
      h('label', { class: 'field' }, h('strong', {}, 'Or paste the code they sent you'), theirs), h('p', {}, 'Send it privately. It works for one person: whoever uses it first.')], 'Done', 'add-friend');
    const pasted = readFriendCode(theirs.value), use = ok ? pasted ?? (copied ? code : null) : copied && !pasted ? code : null; // copied and closed still counts
    if (use) { keep({ ...book, friends: [...book.friends, { code: use, id: '', name: '', nick: '', added: Date.now(), outbox: [] }] }); tune(); }
    show();
  }
  const answer = async (i: Invite, yes: boolean) => { if (yes && !(await named())) return; keep(answered(book, i.code)); if (yes) { document.querySelector<HTMLDialogElement>('dialog.friends')?.close(); o.join(i.code); } };
  function row(f: Friend, get: ReturnType<typeof o.script>) {
    const on = online(f), waiting = !f.id;
    return h('li', { class: 'friend' }, h('span', { class: `dot ${on ? 'dot-connected' : waiting ? 'dot-waiting' : ''}` }), h('div', { class: 'friend-who' }, h('span', { class: 'friend-name' }, nameOf(f)), h('span', { class: 'soft' }, waiting ? 'Waiting for them to add your code' : on ? 'Online' : f.outbox.length ? 'Offline · invitation waiting' : 'Offline')),
      waiting ? h('button', { type: 'button', onclick: async (e: Event) => { await api.copy(f.code); (e.target as HTMLElement).textContent = 'Copied'; } }, 'Copy code') : get && h('button', { type: 'button', onclick: () => invite(f, get) }, 'Invite'),
      h('button', { type: 'button', class: 'quiet', 'aria-label': `Options for ${nameOf(f)}`, onclick: (e: MouseEvent) => menu(e.currentTarget as HTMLElement, [
        ...(waiting ? [] : [{ label: 'Change name…', do: async () => { const n = await askText('What do you call them?', nameOf(f), 'Save'); if (n) keep({ ...book, friends: book.friends.map(x => (x.code === f.code ? { ...x, nick: n.slice(0, 40) } : x)) }); } }]),
        { label: 'Remove', danger: true, do: async () => { if (await ask(`Remove ${nameOf(f)}?`, [h('p', {}, 'You will no longer see each other online. Scripts you already share stay shared.')], 'Remove')) { keep({ ...book, friends: book.friends.filter(x => x.code !== f.code) }); tune(); } } }]) }, icon('more')));
  }
  function show() {
    document.querySelector<HTMLDialogElement>('dialog.friends')?.close();
    const body = h('div', { class: 'friends-body' }), get = o.script(), d = h('dialog', { class: 'friends', 'aria-label': 'Friends', onclose: () => { d.remove(); if (redraw === draw) redraw = null; } }, body); let last = '';
    const hide = h('input', { type: 'checkbox', checked: book.hidden, onchange: () => { keep({ ...book, hidden: hide.checked }); tune(); } });
    function draw() {
      const now = JSON.stringify([book, book.friends.map(online)]); if (now === last) return; last = now; hide.checked = book.hidden;
      body.replaceChildren(...[h('h2', {}, 'Friends'),
        ...book.invites.map(i => h('div', { class: 'invite' }, h('div', {}, h('strong', {}, i.title), h('p', {}, `${i.from} invited you to write together, ${ago(i.at)}`)), h('button', { type: 'button', class: 'primary', onclick: () => answer(i, true) }, 'Join'), h('button', { type: 'button', class: 'quiet', onclick: () => answer(i, false) }, 'No thanks'))),
        book.friends.length ? h('ul', { class: 'friend-list' }, book.friends.slice().sort((a, b) => Number(online(b)) - Number(online(a)) || nameOf(a).localeCompare(nameOf(b))).map(f => row(f, get))) : h('p', {}, 'Add someone once, then see when they are online and invite them to any script without sending codes.'),
        book.friends.some(f => f.id) && !get && h('p', { class: 'soft' }, 'Open a script to invite someone to it.'),
        h('label', { class: 'check' }, hide, 'Appear offline'), book.hidden && h('p', { class: 'soft' }, 'Friends cannot see you or reach you, and you cannot see them. Scripts you share still connect.'),
        h('div', { class: 'dialog-buttons' }, h('button', { type: 'button', class: book.friends.length ? '' : 'primary', onclick: () => { d.close(); add(); } }, 'Add a friend'), h('span', { class: 'fill' }), h('button', { type: 'button', onclick: () => d.close() }, 'Done'))].filter(x => x !== false));
    }
    redraw = draw; draw(); document.body.append(d); d.showModal();
  }
  addEventListener('pagehide', () => lines.forEach(l => l.close()));
  tune();
  return { button, show, names: async () => { settings = await api.getSettings(); lines.forEach(l => l.greet()); }, list: () => book.friends.filter(f => f.id), online, invite };
}
export type Friends = Awaited<ReturnType<typeof friendsList>>;
