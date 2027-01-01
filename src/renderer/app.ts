import { home, importScript } from './home';
import { api, attempt, mac } from './ui';
import { waitToJoin } from './join';
import { joinDialog, setFriends } from './share';
import { type Friends, friendsList } from './friends';
import { Writer, write } from './write';
import type { Opened } from '../shared/api';
import type { Script } from '../shared/script';
import { learnView } from './learn';
import { EXAMPLES } from '../shared/lessons';
import { whereDialog } from './welcome';
import { readView } from './read';
import { ideaDialog } from './drawer';
import { starterDialog } from './starters';
import { shortcutsDialog } from './shortcuts';
import { goalDialog } from './goal';
import { colorsDialog, paint } from './colors';
import { updateButton } from './update';
import { h, nav, toggleHidden } from './ui';

const root = document.getElementById('app')!;
if (mac) document.body.classList.add('mac');
// Four sides. The others lie over the script, which stays exactly as it was underneath.
type Side = 'Script' | 'Board' | 'Read' | 'Learn';
const over = h('div', { id: 'learn', hidden: true }), boardOver = h('div', { id: 'board', hidden: true }), readOver = h('div', { id: 'read', hidden: true });
const tab = (name: Side, on: boolean) => h('button', { type: 'button', role: 'tab', 'aria-selected': on ? 'true' : 'false', onmousedown: (e: Event) => e.preventDefault(), onclick: () => show(name) }, name);
/** Left and right move between the tabs, like any set of tabs. */
const alongTabs = (e: KeyboardEvent) => { if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return; const all = Object.values(tabs).filter(t => !t.disabled), i = all.indexOf(e.target as HTMLButtonElement); if (i < 0) return; e.preventDefault(); const to = e.key === 'Home' ? all[0] : e.key === 'End' ? all.at(-1)! : all[(i + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length]; show(to.textContent as Side).then(() => to.focus()); };
const tabs = { Script: tab('Script', true), Board: tab('Board', false), Read: tab('Read', false), Learn: tab('Learn', false) };
let side: Side = 'Script';
const updates = updateButton(), corner = h('div', { class: 'corner' }, updates.button);
root.before(h('header', { class: 'strip' }, h('div', { role: 'tablist', class: 'tabs', 'aria-label': 'Parts of the app', onkeydown: alongTabs }, tabs.Script, tabs.Board, tabs.Read, tabs.Learn), corner)); root.after(boardOver, readOver, over);
let learn: ReturnType<typeof learnView> | null = null, read: ReturnType<typeof readView> | null = null;
const showLearn = (on: boolean, lesson?: string) => show(on ? 'Learn' : 'Script', lesson);
async function show(to: Side, lesson?: string) {
  if (to === 'Board' && !writer?.board) return;
  const on = to === 'Learn'; if (on && !learn) learn = learnView(over, await api.getSettings(), s => { showLearn(false); create(s); });
  if (on && lesson) learn!.open(lesson);
  if (to === 'Read') read ??= readView(readOver, s => { show('Script'); create(s); });
  if (to !== 'Script') { writer?.quiet(); document.body.classList.remove('focus'); }
  const was = side; side = to; over.hidden = !on; boardOver.hidden = to !== 'Board'; readOver.hidden = to !== 'Read'; root.inert = to !== 'Script';
  for (const [k, t] of Object.entries(tabs)) t.setAttribute('aria-selected', String(k === to));
  if (was === 'Board' && to !== 'Board') writer?.board?.show(false);
  if (on) learn!.focus(); else if (to === 'Read') read!.focus(); else if (to === 'Board') writer!.board!.show(true); else writer?.focus();
}
nav.lesson = id => showLearn(true, id);
nav.open = id => open(id);
nav.board = id => { show('Board'); writer?.board?.reveal(id); };
let writer: Writer | null = null, moving = false;
/** The Board belongs to whichever script is open. */
function setWriter(w: Writer | null) {
  if (side === 'Board') show('Script');
  document.body.classList.remove('focus'); writer = w; boardOver.replaceChildren(...(w?.board ? [w.board.el] : [])); tabs.Board.disabled = !w?.board; tabs.Board.title = w?.board ? '' : 'Open a script to see its board';
}
setWriter(null);

/** Leave the current screen only once everything on it is saved. */
async function go(next: () => Promise<void>) {
  if (moving) return;
  moving = true;
  try { if (writer) { await writer.close(); setWriter(null); } await next(); }
  catch (e) { console.warn('Could not leave this screen', e); await attempt(async () => { throw new Error("Your latest changes couldn't be saved yet, so this script is staying open."); }); }
  finally { moving = false; }
}
const receive = () => importScript(open, writer ?? undefined);
const drawHome = () => home(root, open, () => create(), join, receive, start, () => showLearn(true, EXAMPLES[0].id));
const showHome = () => go(drawHome);
const showScript = async (get: () => Promise<Opened>, plan = false) => {
  const o = await attempt(get);
  if (o) { setWriter(write(root, o, await api.getSettings(), showHome)); if (plan) writer!.plan?.(); } else await drawHome();
};
const open = (id: string) => void go(() => showScript(() => api.open(id)));
const start = async () => { const s = await starterDialog(); if (s) { await show('Script'); go(() => showScript(() => api.create(s), true)); } };
const create = (s?: Script) => void go(() => showScript(() => api.create(s)));

async function join(code?: string) {
  const settings = await api.getSettings(), c = code ?? (await joinDialog(settings)); if (!c) return;
  const have = (await api.list()).find(s => s.code === c && !s.trashedAt);
  if (have) { open(have.id); return; }
  await go(async () => {
    await api.setJoin(c, true);
    setWriter(waitToJoin(root, c, settings, (o, s) => { setWriter(write(root, o, settings, showHome, s)); }, showHome));
  });
}

const openWaiting = () => importScript(open, writer ?? undefined, api.takeFile);
api.onMenu(c => {
  if (c === 'update') { updates.look(true); return; }
  if (c === 'friends') { if (!document.querySelector('dialog[open]')) friends?.show(); return; }
  if (c === 'colors') { if (!document.querySelector('dialog[open]')) colorsDialog(); return; }
  if (c === 'hidden') { toggleHidden(); return; }
  if (c === 'switch') { if (!document.querySelector('dialog[open]')) showLearn(over.hidden === true); return; }
  if (c === 'board') { if (!document.querySelector('dialog[open]')) show(side === 'Board' ? 'Script' : 'Board'); return; }
  if (c === 'shortcuts') { if (!document.querySelector('dialog[open]')) shortcutsDialog(); return; }
  if (c === 'where') { if (!document.querySelector('dialog[open]')) { const back = document.activeElement as HTMLElement | null; whereDialog().then(() => back?.focus({ preventScroll: true })); } return; }
  if (c === 'goal') { if (!document.querySelector('dialog[open]')) goalDialog().then(s => { if (s) writer?.goal?.(s); }); return; }
  if (c === 'idea') { if (!document.querySelector('dialog[open]')) { const back = document.activeElement as HTMLElement | null; ideaDialog().then(() => back?.focus({ preventScroll: true })); } return; }
  if (c === 'start') { if (!document.querySelector('dialog[open]')) start(); return; }
  if (c === 'scripts') { if (!document.querySelector('dialog[open]')) show(side === 'Read' ? 'Script' : 'Read'); return; }
  if (side === 'Read') { if (/^(zoom|undo|redo|focus|find|replace)/.test(c)) { if (c === 'undo' || c === 'redo') document.execCommand(c); return; } show('Script'); }
  if (side === 'Board') { if (writer!.board!.menu(c)) return; show('Script'); }
  if (c.startsWith('zoom') && !over.hidden) return; // the page is not on show
  if (!over.hidden) { if (['undo', 'redo', 'find'].includes(c)) { learn!.menu(c); return; } showLearn(false); }
  if (writer?.menu(c)) return;
  if (c === 'new') create(); else if (c === 'home') showHome(); else if (c === 'import') receive(); else if (c === 'join') join(); else if (c === 'open-file') openWaiting();
  else if (c === 'undo' || c === 'redo') document.execCommand(c);
});
api.onFlush(async () => { await writer?.flush(); });
api.getSettings().then(s => paint(s.accent));
showHome().then(openWaiting);
let friends: Friends | null = null;
friendsList({ join: c => { showLearn(false); join(c); }, script: () => writer?.offer ?? null }).then(f => { friends = f; setFriends(f); corner.append(f.button); });
