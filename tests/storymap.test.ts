import { expect, it } from 'vitest';
import { EXAMPLES, sample } from '../src/shared/lessons';
import { layout } from '../src/shared/layout';
import { type El, textOf } from '../src/shared/script';
import { storyMap } from '../src/shared/storymap';
import { runningTime, sayTime, seconds } from '../src/shared/time';
import { randomScript } from './util';
const L = (...l: [El, string][]) => l.map(([el, text]) => ({ el, text }));
it('guesses time from what is there', () => {
  expect(seconds('action', '')).toBe(0); expect(seconds('dialogue', 'word '.repeat(29))).toBeCloseTo(10.35, 1); expect(seconds('action', 'Rain.')).toBeLessThan(seconds('action', 'Rain. '.repeat(40)));
  for (const e of EXAMPLES) { const b = sample(e.script), mins = runningTime(b.map(x => ({ el: x.el, text: textOf(x) }))) / 60, pages = layout(b).rows / 54; expect([e.id, mins / pages > .7 && mins / pages < 1.45]).toEqual([e.id, true]); } // near a page a minute for ordinary scenes
  for (let s = 1; s < 6; s++) { const b = randomScript(s, 300), r = runningTime(b.map(x => ({ el: x.el, text: textOf(x) }))) / 60 / (layout(b).rows / 54); expect(r).toBeGreaterThan(.6); expect(r).toBeLessThan(1.9); }
  const talk = runningTime(L(...Array.from({ length: 60 }, (): [El, string] => ['dialogue', 'No.']))), fight = runningTime(L(...Array.from({ length: 60 }, (): [El, string] => ['action', 'He swings.']))); expect(fight).toBeGreaterThan(talk * 2); expect([0, 8, 33, 55, 100, 3600, 7500].map(sayTime)).toEqual(['', 'about 10 seconds', 'about 30 seconds', 'about 1 minute', 'about 2 minutes', 'about 1 hour', 'about 2 hours 5 min']);
});
it('maps scenes and people, and notices who is away', () => {
  const long = 'Something slow and heavy happens here. '.repeat(45), l = L(['action', 'x'], ['scene', 'int. a - night'], ['action', 'WREN. SOL.'], ['character', 'WREN'], ['dialogue', 'One two three four.'], ['character', 'SOL'], ['dialogue', 'Hi.'], ...[1, 2, 3, 4].flatMap((n): [El, string][] => [['scene', `INT. ROOM ${n} - DAY`], ['action', long + long], ['character', 'SOL'], ['dialogue', 'So.']]), ['scene', 'INT. Z - DAY'], ['character', 'WREN'], ['dialogue', 'Back now, all of me.'], ['action', 'Sol nods.']), m = storyMap(l);
  expect(m.scenes.map(s => s.n)).toEqual([0, 1, 2, 3, 4, 5]); expect(m.scenes[0].dark).toBe(true); expect(Math.abs(m.scenes.reduce((n, s) => n + s.secs, 0) + seconds('action', 'x') - m.secs)).toBeLessThan(.01); const w = m.people.find(p => p.name === 'WREN')!; expect(w.lines).toEqual([1, 0, 0, 0, 0, 1]); expect([w.away!.from, w.away!.to]).toEqual([1, 4]); expect(m.people.find(p => p.name === 'SOL')!.away).toBeUndefined(); expect(m.facts.join(' ')).toMatch(/WREN talks the most.*WREN is away for \d+ minutes, from scene 2 to 5/); expect(m.people.reduce((n, p) => n + p.share, 0)).toBeCloseTo(1); expect(storyMap([])).toEqual({ secs: 0, scenes: [], people: [], facts: [] });
});
