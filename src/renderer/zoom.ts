// Makes the page bigger or smaller on screen. It only scales the finished picture of the page, so lines and pages break exactly where they did.
import { btn, h, key, menu } from './ui';
const WIDTH = 816, EDGE = 28, STEPS = [.5, .75, .9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const clamp = (z: number) => Math.min(3, Math.max(.5, Math.round(z * 100) / 100));
/** Screen pixels per page pixel. Anything placed on the sheet from screen positions divides by this. */
export const scaleOf = (sheet: HTMLElement) => sheet.getBoundingClientRect().width / sheet.offsetWidth || 1;

export function pageZoom(sheet: HTMLElement, scroller: HTMLElement, start: number, o: { save: (z: number) => void; focus: () => void }) {
  const paper = h('div', { class: 'paper' }); let z = clamp(start || 1), timer = 0;
  sheet.replaceWith(paper); paper.append(sheet);
  const size = () => { paper.style.width = `${WIDTH * z}px`; paper.style.height = `${sheet.offsetHeight * z}px`; };
  const label = h('button', { type: 'button', class: 'quiet zoom-now', 'data-tip': 'Page size', onmousedown: (e: Event) => e.preventDefault(), onclick: () => menu(label, [{ label: 'Fit the window', do: () => pick(fit()) }, null, ...[.75, 1, 1.25, 1.5, 2].map(n => ({ label: `${n * 100}%`, checked: z === n, do: () => pick(n) }))]) });
  const draw = () => { sheet.style.transform = z === 1 ? '' : `scale(${z})`; size(); label.textContent = `${Math.round(z * 100)}%`; label.setAttribute('aria-label', `Page size, ${label.textContent}`); };
  /** Keeps whatever is at this spot (the middle, unless told) where it is. */
  function set(to: number, at?: { x: number; y: number }) {
    to = clamp(to); if (to === z) return;
    const s = scroller.getBoundingClientRect(), x = at?.x ?? s.left + s.width / 2, y = at?.y ?? s.top + s.height / 2, was = sheet.getBoundingClientRect(), px = (x - was.left) / z, py = (y - was.top) / z;
    z = to; draw();
    const now = sheet.getBoundingClientRect(); scroller.scrollLeft += now.left + px * z - x; scroller.scrollTop += now.top + py * z - y;
    clearTimeout(timer); timer = window.setTimeout(() => o.save(z), 400);
  }
  const fit = () => (scroller.clientWidth - 2 * EDGE) / WIDTH, pick = (n: number) => { set(n); o.focus(); };
  const step = (by: 1 | -1) => set(by > 0 ? STEPS.find(s => s > z + .001) ?? 3 : [...STEPS].reverse().find(s => s < z - .001) ?? .5);
  // Pinching on a trackpad arrives as a wheel turn with Ctrl held. Ctrl and a mouse wheel does the same.
  scroller.addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); raw = clamp(z) === clamp(raw) ? raw : z; raw = Math.min(3, Math.max(.5, raw * Math.exp(-Math.max(-25, Math.min(25, e.deltaY)) / 100))); set(raw, { x: e.clientX, y: e.clientY }); }, { passive: false });
  let raw = z; // small pinches add up even when each one rounds to nothing
  const watch = new ResizeObserver(size); watch.observe(sheet); draw();
  return {
    controls: h('div', { class: 'zoom', role: 'group', 'aria-label': 'Page size' }, btn('−', `Smaller  ${key('Mod+−')}`, () => step(-1), { class: 'quiet' }), label, btn('+', `Bigger  ${key('Mod++')}`, () => step(1), { class: 'quiet' })),
    bigger: () => step(1), smaller: () => step(-1), reset: () => set(1), fit: () => set(fit()), stop: () => { watch.disconnect(); if (timer) { clearTimeout(timer); o.save(z); } },
  };
}
