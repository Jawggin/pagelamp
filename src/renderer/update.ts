// The Update button. It only appears when there is something newer.
import { api, ask, attempt, h, toast } from './ui';
export function updateButton() {
  let version = '', busy = false;
  const b = h('button', { type: 'button', class: 'update', hidden: true, onmousedown: (e: Event) => e.preventDefault(), onclick: () => offer() }, 'Update');
  async function look(asked = false) {
    if (busy) return;
    const u = asked ? await attempt(() => api.checkUpdate()) : await api.checkUpdate().catch(() => undefined);
    if (u) { version = u.version; b.hidden = false; b.textContent = `Update to ${version}`; if (asked) offer(); }
    else if (asked && u === null) toast(`You have the newest version (${api.app.version}).`);
  }
  async function offer() {
    if (busy || document.querySelector('dialog[open]')) return;
    if (!(await ask(`${api.app.name} ${version} is ready`, [h('p', {}, `You have ${api.app.version}. Updating saves your work, closes ${api.app.name}, and opens the new version. Your scripts are not touched.`), h('p', {}, h('button', { type: 'button', class: 'linkish', onclick: () => api.openUpdatePage() }, 'See what is new'))], 'Update now'))) return;
    busy = true; b.disabled = true; b.textContent = 'Downloading…';
    const ok = await attempt(() => api.installUpdate());
    if (ok) { b.textContent = 'Restarting…'; return; }
    busy = false; b.disabled = false; b.textContent = `Update to ${version}`;
  }
  api.onUpdateProgress(n => { b.textContent = n < 100 ? `Downloading ${n}%` : 'Checking…'; });
  setTimeout(() => look(), 1500); setInterval(() => look(), 12 * 3600e3);
  return { button: b, look };
}
