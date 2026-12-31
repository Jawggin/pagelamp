import { describe, expect, it } from 'vitest';
import { block, textOf, Block } from '../src/shared/script';
import { COLS, GEOMETRY, ROWS, layout, printable, wrap } from '../src/shared/layout';
import { randomScript } from './util';

const action = (rows: number) => block('action', Array(rows).fill('x'.repeat(60)).join(' '));
const text = (l: any) => l.runs.map((r: any) => r.t).join('');

describe('wrap', () => {
  it('breaks at spaces and keeps lines in width', () => {
    const s = 'one two three four';
    expect(wrap(s, 8).map(([a, b]) => s.slice(a, b).trim())).toEqual(['one two', 'three', 'four']);
  });
  it('breaks long words, hyphens and typed line breaks', () => {
    expect(wrap('abcdefghij', 4).length).toBe(3);
    expect(wrap('a well-known', 7).map(([a, b]) => 'a well-known'.slice(a, b))).toEqual(['a well-', 'known']);
    expect(wrap('a\n\nb', 10)).toEqual([[0, 1], [2, 2], [3, 4]]);
  });
});

describe('page breaks', () => {
  it('an empty script is one page', () => expect(layout([block('scene')]).count).toBe(1));
  it('fills exactly 54 lines before breaking', () => {
    expect(layout([action(54)]).count).toBe(1);
    expect(layout([action(55)]).count).toBe(2);
  });
  it('puts FADE IN on the left and the rest on the right', () => { const l = layout([block('transition', 'fade in:'), block('transition', 'FADE OUT.'), block('transition', 'CUT TO:')]).pages[0].lines; expect(l.map(x => x.col)).toEqual([0, 51, 53]); });
  it('never strands a scene heading', () => {
    for (let n = 45; n <= 54; n++) {
      const l = layout([action(n), block('scene', 'INT. HALL - DAY'), action(6)]);
      const p = l.pages.findIndex(p => p.lines.some(x => x.block === 1));
      expect(l.pages[p].lines.filter(x => x.block === 2).length).toBeGreaterThanOrEqual(2);
    }
  });
  it('moves a heading at the very end of the script too', () => {
    expect(layout([action(51), block('scene', 'INT. A - DAY')]).pages[0].lines.some(l => l.block === 1)).toBe(false);
  });
  it('never strands a character name', () => {
    for (let n = 45; n <= 54; n++) {
      const l = layout([action(n), block('character', 'JAKE'), block('dialogue', 'Hi.')]);
      expect(l.pages.findIndex(p => p.lines.some(x => x.block === 1))).toBe(l.pages.findIndex(p => p.lines.some(x => x.block === 2)));
    }
  });
  it("adds (MORE) and (CONT'D) when speech splits", () => {
    const l = layout([action(46), block('character', 'JAKE (V.O.)'), block('dialogue', Array(10).fill('y'.repeat(35)).join(' '))]);
    const [a, b] = l.pages;
    expect(text(a.lines.at(-1))).toBe('(MORE)');
    expect(a.lines.at(-1)!.row).toBe(ROWS - 1);
    expect(text(b.lines[0])).toBe("JAKE (V.O.) (CONT'D)");
    expect(a.lines.filter(x => x.el === 'dialogue').length + b.lines.filter(x => x.el === 'dialogue').length).toBe(10);
  });
  it('does not double (CONT\'D)', () => {
    const l = layout([action(46), block('character', "JAKE (CONT'D)"), block('dialogue', Array(10).fill('y'.repeat(35)).join(' '))]);
    expect(text(l.pages[1].lines[0])).toBe("JAKE (CONT'D)");
  });
  it('handles speech longer than two pages', () => {
    const l = layout([block('character', 'JAKE'), block('dialogue', Array(130).fill('y'.repeat(35)).join(' '))]);
    expect(l.count).toBe(3);
    expect(l.pages.flatMap(p => p.lines).filter(x => x.el === 'dialogue').length).toBe(130);
  });
  it('blank lines at the end do not add pages', () => {
    const base = [action(54)];
    expect(layout([...base, block('action'), block('action'), block('action')]).count).toBe(1);
  });
});

describe('rules hold for random scripts', () => {
  it.each(Array.from({ length: 150 }, (_, i) => i))('seed %i', seed => {
    const blocks: Block[] = randomScript(seed);
    const l = layout(blocks);
    const got = blocks.map(() => '');
    l.pages.forEach((p, n) => {
      expect(p.used).toBeLessThanOrEqual(ROWS);
      p.lines.forEach((x, i) => {
        expect(x.row).toBeLessThan(ROWS);
        expect(x.col + text(x).length).toBeLessThanOrEqual(COLS);
        expect(text(x).length).toBeLessThanOrEqual(GEOMETRY[x.el].width);
        if (i) expect(x.row).toBeGreaterThan(p.lines[i - 1].row);
        if (x.kind === 'text') got[x.block] += textOf(blocks[x.block]).slice(x.from, x.to);
      });
      const last = p.lines.at(-1)!;
      if (n < l.pages.length - 1) {
        expect(['scene', 'paren']).not.toContain(last.el);
        if (last.el === 'character') expect(last.kind).toBe('more');
      }
      const next = l.pages[n + 1]?.lines[0];
      expect(last.kind === 'more').toBe(next?.kind === 'contd');
    });
    expect(got).toEqual(blocks.map(textOf)); // no text lost or repeated
    // the count does not depend on blank lines left at the end
    const padded = layout([...blocks, block('action'), block('character'), block('action')]);
    expect(padded.count).toBe(l.count);
    expect(printable(padded).map(p => p.lines.filter(x => x.block < blocks.length))).toEqual(l.pages.map(p => p.lines));
  });
});
