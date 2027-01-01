import type { Api } from '../shared/api';
export const api = (window as unknown as { api: Api }).api;
export const mac = api.app.platform === 'darwin';
export const key = (k: string) => (mac ? k.replace('Mod+', '⌘').replace('Shift+', '⇧') : k.replace('Mod', 'Ctrl'));

type Kid = Node | string | null | undefined | false;
type Props = Record<string, any>;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: (Kid | Kid[])[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) (e as any)[k.toLowerCase()] = v;
    else if (k === 'class') e.className = v;
    else if (k === 'value' || k === 'checked') (e as any)[k] = v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  e.append(...(kids.flat().filter(x => x !== null && x !== undefined && x !== false) as (Node | string)[]));
  return e;
}
/** A button that never steals the cursor from the script. */
export const btn = (label: string | Node, tip: string, onclick: (e: MouseEvent) => void, props: Props = {}) =>
  h('button', { type: 'button', 'data-tip': tip || undefined, 'aria-label': typeof label === 'string' && label.length > 2 ? undefined : tip, onmousedown: (e: Event) => e.preventDefault(), onclick, ...props }, label);

const PATHS: Record<string, string> = {
  check: 'M2.5 4h6M2.5 8h4M2.5 12h3.5M8.5 10.5l2 2 3.5-5', drawer: 'M2.5 8.5 4.3 3.5h7.4l1.8 5v4h-11zM2.5 8.5h3.2l.8 1.6h3l.8-1.6h3.2', people: 'M8 7.5a2.4 2.4 0 1 0 0-4.8 2.4 2.4 0 0 0 0 4.8ZM3.2 13.2c.4-2.4 2.3-3.8 4.8-3.8s4.4 1.4 4.8 3.8', cards: 'M2.5 3.5h4.5v4h-4.5zM9 3.5h4.5v4H9zM2.5 9.5h4.5v3h-4.5zM9 9.5h4.5v3H9z', picture: 'M2.5 3.5h11v9h-11zM3 11.5l3-3.2 2.2 2.2 2-2 2.8 3M6 6.3h.01', back: 'M10 3 5 8l5 5', undo: 'M6 3 3 6l3 3M3 6h6.5a3.5 3.5 0 0 1 0 7H6', redo: 'm10 3 3 3-3 3m3-3H6.5a3.5 3.5 0 0 0 0 7H10',
  sound: 'M3 6v4h2.5L9 13V3L5.5 6zM11.5 5.5a3.5 3.5 0 0 1 0 5M13 3.5a6.3 6.3 0 0 1 0 9',
  find: 'M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10Zm3.6-1.4L14 14', more: 'M3 8h.01M8 8h.01M13 8h.01', plus: 'M8 3v10M3 8h10', close: 'm4 4 8 8M12 4l-8 8', up: 'm4 10 4-4 4 4', down: 'm4 6 4 4 4-4', side: 'M2.5 3.5h11v9h-11zM6.5 3.5v9',
};
export function icon(n: string) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('class', 'icon' + (n === 'more' ? ' icon-more' : '')); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', PATHS[n]); s.append(p); return s;
}

/** Read out by a screen reader. It has to be on the page before the words arrive, and inside the open window if there is one. */
const spoken = h('div', { class: 'hidden-text', role: 'status' });
export function speak(text: string) { (document.querySelector('dialog[open]') ?? document.body).append(spoken); spoken.textContent = ''; setTimeout(() => { spoken.textContent = text; }, 60); }
export function toast(text: string, bad = false) {
  document.querySelector('.toast')?.remove();
  const t = h('div', { class: 'toast' + (bad ? ' bad' : '') }, text); speak(text);
  t.setAttribute('popover', 'manual'); document.body.append(t); t.showPopover(); // above any open window
  setTimeout(() => { t.classList.add('leaving'); setTimeout(() => t.remove(), 160); }, bad ? 7000 : 4000);
}
/** Run something the user asked for, and say so plainly if it fails. */
export const attempt = async <T>(f: () => Promise<T>): Promise<T | undefined> => {
  try { return await f(); } catch (e) { toast(String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']*': (Error: )?/, ''), true); return undefined; }
};

