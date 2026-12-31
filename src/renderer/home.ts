import type { ScriptInfo } from '../shared/api';
import { ago, api, ask, askText, attempt, btn, h, icon, menu, plural, toast } from './ui';

let showTrash = false;
export async function home(root: HTMLElement, open: (id: string) => void, create: () => void) {
  document.title = api.app.name;
  const all = (await attempt(() => api.list())) ?? [];
  const live = all.filter(s => !s.trashedAt), trash = all.filter(s => s.trashedAt);
  if (!trash.length) showTrash = false;
  const again = () => home(root, open, create);
  const run = (f: () => Promise<unknown>) => attempt(f).then(again);
  const doImport = () => importScript(open);
  const card = (s: ScriptInfo) => {
    const actions = (e: MouseEvent) => menu(e.currentTarget as HTMLElement, showTrash ? [
      { label: 'Put back', do: () => run(() => api.restore(s.id)) }, null, { label: 'Remove for good…', danger: true, do: () => run(() => api.deleteForever(s.id)) },
    ] : [
      { label: 'Open', do: () => open(s.id) },
      { label: 'Rename…', do: async () => { const t = await askText('Rename script', s.title, 'Rename'); if (t) run(() => api.rename(s.id, t)); } },
      { label: 'Duplicate', do: () => run(() => api.duplicate(s.id)) },
      { label: 'Backups…', do: () => backups(s, open) }, null,
      { label: 'Delete', danger: true, do: () => run(async () => { await api.trash(s.id); toast(`“${s.title}” is in the trash. You can put it back.`); }) },
    ]);
    return h('li', { class: 'card' },
      h('button', { type: 'button', class: 'card-open', disabled: showTrash, onclick: () => open(s.id) },
        h('span', { class: 'card-title' }, s.title), h('span', { class: 'card-info' }, `${plural(s.pages, 'page')} · ${showTrash ? 'deleted ' + ago(s.trashedAt!) : 'edited ' + ago(s.updated)}`)),
      h('button', { type: 'button', class: 'quiet card-more', 'aria-label': `Options for ${s.title}`, onclick: actions }, icon('more')));
  };
  const shown = showTrash ? trash : live;
  root.replaceChildren(h('div', { class: 'home' }, h('div', { class: 'drag' }),
    h('main', {},
      h('header', {}, h('h1', {}, showTrash ? 'Trash' : 'My scripts'),
        showTrash ? btn('Back to my scripts', '', () => { showTrash = false; again(); }) : [btn('Import', 'Open a Fountain or Final Draft file', doImport), h('button', { type: 'button', class: 'primary', autofocus: true, onclick: create }, 'New script')]),
      shown.length ? h('ul', { class: 'cards' }, shown.map(card)) : h('div', { class: 'none' }, h('p', {}, 'Nothing here yet.'), h('button', { type: 'button', class: 'primary big', onclick: create }, 'Write your first script')),
      !showTrash && trash.length > 0 && h('button', { type: 'button', class: 'quiet trash-link', onclick: () => { showTrash = true; again(); } }, `Trash (${trash.length})`))));
}
export async function importScript(open: (id: string) => void) {
  const r = await attempt(() => api.importFile()); if (!r) return;
  open(r.info.id);
  if (r.skipped) toast('Imported. Private notes and outline headings were left out.');
}
async function backups(s: ScriptInfo, open: (id: string) => void) {
  const days = (await attempt(() => api.backups(s.id))) ?? [];
  if (!days.length) { toast('No backups yet. One is made each day you write.'); return; }
  const pick = h('select', { 'aria-label': 'Backup day' }, days.map(d => h('option', { value: d }, new Date(d + 'T12:00').toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }))));
  if (await ask('Open a backup', [h('p', {}, 'Each one is how the script stood before you wrote that day. It opens as a separate copy.'), pick], 'Open a copy')) {
    const i = await attempt(() => api.openBackup(s.id, pick.value)); if (i) open(i.id);
  }
}
