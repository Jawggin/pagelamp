import { describe, expect, it } from 'vitest';
import { parseFdx, toFdx } from '../src/shared/fdx';
import { blocksToFountain, parseFountain } from '../src/shared/fountain';
import { DUAL, ROWS, layout } from '../src/shared/layout';
import { moveLines } from '../src/shared/moves';
import { type Block, block, duals, textOf } from '../src/shared/script';
import { runningTime } from '../src/shared/time';
import { goBack } from '../src/shared/versions';
import { load, newDoc, readBlocks, save } from '../src/shared/ydoc';
import { randomScript, rng } from './util';
const say = (n: string, t: string, dual = false): Block[] => [{ ...block('character', n), ...(dual && { dual: true }) }, block('dialogue', t)], action = (rows: number) => block('action', Array(rows).fill('x'.repeat(60)).join(' '));
/** Random scripts where some speeches are said together. */
const mixed = (seed: number) => { const r = rng(seed * 77), b = randomScript(seed, 90); return b.map((x, i) => (x.el === 'character' && ['dialogue', 'paren'].includes(b[i - 1]?.el) && r() < .6 ? { ...x, dual: true } : x)); };
const paired = (b: Block[]) => { const seconds = new Set(duals(b).map(d => d.b)); return b.map((x, i) => { const { dual, ...rest } = x; return seconds.has(i) ? { ...rest, dual: true } : rest; }); };

it('pairs speeches two at a time, and only when they touch', () => {
  expect(duals([...say('A', 'x'), ...say('B', 'y', true), ...say('C', 'z', true), ...say('D', 'w', true)])).toEqual([{ a: 0, b: 2, end: 4 }, { a: 4, b: 6, end: 8 }]);
  expect(duals([...say('A', 'x', true)])).toEqual([]); expect(duals([...say('A', 'x'), block('action', 'Beat.'), ...say('B', 'y', true)])).toEqual([]); expect(duals([])).toEqual([]);
});
describe('on the page', () => {
  it('sits side by side and takes the room of the longer one', () => {
    const l = layout([...say('ANA', 'word '.repeat(30).trim()), ...say('BEN', 'No.', true), action(1)]), on = (n: number) => l.pages[0].lines.filter(x => x.block === n);
    expect(on(0)[0].row).toBe(on(2)[0].row); expect(on(1)[0].row).toBe(on(3)[0].row); expect(on(3)[0].col).toBe(DUAL.right); expect(on(4)[0].row).toBe(on(1).at(-1)!.row + 2); expect(l.duals).toEqual([{ a: 0, b: 2, end: 4, left: 1 + on(1).length, right: 2 }]);
  });
  it('moves to the next page together, and never splits', () => { for (let n = 40; n <= 54; n++) { const l = layout([action(n), ...say('ANA', 'a b c d e f g '.repeat(12).trim()), ...say('BEN', 'No.', true)]), at = (b: number) => l.pages.map((p, i) => (p.lines.some(x => x.block === b) ? i : -1)).filter(i => i >= 0); expect([at(1), at(2), at(3), at(4)].every(x => x.length === 1 && x[0] === at(1)[0])).toBe(true); } });
  it('goes one after the other when it is far too long', () => { const l = layout([...say('ANA', 'word '.repeat(400).trim()), ...say('BEN', 'No.', true)]); expect(l.duals).toEqual([]); expect(l.count).toBeGreaterThan(1); });
  it.each(Array.from({ length: 40 }, (_, i) => i))('keeps every page in order, script %i', s => {
    const b = mixed(s), l = layout(b), text = (n: number) => l.pages.flatMap(p => p.lines).filter(x => x.kind === 'text' && x.block === n).map(x => x.runs.map(r => r.t).join('')).join('').replace(/\s/g, '');
    b.forEach((x, n) => expect(text(n).toLowerCase()).toBe(textOf(x).replace(/\s/g, '').toLowerCase()));
    for (const p of l.pages) { expect(p.used).toBeLessThanOrEqual(ROWS); const spots = new Set<string>(); for (const x of p.lines) { const k = `${x.row}|${x.col >= DUAL.right && l.duals.some(d => x.block >= d.b && x.block < d.end)}`; expect(spots.has(k)).toBe(false); spots.add(k); expect(x.row).toBeLessThan(ROWS); expect(x.col + x.runs.reduce((n, r) => n + r.t.length, 0)).toBeLessThanOrEqual(61); } }
  });
});
it.each(Array.from({ length: 20 }, (_, i) => i))('comes back the same from both file types, script %i', s => { const b = paired(mixed(s)); expect(paired(parseFountain(blocksToFountain(b)).blocks)).toEqual(b); expect(parseFdx(toFdx({ blocks: b, titlePage: { title: 'x' } })).blocks).toEqual(b); });
it('writes the mark other apps know', () => { const t = blocksToFountain([...say('ANA', 'Go.'), ...say('BEN', 'Stop.', true)]); expect(t).toBe('ANA\nGo.\n\nBEN ^\nStop.'); expect(toFdx({ blocks: [...say('ANA', 'Go.'), ...say('BEN', 'Stop.', true)], titlePage: { title: '' } })).toMatch(/<DualDialogue>[^]*ANA[^]*BEN[^]*<\/DualDialogue>/); expect(blocksToFountain(say('BEN', 'Alone.', true))).toBe('BEN\nAlone.'); });
it('survives saving, moving and going back to a version', () => {
  const b = [block('scene', 'INT. A - DAY'), ...say('ANA', 'Go.'), ...say('BEN', 'Stop.', true), block('scene', 'INT. B - DAY'), block('action', 'Rain.')], d = newDoc({ blocks: b, titlePage: { title: '' } }), old = load(save(d)), marked = () => readBlocks(d).findIndex(x => x.dual); expect(readBlocks(old)).toEqual(b); moveLines(d, 0, 5, 7); expect(marked()).toBe(5);
  const e = newDoc({ blocks: b.map(({ dual, ...x }) => x), titlePage: { title: '' } }); expect(goBack(e, old)).toBe(true); expect(readBlocks(e)).toEqual(b);
});
it('takes the time of the longer speech', () => { const L = (b: Block[]) => b.map(x => ({ el: x.el, text: textOf(x), dual: x.dual })), a = 'word '.repeat(60), c = 'word '.repeat(20), one = runningTime(L(say('A', a))); expect(runningTime(L([...say('A', a), ...say('B', c, true)]))).toBeCloseTo(one); expect(runningTime(L([...say('A', c), ...say('B', a, true)]))).toBeCloseTo(one); expect(runningTime(L([...say('A', a), ...say('B', c)]))).toBeGreaterThan(one + 5); });