export interface Item { label: string | Node; do: () => void; checked?: boolean; danger?: boolean; hint?: string }
let closeOpen: (() => void) | null = null, openFor: HTMLElement | null = null;
export function menu(anchor: HTMLElement, items: (Item | null)[]) {
  const again = openFor === anchor; closeOpen?.(); if (again) return;
  const back = document.activeElement as HTMLElement | null;
  const el = h('div', { class: 'menu', role: 'menu' }, items.map(i => i
    ? h('button', { role: 'menuitem', type: 'button', class: i.danger ? 'danger' : '', onclick: () => { close(); i.do(); } }, h('span', { class: 'tick' }, i.checked ? '✓' : ''), i.label, i.hint && h('span', { class: 'menu-note' }, i.hint))
    : h('hr')));
  (anchor.closest('dialog') ?? document.body).append(el); // a window covers everything outside it
  const r = anchor.getBoundingClientRect();
  el.style.left = `${Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8))}px`;
  el.style.top = `${r.bottom + 6 + el.offsetHeight > innerHeight ? Math.max(8, r.top - el.offsetHeight - 6) : r.bottom + 6}px`;
  const away = (e: Event) => { if (!el.contains(e.target as Node) && !anchor.contains(e.target as Node)) close(); };
  const keys = (e: KeyboardEvent) => {
    const b = [...el.querySelectorAll('button')], at = b.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') { close(); back?.focus(); }
    else if (e.key === 'ArrowDown') b[(at + 1) % b.length].focus();
    else if (e.key === 'ArrowUp') b[(at - 1 + b.length) % b.length].focus();
    else return;
    e.preventDefault(); e.stopPropagation();
  };
  const close = () => { el.remove(); document.removeEventListener('mousedown', away, true); document.removeEventListener('keydown', keys, true); closeOpen = null; openFor = null; };
  document.addEventListener('mousedown', away, true); document.addEventListener('keydown', keys, true);
  closeOpen = close; openFor = anchor;
}
/** A small form in a window. Resolves when it is submitted, or null if dismissed. */
export function ask(title: string, body: (Kid | Kid[])[], ok: string, extra = ''): Promise<boolean> {
  return new Promise(done => {
    const form = h('form', { method: 'dialog', onsubmit: (e: Event) => { e.preventDefault(); d.close('ok'); } }, title && h('h2', {}, title), ...body,
      h('div', { class: 'dialog-buttons' }, h('button', { type: 'button', onclick: () => d.close('') }, 'Cancel'), h('button', { type: 'submit', class: 'primary' }, ok)));
    const d = h('dialog', { class: extra, 'aria-label': title, onclose: () => { done(d.returnValue === 'ok'); d.remove(); } }, form);
    document.body.append(d); d.showModal();
    const first = d.querySelector('[autofocus],input,select') as HTMLElement | null;
    first?.focus(); if (first instanceof HTMLInputElement && first.type === 'text') first.select();
  });
}
export async function askText(title: string, value: string, ok: string, placeholder = '') {
  const input = h('input', { type: 'text', value, placeholder, 'aria-label': title, required: true, maxlength: 200 });
  return (await ask(title, [input], ok)) && input.value.trim() ? input.value.trim() : null;
}
export function ago(t: number) {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`;
  if (m < 60 * 24) { const n = Math.round(m / 60); return `${n} hour${n === 1 ? '' : 's'} ago`; }
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

// ---------- explanations on hover, with a way into the matching lesson ----------
export const nav = { open: (_script: string) => {}, lesson: (_id: string) => {}, board: (_item: string) => {} };
let tip: HTMLElement | null = null, tipFor: Element | null = null, tipTimer = 0;
const hideTip = () => { clearTimeout(tipTimer); tip?.remove(); tip = null; tipFor = null; };
document.addEventListener('mouseover', e => {
  const over = e.target as Element, on = over.closest?.('[data-tip]') ?? null;
  clearTimeout(tipTimer);
  if (tip && (tip.contains(over) || on === tipFor)) return;
  tipTimer = window.setTimeout(() => {
    hideTip(); if (!on?.isConnected) return;
    const lesson = on.closest('.practice') ? null : on.getAttribute('data-lesson'); // no wandering off mid-practice
    tip = h('div', { class: 'tip', role: 'tooltip' }, on.getAttribute('data-tip'), lesson && h('button', { type: 'button', onmousedown: (x: Event) => x.preventDefault(), onclick: () => { hideTip(); nav.lesson(lesson); } }, 'See the lesson'));
    tipFor = on; document.body.append(tip);
    const r = on.getBoundingClientRect(); tip.style.left = `${Math.max(8, Math.min(r.left, innerWidth - tip.offsetWidth - 8))}px`; tip.style.top = `${r.bottom + 6}px`;
  }, on ? 350 : 250);
});
document.addEventListener('mousedown', e => { if (!tip?.contains(e.target as Node)) hideTip(); }, true);
document.addEventListener('keydown', hideTip, true);
document.documentElement.addEventListener('mouseleave', hideTip);

/** On this computer only. It asks the system to hide the window; it cannot stop a camera, or a co-writer's own screenshots. */
export async function toggleHidden() {
  const on = !(await api.getSettings()).hidden; if ((await attempt(() => api.setSettings({ hidden: on }))) === undefined) return;
  toast(on ? `Most screenshots and screen sharing on this computer will leave ${api.app.name} out. It is not a guarantee.` : `${api.app.name} shows up in screenshots and screen sharing again.`);
}
