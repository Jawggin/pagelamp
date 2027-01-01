import { contrast, fromHsl, readHex, shades, toHsl } from '../src/shared/colors';
import { blocksToFountain, parseFountain } from '../src/shared/fountain';
import { parseFdx, toFdx } from '../src/shared/fdx';
import { describe, expect, it } from 'vitest';
import { CUES, block, convertPlain, formatCue, formatHeading, parseCue, parseHeading, suggestSpeaker, textOf, tidyHeading } from '../src/shared/script';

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

describe('cues', () => {
  const go = (t: string, el: any = 'action', known: string[] = []) => convertPlain(t, el, known)?.map(p => [p.el, p.text ?? t.slice(p.from, p.to)]) ?? null;
  it('typed plainly become action lines, not a person called Music', () => {
    expect(go('music: soft piano')).toEqual([['action', 'MUSIC: soft piano']]); expect(go('SFX:a door', 'character')).toEqual([['action', 'SOUND: a door']]); expect(go('light: dims to blue')).toEqual([['action', 'LIGHTS: dims to blue']]);
    expect(go('MUSIC: soft piano')).toBeNull(); expect(go('music:')).toBeNull(); expect(go('music: hello', 'dialogue')).toBeNull(); expect(go('musical: hi')).toEqual([['character', 'MUSICAL'], ['dialogue', 'hi']]);
    expect(go('music: hello', 'action', ['MUSIC'])).toEqual([['character', 'MUSIC'], ['dialogue', 'hello']]); // unless there is one
  });
  it('survive export and import', () => {
    const b = [block('scene', 'INT. A - DAY'), block('action', CUES.music + 'A waltz.'), block('character', 'JO'), block('dialogue', 'Hi.'), block('action', CUES.out), block('action', 'SOUND: A BANG'), block('action', 'She jumps.')];
    for (const s of [parseFountain(blocksToFountain(b)).blocks, parseFdx(toFdx({ blocks: b, titlePage: { title: 'x' } } as any)).blocks]) expect(s.map(x => [x.el, textOf(x)])).toEqual(b.map(x => [x.el, textOf(x)]));
  });
});
describe('colors', () => {
  it('read codes, and nothing else', () => { expect(['#F2C94C', 'f2c94c', ' #abc '].map(readHex)).toEqual(['#f2c94c', '#f2c94c', '#aabbcc']); for (const x of ['', '#12', 'red', '#12345g', 'url(x)', 5, null]) expect(readHex(x)).toBeNull(); });
  it('convert both ways', () => { for (const c of ['#f2c94c', '#000000', '#ffffff', '#ff0000', '#123456', '#b5b5b5']) { const { h, s, l } = toHsl(c); expect(fromHsl(h, s, l)).toBe(c); } });
  it('can be read whatever is picked', () => {
    for (let h = 0; h < 360; h += 9) for (const s of [0, 30, 70, 100]) for (const l of [0, 5, 30, 50, 70, 95, 100]) for (const dark of [true, false]) { const x = shades(fromHsl(h, s, l), dark); for (const [a, b] of [[x.accent, x.tint], [x.accent, dark ? '#1c1c1e' : '#fbfbf9'], [x.ink, x.accent]]) expect(contrast(a, b)).toBeGreaterThanOrEqual(4.49); }
  });
});
