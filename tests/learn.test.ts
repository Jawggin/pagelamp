import { describe, expect, it } from 'vitest';
import { EXAMPLES, GUIDE, LESSONS, SECTIONS, noteLines, practiceStart, sample } from '../src/shared/lessons';
import { findHints } from '../src/shared/hints';
import { block, textOf } from '../src/shared/script';
import { layout } from '../src/shared/layout';

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
describe('lessons', () => {
  it('cover every section, with unique ids', () => { for (const s of SECTIONS) expect(LESSONS.filter(l => l.section === s).length).toBeGreaterThanOrEqual(3); expect(new Set(LESSONS.map(l => l.id)).size).toBe(LESSONS.length); });
  it.each(LESSONS.map(l => [l.id, l] as const))('%s', (_, l) => {
    // Under two minutes, even for a slow reader (150 words a minute)
    expect(words([l.title, ...l.text, l.bad, l.good, l.why, l.task].join(' '))).toBeLessThan(300);
    const good = sample(l.good);
    expect(findHints(good)).toEqual([]);
    expect(l.checks.filter(c => !c.ok(good)).map(c => c.label)).toEqual([]);
    expect(l.checks.every(c => c.ok(practiceStart(l)))).toBe(false); // there is something to do
    expect(sample(l.bad)).not.toEqual(good);
    // Advice, not orders
    expect([...l.text, l.why, l.task].join(' ')).not.toMatch(/\b(must|never|always|should|wrong)\b(?! way)/i);
  });
});
describe('the quick guide', () => {
  it('points at real lessons, stays short, and suggests', () => { const all = GUIDE.flatMap(g => g.tips); for (const t of all) { expect(LESSONS.some(l => l.id === t.lesson)).toBe(true); expect(words(t.when + ' ' + t.use)).toBeLessThan(32); expect(t.use).not.toMatch(/\b(must|never|always)\b/i); } expect(new Set(all.map(t => t.when)).size).toBe(all.length); });
});
describe('example scenes', () => {
  it('are few, short, and include a horror', () => { expect(EXAMPLES.length).toBe(4); expect(EXAMPLES.some(e => e.kind === 'Horror')).toBe(true); });
  it.each(EXAMPLES.map(e => [e.id, e] as const))('%s', (_, e) => {
    const b = sample(e.script); expect(findHints(b)).toEqual([]); expect(layout(b).count).toBeLessThanOrEqual(2);
    const n = noteLines(e).map(x => x.line); expect(n.every(x => x >= 0)).toBe(true); expect([...n].sort((a, b) => a - b)).toEqual(n);
  });
});
describe('hints', () => {
  const kinds = (...b: Parameters<typeof block>[]) => findHints(b.map(x => block(...x))).map(h => `${h.line}:${h.kind}`);
  it('notice what is missing', () => {
    expect(kinds(['scene', 'INT. KITCHEN'], ['scene', 'KITCHEN - NIGHT'], ['scene', 'INT. KITCHEN - NIGHT'], ['scene', ''])).toEqual(['0:no-time', '1:no-place']);
    expect(kinds(['action', 'x'.repeat(59) + ' ' + Array(3).fill('y'.repeat(59)).join(' ')])).toEqual([]);
    expect(kinds(['action', Array(5).fill('y'.repeat(59)).join(' ')])).toEqual(['0:long-action']);
    expect(kinds(['character', 'JAKE'], ['action', 'Hi'], ['dialogue', 'Who?'], ['character', 'JAKE'], ['paren', '(x)'], ['dialogue', 'Ok'])).toEqual(['0:silent-name', '2:no-name']);
  });
  it('offer style tips without shouting', () => {
    expect(kinds(['action', 'Bo is sitting on a wall.'], ['action', 'She stops where she is standing.'], ['action', 'There is nothing here.'], ['action', 'Rain. The dogs are still barking.'])).toEqual(['0:slow-verb', '3:slow-verb']);
    expect(kinds(['action', 'We pan across the room.'], ['action', 'She takes the pan to the sink.'], ['action', 'A close-up of a key.'], ['action', 'He downs a shot of whiskey.'], ['dialogue', 'Look at the camera.'])).toEqual(['0:camera', '2:camera', '4:no-name']);
    expect(kinds(['character', 'JO'], ['dialogue', 'word '.repeat(90)])).toEqual(['1:long-speech']);
    for (const h of findHints([block('action', 'Bo is sitting. The camera pans to him.')])) { expect(h.text).toMatch(/might|usually|can/); expect(LESSONS.some(l => l.id === h.lesson)).toBe(true); }
  });
  it('notice when a new scene might be needed, or not', () => {
    expect(kinds(['scene', 'INT. A - DAY'], ['action', 'Hi.'], ['action', 'The next morning, rain.'], ['action', 'Three hours later he wakes.'], ['action', 'Back at the house, a light.'], ['action', 'He looks back at the house.'], ['action', 'She will do it later.'])).toEqual(['2:new-scene', '3:new-scene', '4:new-scene']);
    expect(kinds(['scene', 'INT. A - LATER'], ['action', 'Later than he hoped, Al arrives.'])).toEqual([]);
    expect(kinds(['scene', 'INT. A - DAY'], ['action', 'Hi.'], ['scene', 'int. a - day'], ['action', 'Hi.'], ['scene', 'INT. A - NIGHT'], ['action', 'Hi.'], ['scene', 'INT. A - LATER'], ['scene', 'INT. A - LATER'])).toEqual(['2:same-scene']);
  });
  it('are worded as suggestions', () => { for (const h of findHints([block('scene', 'KITCHEN'), block('character', 'A'), block('action', 'y '.repeat(300)), block('dialogue', 'z')])) expect(h.text).not.toMatch(/must|wrong|error|never/i); });
  it('point at real lessons', () => { for (const h of findHints([block('scene', 'KITCHEN'), block('character', 'A'), block('action', 'y '.repeat(300)), block('dialogue', 'z'), block('paren', `(${'long '.repeat(30)})`)])) expect(LESSONS.some(l => l.id === h.lesson)).toBe(true); });
  it('leave the script alone', () => { const b = [block('scene', 'KITCHEN')], was = JSON.stringify(b); findHints(b); expect(JSON.stringify(b)).toBe(was); expect(textOf(b[0])).toBe('KITCHEN'); });
});
