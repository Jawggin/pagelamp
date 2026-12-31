import { home, importScript } from './home';
import { api, attempt, mac } from './ui';
import { waitToJoin } from './join';
import { joinDialog } from './share';
import { Writer, write } from './write';
import type { Opened } from '../shared/api';

const root = document.getElementById('app')!;
if (mac) document.body.classList.add('mac');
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
const drawHome = () => home(root, open, create, join, receive);
const showHome = () => go(drawHome);
const show = async (get: () => Promise<Opened>) => {
  const o = await attempt(get);
  if (o) writer = write(root, o, await api.getSettings(), showHome); else await drawHome();
};
const open = (id: string) => void go(() => show(() => api.open(id)));
const create = () => void go(() => show(() => api.create()));

async function join(code?: string) {
  const settings = await api.getSettings(), c = code ?? (await joinDialog(settings)); if (!c) return;
  const have = (await api.list()).find(s => s.code === c && !s.trashedAt);
  if (have) { open(have.id); return; }
  await go(async () => {
    await api.setJoin(c, true);
    writer = waitToJoin(root, c, settings, (o, s) => { writer = write(root, o, settings, showHome, s); }, showHome);
  });
}

api.onMenu(c => {
  if (writer?.menu(c)) return;
  if (c === 'new') create(); else if (c === 'home') showHome(); else if (c === 'import') receive(); else if (c === 'join') join();
  else if (c === 'undo' || c === 'redo') document.execCommand(c);
});
api.onFlush(async () => { await writer?.flush(); });
showHome();
