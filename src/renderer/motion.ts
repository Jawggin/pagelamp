// Movement. Only ever a picture of something moving: it is already in its new place, so nothing waits for it.
// Typing is never animated, and a computer set to reduce motion gets none of this.
const still = matchMedia('(prefers-reduced-motion: reduce)');
const EASE = 'cubic-bezier(.2, .8, .2, 1)';
/** Make a change, then let this glide from where it was to where it now is. */
export function glide(el: HTMLElement | null, change: () => void) {
  if (!el || still.matches) { change(); return; }
  const a = el.getBoundingClientRect(); change(); const b = el.getBoundingClientRect(), box = el.parentElement, run = slideFrom(el, a.left - b.left, 0);
  // On its way it can stick out past the edge: no scroll bar for that
  if (run && box && box.scrollWidth - box.clientWidth <= Math.abs(a.left - b.left)) { box.style.overflowX = 'hidden'; const end = () => { box.style.overflowX = ''; }; run.finished.then(end, end); }
}
export function slideFrom(el: HTMLElement, dx: number, dy: number): Animation | undefined {
  if (still.matches || (Math.abs(dx) < 1 && Math.abs(dy) < 1)) return undefined;
  return el.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], { duration: 220, easing: EASE });
}
export const appear = (el: HTMLElement) => { if (!still.matches) el.animate([{ opacity: 0, translate: '0 6px' }, { opacity: 1, translate: '0 0' }], { duration: 180, easing: EASE }); };
/** Scroll there quickly. Any touch of the wheel, mouse or keys takes over at once. */
const going = new WeakMap<HTMLElement, () => void>();
export function scrollGently(el: HTMLElement, by: number) {
  going.get(el)?.(); const from = el.scrollTop, to = Math.max(0, Math.min(el.scrollHeight - el.clientHeight, from + by));
  if (still.matches || Math.abs(to - from) < 2) { el.scrollTop = to; return; }
  const t0 = performance.now(), stop = () => { cancelAnimationFrame(frame); going.delete(el); for (const k of ['wheel', 'pointerdown', 'keydown']) removeEventListener(k, stop, true); };
  const tick = () => { const t = Math.min(1, (performance.now() - t0) / 240); el.scrollTop = from + (to - from) * (1 - (1 - t) ** 3); if (t < 1) frame = requestAnimationFrame(tick); else stop(); };
  let frame = requestAnimationFrame(tick); going.set(el, stop); for (const k of ['wheel', 'pointerdown', 'keydown']) addEventListener(k, stop, { capture: true, passive: true });
}
