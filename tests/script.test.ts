import { describe, expect, it } from 'vitest';
import { block, convertPlain, formatCue, formatHeading, parseCue, parseHeading, suggestSpeaker, tidyHeading } from '../src/shared/script';

describe('scene headings', () => {
  it.each([
    ['int. kitchen night', 'INT. KITCHEN - NIGHT'], ['INT KITCHEN', 'INT. KITCHEN'], ['ext. beach, day', 'EXT. BEACH - DAY'], ['int./ext. car - moving - night', 'INT./EXT. CAR - MOVING - NIGHT'],
    ['int. studio - day 2', 'INT. STUDIO - DAY 2'], ['int. studio night 12', 'INT. STUDIO - NIGHT 12'], ['int. attic - day (flashback)', 'INT. ATTIC - DAY (FLASHBACK)'], ['int. room 2', 'INT. ROOM 2'],
    ['int. house - kitchen', 'INT. HOUSE - KITCHEN'], ['int. drive-in moments later', 'INT. DRIVE-IN - MOMENTS LATER'], ['INT. KITCHEN - NIGHT', 'INT. KITCHEN - NIGHT'], ['i/e car day', 'INT./EXT. CAR - DAY'], ['ext. sunday market', 'EXT. SUNDAY MARKET'],
  ])('%s', (a, b) => expect(tidyHeading(a)).toBe(b));
  it('splits and joins', () => {
    for (const h of [{ place: 'INT', location: 'A', time: 'DAY' }, { place: 'INT', location: '', time: 'DAY' }, { place: '', location: 'A - B', time: '' }, { place: 'INT/EXT', location: 'A - B', time: 'LATER' }, { place: 'EXT', location: '', time: '' }] as const)
      expect(parseHeading(formatHeading(h))).toEqual(h);
  });
});
describe('cues', () => {
  it('reads extensions', () => { expect(parseCue('jake (vo)')).toEqual({ name: 'JAKE', ext: ['V.O.'] }); expect(formatCue(parseCue("Jake (O.S.) (cont'd)"))).toBe("JAKE (O.S.) (CONT'D)"); });
});
describe('plain mode', () => {
  const show = (t: string, el: any = 'action', known: string[] = []) => convertPlain(t, el, known)?.map(p => [p.el, p.text ?? t.slice(p.from, p.to)]) ?? null;
  it('names', () => {
    expect(show("jake: who's there?")).toEqual([['character', 'JAKE'], ['dialogue', "who's there?"]]);
    expect(show('Jake (vo): (tired) Hey', 'character')).toEqual([['character', 'JAKE (V.O.)'], ['paren', '(tired)'], ['dialogue', 'Hey']]);
  });
  it('headings and transitions', () => { expect(show('int. kitchen night')).toEqual([['scene', 'INT. KITCHEN - NIGHT']]); expect(show('cut to:')).toEqual([['transition', 'CUT TO:']]); expect(show('fade out')).toEqual([['transition', 'FADE OUT.']]); });
  it('leaves ordinary writing alone', () => { for (const t of ['The sign reads: KEEP OUT', 'Meet at 10:30 sharp.', 'https://x.com', 'He walks in.', 'Interior life is hard.', 'jake:']) expect(show(t)).toBeNull(); });
  it('in dialogue, only names already in the script count', () => { expect(show('Remember: run', 'dialogue')).toBeNull(); expect(show('mary: run', 'dialogue', ['MARY'])?.[0]).toEqual(['character', 'MARY']); });
  it('a sentence on a name line becomes action', () => { expect(show('He opens the door.', 'character')).toEqual([['action', 'He opens the door.']]); expect(show('old man', 'character')).toBeNull(); expect(show('Mr. J. Smith Jr.', 'character')).toBeNull(); });
});
describe('suggesting the other speaker', () => {
  const L = (...n: string[]) => n.flatMap(x => (x === '|' ? [{ el: 'scene' as const, text: 'INT. X' }] : [{ el: 'character' as const, text: x }, { el: 'dialogue' as const, text: 'hi' }]));
  it('only with exactly two people', () => {
    expect(suggestSpeaker(L('A', 'B'), 4)).toBe('A'); expect(suggestSpeaker(L('A'), 2)).toBeNull();
    expect(suggestSpeaker(L('A', 'B', 'C'), 6)).toBeNull(); expect(suggestSpeaker(L('A', '|', 'B'), 5)).toBeNull();
  });
});
