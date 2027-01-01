// Choosing the app's color: ready-made ones, two sliders, or an exact code. The app changes as you try.
import { ORIGINAL, PRESETS, fromHsl, readHex, shades, toHsl } from '../shared/colors';
import { api, ask, attempt, h } from './ui';

/** Color the whole app. An empty color is the original one. */
export function paint(color: string) {
  const s = document.documentElement.style, c = readHex(color), names = ['--accent', '--accent-bg', '--accent-ink'];
  if (!c) { names.forEach(n => s.removeProperty(n)); return; }
  const day = shades(c, false), night = shades(c, true); [[day.accent, night.accent], [day.tint, night.tint], [day.ink, night.ink]].forEach(([a, b], i) => s.setProperty(names[i], `light-dark(${a}, ${b})`));
}
export async function colorsDialog() {
  const was = (await api.getSettings()).accent; let now = was;
  const slider = (label: string, max: number, cls: string) => h('input', { type: 'range', min: 0, max, step: 1, class: cls, 'aria-label': label, oninput: () => slide() });
  const hue = slider('Color', 359, 'slide hue'), strength = slider('Strength', 100, 'slide strength'), code = h('input', { type: 'text', class: 'hex', 'aria-label': 'Color code', maxlength: 7, spellcheck: 'false', oninput: () => {
    const c = readHex(code.value); code.setCustomValidity(c ? '' : 'A color code is # and six letters or numbers, like #f2c94c.'); if (c) { now = c; show(false); } } });
  const chips = PRESETS.map(([name, c]) => h('button', { type: 'button', class: 'chip', title: name, 'aria-label': name, style: `--chip:${c || ORIGINAL}`, onclick: () => { now = c; show(true); } }));
  function show(writeCode: boolean) {
    const c = now || ORIGINAL, x = toHsl(c); if (x.s) hue.value = String(Math.round(x.h) % 360); strength.value = String(Math.round(x.s));
    if (writeCode) { code.value = c; code.setCustomValidity(''); } look();
  }
  function slide() { const l = Math.min(72, Math.max(45, toHsl(now || ORIGINAL).l)); now = fromHsl(+hue.value, +strength.value, l); code.value = now; code.setCustomValidity(''); look(); }
  function look() { strength.style.setProperty('--full', `hsl(${hue.value} 100% 58%)`); chips.forEach((b, i) => b.setAttribute('aria-pressed', String(PRESETS[i][1] === now))); paint(now); }
  show(true);
  const ok = await ask('Colors', [h('div', { class: 'chips', role: 'group', 'aria-label': 'Ready-made colors' }, chips), h('label', { class: 'field' }, 'Color', hue), h('label', { class: 'field' }, 'Strength', strength), h('label', { class: 'field' }, 'Color code', code),
    h('p', { class: 'note' }, 'Very light or dark colors are adjusted a little, so words stay easy to read. Only you see this.')], 'Save', 'colors');
  if (!ok || (await attempt(() => api.setSettings({ accent: now }))) === undefined) paint(was);
}
