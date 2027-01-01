// The Versions window: save a named draft, see what changed since, and go back.
import type * as Y from 'yjs';
import { type SceneChange, byScene, compareWords } from '../shared/compare';
import { type Block, textOf, upper } from '../shared/script';
import { MAX_NAME, type Version, goBack } from '../shared/versions';
import { load, readBlocks } from '../shared/ydoc';
import { ago, api, ask, askText, attempt, btn, h, icon, key, menu, plural, toast } from './ui';

export interface VersionTools { id: string; doc: Y.Doc; state: () => Uint8Array; pages: () => number; open: (id: string) => void; before: () => void; after: () => void }
const dayName = (d: string) => new Date(d + 'T12:00').toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

export async function saveVersion(o: VersionTools, name?: string): Promise<Version | undefined> {
  const n = name ?? (await askText('Save a version', `Draft, ${new Date().toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}`, 'Save', 'Name')); if (!n) return undefined;
  const v = await attempt(() => api.saveVersion(o.id, o.state(), { name: n, pages: o.pages() })); if (v && !name) toast(`Saved “${v.name}”. Find it under ⋯, Versions.`); return v;
}
export function versionsDialog(o: VersionTools): Promise<void> {
  return new Promise(done => {
    const body = h('div', { class: 'versions-body' }), d = h('dialog', { class: 'versions', 'aria-label': 'Versions', onclose: () => { d.remove(); done(); } }, body); document.body.append(d); d.showModal(); list();

    async function list() {
      const all = (await attempt(() => api.versions(o.id))) ?? [], days = (await attempt(() => api.backups(o.id))) ?? [], name = h('input', { type: 'text', placeholder: 'Name this draft, like “Before the new ending”', 'aria-label': 'Name this draft', maxlength: MAX_NAME, autofocus: true });
      const row = (id: string, title: string, about: string, more?: (e: MouseEvent) => void) => h('li', { class: 'version', 'data-id': id }, h('div', { class: 'version-name' }, h('span', { class: 'film-title' }, title), h('span', { class: 'soft' }, about)), btn('Compare', 'See what has changed since', () => show(id, title)), more ? btn(icon('more'), `More for ${title}`, more, { class: 'quiet' }) : btn('Open a copy', '', () => copy(id), { class: 'quiet' }));
      const save = async (e: Event) => { e.preventDefault(); const t = name.value.trim(); if (!t) { name.focus(); return; } if (await saveVersion(o, t)) await list(); };
      body.replaceChildren(h('h2', {}, 'Versions'), h('p', {}, 'Save your script as it is now, then change anything you like. Versions stay on this computer.'), h('form', { class: 'row', onsubmit: save }, name, h('button', { type: 'submit', class: 'primary' }, 'Save this draft')),
        all.length ? h('ul', { class: 'version-list' }, all.map(v => row(v.id, v.name, `${ago(v.at)}${v.pages ? ` · ${plural(v.pages, 'page')}` : ''}`, e => menu(e.currentTarget as HTMLElement, [
          { label: 'Go back to this…', do: () => back(v.id, v.name) }, { label: 'Open as a separate script', do: () => copy(v.id) }, { label: 'Rename…', do: async () => { const t = await askText('Rename version', v.name, 'Rename'); if (t) { await attempt(() => api.renameVersion(o.id, v.id, t)); await list(); } } }, null,
          { label: 'Delete…', danger: true, do: async () => { if (await attempt(() => api.deleteVersion(o.id, v.id))) await list(); } }])))) : h('p', { class: 'soft none-yet' }, 'No versions yet.'),
        ...(days.length ? [h('details', { class: 'auto' }, h('summary', {}, `Automatic backups (${days.length})`), h('p', { class: 'soft' }, 'Pagelamp keeps one from each of your last ten writing days, as the script stood before you wrote.'.replace('Pagelamp', api.app.name)), h('ul', { class: 'version-list' }, days.map(x => row(x, dayName(x), 'before that day’s writing'))))] : []),
        h('div', { class: 'dialog-buttons' }, h('button', { type: 'button', onclick: () => d.close() }, 'Done')));
      name.focus();
    }
    async function copy(which: string) { const i = await attempt(() => api.openOlder(o.id, which)); if (i) { d.close(); o.open(i.id); } }
    async function back(which: string, title: string) {
      if (!(await ask(`Go back to “${title}”?`, [h('p', {}, 'Your script will read as it did then. Today’s draft is saved as a version first, so you can always return to it. Notes, pictures and the Board stay.')], 'Go back'))) return;
      const old = await attempt(async () => load(await api.olderCopy(o.id, which))); if (!old) return;
      if (!(await saveVersion(o, title.startsWith('Before going back') ? 'Before going back again' : `Before going back to “${title}”`.slice(0, MAX_NAME)))) return; // no safety copy, no going back
      o.before(); const ok = goBack(o.doc, old); o.after(); d.close(); toast(ok ? `Back to “${title}”. Today’s draft is saved in Versions. ${key('Mod+Z')} undoes this.` : 'That version could not be used.', !ok);
    }
    async function show(which: string, title: string) {
      const old = await attempt(async () => load(await api.olderCopy(o.id, which))); if (!old) return;
      const a = readBlocks(old), b = readBlocks(o.doc), changes = byScene(a, b), n = (k: SceneChange['kind']) => changes.filter(c => c.kind === k).length, said = [n('changed') && `${plural(n('changed'), 'scene')} changed`, n('new') && `${n('new')} new`, n('cut') && `${n('cut')} cut`, n('moved') && `${n('moved')} moved`].filter(Boolean).join(', ');
      body.replaceChildren(h('h2', {}, `Since “${title}”`), h('p', { class: 'compare-sum', role: 'status' }, said ? `${said}.` : 'Nothing has changed in the script.'), ...(changes.length ? [h('p', { class: 'soft compare-key' }, h('ins', {}, 'Added since'), ' ', h('del', {}, 'Cut since'))] : []),
        h('div', { class: 'compare', tabindex: '0', role: 'region', 'aria-label': 'What changed' }, changes.map(c => scene(c, a, b))),
        h('div', { class: 'dialog-buttons' }, h('button', { type: 'button', onclick: () => list() }, 'Back to versions'), h('span', { class: 'fill' }), /^\d{4}-/.test(which) && which.length === 10 ? h('button', { type: 'button', onclick: () => copy(which) }, 'Open a copy') : h('button', { type: 'button', disabled: !changes.length, onclick: () => back(which, title) }, 'Go back to this…'), h('button', { type: 'button', class: 'primary', onclick: () => d.close() }, 'Done')));
      (body.querySelector('.compare') as HTMLElement).focus();
    }
  });
}
const LABEL = { new: 'New scene', cut: 'Cut', moved: 'Moved, not changed', changed: '' };
function scene(c: SceneChange, a: Block[], b: Block[]) {
  const line = (x: Block, inside: (Node | string)[], cls = '') => h('p', { 'data-el': x.el, class: cls }, inside), caps = (x: Block, t: string) => (['scene', 'character', 'transition'].includes(x.el) ? upper(t) : t), out: (Node | null)[] = []; let hid = 0;
  const near = (i: number) => c.ops.slice(Math.max(0, i - 1), i + 2).some(o => o.kind !== 'same');
  c.ops.forEach((o, i) => {
    if (i === 0 && o.kind !== 'change' && (o.kind === 'cut' ? a[o.a] : b[o.b]).el === 'scene') return; // it is the title above
    if (o.kind === 'same') { if (!near(i)) { hid++; return; } }
    if (hid) { out.push(h('p', { class: 'skipped' }, '· · ·')); hid = 0; }
    if (o.kind === 'same') out.push(line(b[o.b], [caps(b[o.b], textOf(b[o.b]))])); else if (o.kind === 'add') out.push(line(b[o.b], [h('ins', {}, caps(b[o.b], textOf(b[o.b])) || ' ')])); else if (o.kind === 'cut') out.push(line(a[o.a], [h('del', {}, caps(a[o.a], textOf(a[o.a])) || ' ')]));
    else { const x = caps(a[o.a], textOf(a[o.a])), y = caps(b[o.b], textOf(b[o.b])); out.push(line(b[o.b], x === y ? [h('ins', {}, y)] : compareWords(x, y).map(w => (w.kind === 'same' ? w.text : h(w.kind === 'add' ? 'ins' : 'del', {}, w.text))))); }
  });
  return h('section', { class: 'compare-scene', 'data-kind': c.kind }, h('h3', {}, upper(c.title) || 'Before the first scene', LABEL[c.kind] && h('span', { class: 'card-part' }, LABEL[c.kind])), out);
}
