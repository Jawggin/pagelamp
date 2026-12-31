import type { Settings } from '../shared/api';
import { newCode, readCode, readFriendCode } from '../shared/code';
import { nameOf } from '../shared/friends';
import type { Friends } from './friends';
import type { Link } from './link';
import { api, ask, attempt, h, toast } from './ui';

export const status = (l: Link) => [h('span', { class: `dot dot-${l.blocked && l.state === 'waiting' ? 'offline' : l.state}` }), l.words];
const NEEDS = 'Live writing works while you are both online with this script open. Apart, you each keep writing in your own full copy, and it all joins up next time you connect.';
const BLOCKED = 'Some school, work and hotel networks block direct connections. Try another network, or pass a script file back and forth instead.';

let friends: Friends | null = null;
export const setFriends = (f: Friends) => { friends = f; };

/** Ask for a name once, the first time it matters. */
export async function saveName(settings: Settings, name: string) { settings.me = (await api.setSettings({ me: { id: settings.me.id, name } })).me; friends?.names(); }

export function shareDialog(o: { settings: Settings; code: () => string | undefined; link: () => Link | null; start: (code: string) => Promise<void>; stop: () => Promise<void>; sendFile: () => void; offer: () => Promise<{ code: string; title: string } | null> }): Promise<void> {
  return new Promise(done => {
    const box = h('div', { class: 'share' }), d = h('dialog', { 'aria-label': 'Share', onclose: () => { clearInterval(t); d.remove(); done(); } }, box);
    const state = h('div', { class: 'share-state', role: 'status' }), why = h('p', { class: 'note' });
    const tick = () => { const l = o.link(); if (!l) return; if (state.textContent !== l.words) state.replaceChildren(...status(l)); why.textContent = l.blocked && l.state === 'waiting' ? BLOCKED : ''; };
    const draw = () => {
      const code = o.code(), pals = friends?.list() ?? [];
      const quick = pals.length > 0 && h('div', { class: 'share-friends' }, h('strong', {}, 'Invite a friend'), h('div', { class: 'row' }, pals.map(f => h('button', { type: 'button', onclick: async (e: Event) => { const b = e.currentTarget as HTMLButtonElement; b.disabled = true; await friends!.invite(f, o.offer); draw(); } }, h('span', { class: 'dot' + (friends!.online(f) ? ' dot-connected' : '') }), nameOf(f)))));
      const file = h('div', { class: 'share-file' }, h('strong', {}, 'Not online together?'), h('p', {}, 'Save a script file and send it any way you like. When your co-writer imports it, your changes join their copy. They can send theirs back the same way.'), h('button', { type: 'button', onclick: () => { d.close(); o.sendFile(); } }, 'Save a script file…'));
      if (!code) {
        const name = h('input', { type: 'text', value: o.settings.me.name, placeholder: 'Your name', 'aria-label': 'Your name', required: true, maxlength: 40 });
        box.replaceChildren(...[h('h2', {}, 'Write together'), quick, h('form', { onsubmit: async (e: Event) => { e.preventDefault(); if (!name.value.trim()) return; await attempt(async () => { await saveName(o.settings, name.value); await o.start(newCode()); draw(); }); } },
          h('p', {}, NEEDS), h('label', { class: 'field' }, 'Your name, so they know who is typing', name),
          h('div', { class: 'dialog-buttons' }, h('button', { type: 'button', onclick: () => d.close() }, 'Cancel'), h('button', { type: 'submit', class: 'primary' }, 'Get a code'))), file].filter(x => x !== false));
        name.focus(); return;
      }
      box.replaceChildren(...[h('h2', {}, 'Write together'), state, why, quick,
        h('p', {}, `Send this code to your co-writer. In ${api.app.name}, they click “Join a script” and paste it.`),
        h('div', { class: 'row' }, h('output', { class: 'code' }, code), h('button', { type: 'button', class: 'primary', onclick: async (e: Event) => { await api.copy(code); (e.target as HTMLElement).textContent = 'Copied'; } }, 'Copy')),
        h('p', {}, 'Anyone with the code can read and change this script, so send it privately. ' + NEEDS), file,
        h('div', { class: 'dialog-buttons' }, h('button', { type: 'button', class: 'quiet danger', onclick: async () => { await o.stop(); d.close(); toast('Sharing is off. Your co-writer keeps the copy they have.'); } }, 'Stop sharing'), h('span', { class: 'fill' }), h('button', { type: 'button', onclick: () => d.close() }, 'Done'))].filter(x => x !== false));
      tick();
    };
    document.body.append(d); draw(); d.showModal(); const t = setInterval(tick, 300);
  });
}
/** Returns a valid code, or null. */
export async function joinDialog(settings: Settings): Promise<string | null> {
  const code = h('input', { type: 'text', placeholder: 'Paste the code here', 'aria-label': 'Code', required: true, class: 'code-in', spellcheck: 'false', autocomplete: 'off' }), name = h('input', { type: 'text', value: settings.me.name, placeholder: 'Your name', 'aria-label': 'Your name', required: true, maxlength: 40 });
  code.oninput = () => code.setCustomValidity(readCode(code.value) ? '' : readFriendCode(code.value) ? 'That is a friend code. Add it under Friends, at the top.' : 'That code is not quite right. Copy the whole thing and try again.');
  if (!(await ask('Join a script', [h('label', { class: 'field' }, 'The code your co-writer sent you', code), h('label', { class: 'field' }, 'Your name', name)], 'Join'))) return null;
  await saveName(settings, name.value);
  return readCode(code.value);
}
