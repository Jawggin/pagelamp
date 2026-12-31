import { Block, El, Run, block } from '../src/shared/script';
import { push } from '../src/shared/fountain';
export function rng(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }; }
const WORDS = "the door opens and a well-known detective walks in slowly — looking tired, carrying two bags of groceries; nobody's home. Rain hammers the window glass while something enormous breathes upstairs".split(' ');
export function words(r: () => number, n: number) { return Array.from({ length: n }, () => WORDS[Math.floor(r() * WORDS.length)]).join(' '); }
export function randomScript(seed: number, n = 120, styled = false): Block[] {
  const r = rng(seed), out: Block[] = [];
  const mk = (el: El, t: string): Block => {
    if (!styled) return block(el, t);
    const runs: Run[] = [];
    for (const w of t.split(/(?<= )/)) push(runs, { t: w, b: r() < .1, i: r() < .1, u: r() < .1 });
    return { el, runs };
  };
  while (out.length < n) {
    const x = r();
    if (x < .12) out.push(block('scene', `INT. ROOM ${Math.floor(r() * 50)} - NIGHT`));
    else if (x < .5) out.push(mk('action', words(r, 1 + Math.floor(r() * 70))));
    else if (x < .54) out.push(block('transition', 'CUT TO:'));
    else {
      out.push(block('character', ['JAKE', 'MARY (V.O.)', 'OLD MAN'][Math.floor(r() * 3)]));
      if (r() < .25) out.push(block('paren', '(quietly)'));
      out.push(mk('dialogue', words(r, 1 + Math.floor(r() * 90))));
      if (r() < .15) out.push(block('paren', '(beat)'), mk('dialogue', words(r, 1 + Math.floor(r() * 20))));
    }
  }
  return out;
}
