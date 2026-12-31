import { home, importScript } from './home';
import { api, attempt, mac } from './ui';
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
const showHome = () => go(() => home(root, open, create));
const show = async (get: () => Promise<Opened>) => {
  const o = await attempt(get);
  if (o) writer = write(root, o, await api.getSettings(), showHome); else await home(root, open, create);
};
const open = (id: string) => void go(() => show(() => api.open(id)));
const create = () => void go(() => show(() => api.create()));

api.onMenu(c => {
  if (writer?.menu(c)) return;
  if (c === 'new') create(); else if (c === 'home') showHome(); else if (c === 'import') importScript(open);
  else if (c === 'undo' || c === 'redo') document.execCommand(c);
});
api.onFlush(async () => { await writer?.flush(); });
showHome();
