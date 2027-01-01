import type { ScriptInfo, Sort } from '../shared/api';
import { ago, api, ask, askText, attempt, btn, h, icon, menu, plural, toast } from './ui';
import { welcome } from './welcome';

let showTrash = false, looking = '';
const SORTS: Record<Sort, [string, (a: ScriptInfo, b: ScriptInfo) => number]> = { edited: ['Last edited', (a, b) => b.updated - a.updated], new: ['Newest', (a, b) => b.created - a.created], title: ['Title', (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' })], long: ['Longest', (a, b) => b.pages - a.pages] };
export async function home(root: HTMLElement, open: (id: string) => void, create: () => void, join: (code?: string) => void, receive: () => void, start: () => void, example: () => void) {
  document.title = api.app.name;
  const all = (await attempt(() => api.list())) ?? [];
  const live = all.filter(s => !s.trashedAt), trash = all.filter(s => s.trashedAt);
  if (!trash.length) showTrash = false;
  const again = () => home(root, open, create, join, receive, start, example), joins = (await attempt(() => api.joins())) ?? [];
  const run = (f: () => Promise<unknown>) => attempt(f).then(again);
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
        h('span', { class: 'card-title' }, s.title), h('span', { class: 'card-info' }, `${plural(s.pages, 'page')} · ${s.code ? 'shared · ' : ''}${showTrash ? 'deleted ' + ago(s.trashedAt!) : 'edited ' + ago(s.updated)}`)),
      h('button', { type: 'button', class: 'quiet card-more', 'aria-label': `Options for ${s.title}`, onclick: actions }, icon('more')));
  };
  const shown = showTrash ? trash : live, tidy = !showTrash && live.length > 1; if (!tidy) looking = '';
  const settings = await api.getSettings(), list = h('ul', { class: 'cards' }), none = h('p', { class: 'soft no-match', hidden: true });
  const fill = () => { const q = looking.trim().toLocaleLowerCase(), some = shown.filter(s => s.title.toLocaleLowerCase().includes(q)); if (tidy) some.sort(SORTS[settings.sort][1]); list.replaceChildren(...some.map(card)); none.hidden = some.length > 0; none.textContent = `No script called “${looking.trim()}”.`; };
  const box = h('input', { type: 'text', class: 'home-find', placeholder: 'Find a script', 'aria-label': 'Find a script', value: looking, oninput: () => { looking = box.value; fill(); }, onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') (list.querySelector('.card-open') as HTMLElement | null)?.click(); if (e.key === 'Escape') { box.value = looking = ''; fill(); } } });
  const order = h('select', { 'aria-label': 'Sort by', onchange: () => { settings.sort = order.value as Sort; fill(); attempt(() => api.setSettings({ sort: settings.sort })); } }, (Object.keys(SORTS) as Sort[]).map(k => h('option', { value: k, selected: k === settings.sort }, SORTS[k][0])));
  fill();
  root.replaceChildren(h('div', { class: 'home' }, h('div', { class: 'drag' }),
    h('main', {}, !all.length && !joins.length ? welcome({ create, start, receive, join: () => join(), example }) : [
      h('header', {}, h('h1', {}, showTrash ? 'Trash' : 'My scripts'),
        showTrash ? btn('Back to my scripts', '', () => { showTrash = false; again(); }) : [btn('Import', 'Open a Final Draft, Fountain or co-writer’s script file', receive), btn('Join a script', 'Use a code from your co-writer', () => join()), btn('Story shapes', 'Start with a few cards and a question on each', start), h('button', { type: 'button', class: 'primary', autofocus: true, onclick: create }, 'New script')]),
      !showTrash && joins.map(c => h('div', { class: 'card joining' }, h('button', { type: 'button', class: 'card-open', onclick: () => join(c) }, h('span', { class: 'card-title' }, 'A script you are joining'), h('span', { class: 'card-info' }, 'Open this when your co-writer is online')))),
      tidy && h('div', { class: 'home-tools' }, box, order), shown.length ? [list, none] : h('div', { class: 'none' }, h('p', {}, 'Nothing here yet.'), h('button', { type: 'button', class: 'primary big', onclick: create }, 'Write your first script'), h('p', {}, h('button', { type: 'button', class: 'linkish', onclick: start }, 'Or start from a story shape'))),
      !showTrash && trash.length > 0 && h('button', { type: 'button', class: 'quiet trash-link', onclick: () => { showTrash = true; again(); } }, `Trash (${trash.length})`)].flat())));
  if (document.activeElement === document.body) (root.querySelector('[autofocus]') as HTMLElement | null)?.focus({ preventScroll: true });
}
export async function importScript(open: (id: string) => void, here?: { id: string; merge(s: Uint8Array): void }, get = api.importFile) {
  const r = await attempt(() => get()); if (!r) return;
  if (r.merged) {
    if (here?.id === r.info.id) here.merge(r.merged); else open(r.info.id);
    toast('Your co-writer’s changes are in.'); return;
  }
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
