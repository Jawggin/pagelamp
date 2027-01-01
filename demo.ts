// The page you can type on. These are the app's own rules, not an imitation.
import { type El, NEXT, charactersIn, convertPlain, isCaps, upper } from '../src/shared/script';
const page = document.querySelector<HTMLElement>('#lines')!, box = document.querySelector<HTMLInputElement>('#typing')!, say = document.querySelector<HTMLElement>('#say')!, again = document.querySelector<HTMLButtonElement>('#again')!;
const TRY: [string, string][] = [['int. ferry office night', 'Press Enter. Or type a place of your own.'], ['Rain on a tin roof. The phone rings.', 'That is a scene heading. Now, what do we see?'], ["maude: We're closed.", 'Now somebody talks. A name, a colon, and what they say.'], ['ext. harbor dawn', 'That is dialogue. You are writing a script.']];
let at = 0, el: El = 'scene', lines: { el: El; text: string }[] = [];
const show = () => { const [t, s] = TRY[at] ?? ['', 'Keep going, or get the app and keep this one for good.']; box.placeholder = t; say.textContent = s; };
function put(e: El, text: string) { const p = document.createElement('p'); p.className = e; p.textContent = isCaps(e) ? upper(text) : text; page.append(p); lines.push({ el: e, text }); }
document.querySelector('#demo')!.addEventListener('submit', e => {
  e.preventDefault(); const t = (box.value || box.placeholder).trim(); if (!t) return; const mode: El = el === 'character' || el === 'scene' ? 'action' : el, parts = convertPlain(t, mode, charactersIn(lines));
  if (parts) for (const p of parts) put(p.el, p.text ?? t.slice(p.from, p.to)); else put(mode, t); el = NEXT[lines.at(-1)!.el]; box.value = ''; at++; show(); while (page.children.length > 60) page.firstChild!.remove(); page.scrollTop = page.scrollHeight; again.hidden = false;
});
again.addEventListener('click', () => { page.replaceChildren(); lines = []; at = 0; el = 'scene'; again.hidden = true; show(); box.focus(); });
document.querySelector('.sheet')!.addEventListener('click', () => { if (!getSelection()?.toString()) box.focus(); });
show();
// Put the visitor's own kind of computer first
if (/Win/.test(navigator.userAgent)) document.querySelectorAll('.get').forEach(g => g.prepend(g.querySelector('.win')!));
