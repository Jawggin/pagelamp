import { home, importScript } from './home';
import { api, attempt, mac } from './ui';
import { waitToJoin } from './join';
import { joinDialog, setFriends } from './share';
import { type Friends, friendsList } from './friends';
import { Writer, write } from './write';
import type { Opened } from '../shared/api';
import type { Script } from '../shared/script';
import { learnView } from './learn';
import { updateButton } from './update';
import { h, nav, toggleHidden } from './ui';

const root = document.getElementById('app')!;
if (mac) document.body.classList.add('mac');
// Two sides, Script and Learn. Learn lies over the script, which stays exactly as it was underneath.
const over = h('div', { id: 'learn', hidden: true });
const tab = (name: string, on: boolean) => h('button', { type: 'button', role: 'tab', 'aria-selected': on ? 'true' : 'false', onmousedown: (e: Event) => e.preventDefault(), onclick: () => showLearn(name === 'Learn') }, name);
const scriptTab = tab('Script', true), learnTab = tab('Learn', false);
const updates = updateButton(), corner = h('div', { class: 'corner' }, updates.button);
root.before(h('div', { class: 'strip' }, h('div', { role: 'tablist', class: 'tabs', 'aria-label': 'Script or Learn' }, scriptTab, learnTab), corner)); root.after(over);
let learn: ReturnType<typeof learnView> | null = null;
async function showLearn(on: boolean, lesson?: string) {
  if (on && !learn) learn = learnView(over, await api.getSettings(), s => { showLearn(false); create(s); });
  if (on && lesson) learn!.open(lesson);
  if (on) writer?.quiet();
  over.hidden = !on; root.inert = on;
  scriptTab.setAttribute('aria-selected', String(!on)); learnTab.setAttribute('aria-selected', String(on));
  if (on) learn!.focus(); else writer?.focus();
}
nav.lesson = id => showLearn(true, id);
let writer: Writer | null = null, moving = false;

/** Leave the current screen only once everything on it is saved. */
async function go(next: () => Promise<void>) {
  if (moving) return;
  moving = true;
  try { if (writer) { await writer.close(); writer = null; } await next(); }
  catch { await attempt(async () => { throw new Error("Your latest changes couldn't be saved yet, so this script is staying open."); }); }
  finally { moving = false; }
}
const receive = () => importScript(open, writer ?? undefined);
const drawHome = () => home(root, open, () => create(), join, receive);
const showHome = () => go(drawHome);
const show = async (get: () => Promise<Opened>) => {
  const o = await attempt(get);
  if (o) writer = write(root, o, await api.getSettings(), showHome); else await drawHome();
};
const open = (id: string) => void go(() => show(() => api.open(id)));
const create = (s?: Script) => void go(() => show(() => api.create(s)));

async function join(code?: string) {
  const settings = await api.getSettings(), c = code ?? (await joinDialog(settings)); if (!c) return;
  const have = (await api.list()).find(s => s.code === c && !s.trashedAt);
  if (have) { open(have.id); return; }
  await go(async () => {
    await api.setJoin(c, true);
    writer = waitToJoin(root, c, settings, (o, s) => { writer = write(root, o, settings, showHome, s); }, showHome);
  });
}

const openWaiting = () => importScript(open, writer ?? undefined, api.takeFile);
api.onMenu(c => {
  if (c === 'update') { updates.look(true); return; }
  if (c === 'friends') { if (!document.querySelector('dialog[open]')) friends?.show(); return; }
  if (c === 'hidden') { toggleHidden(); return; }
  if (c === 'switch') { if (!document.querySelector('dialog[open]')) showLearn(over.hidden === true); return; }
  if (c.startsWith('zoom') && !over.hidden) return; // the page is not on show
  if (!over.hidden) { if (['undo', 'redo', 'find'].includes(c)) { learn!.menu(c); return; } showLearn(false); }
  if (writer?.menu(c)) return;
  if (c === 'new') create(); else if (c === 'home') showHome(); else if (c === 'import') receive(); else if (c === 'join') join(); else if (c === 'open-file') openWaiting();
  else if (c === 'undo' || c === 'redo') document.execCommand(c);
});
api.onFlush(async () => { await writer?.flush(); });
showHome().then(openWaiting);
let friends: Friends | null = null;
friendsList({ join: c => { showLearn(false); join(c); }, script: () => writer?.offer ?? null }).then(f => { friends = f; setFriends(f); corner.append(f.button); });
