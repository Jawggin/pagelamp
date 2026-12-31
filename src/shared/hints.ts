// Gentle notices about formatting. They only ever describe; nothing here changes a script.
import { Block, isBlank, parseCue, parseHeading, textOf } from './script';
import { GEOMETRY, wrap } from './layout';

export type HintKind = 'no-time' | 'no-place' | 'long-action' | 'silent-name' | 'no-name' | 'long-aside' | 'slow-verb' | 'camera' | 'long-speech' | 'new-scene' | 'same-scene';
export interface Hint { kind: HintKind; line: number; text: string; lesson: string }
export const LONG = 4;
const LONG_SPEECH = 10;
// "Bo is sitting" near the start of a sentence, but not "where she is standing"
const SLOW = /(?:^|[.!?]\s+)(?:[\p{L}'’]+\s+){1,3}(?:is|are)\s+(?!being\b|nothing\b|something\b|anything\b|everything\b|going to\b)(?:still\s+|just\s+|now\s+)?([\p{L}]{2,}ing)\b/iu;
const CAMERA = /\b(?:(?<!\b(?:the|a|an|her|his|their|my|your|hot|frying|baking) )pans? (?:to|across|over|up|down|left|right)|zooms? (?:in|out|to)|close[- ]up|close on|angle on|the camera|tracking shot|wide shot|shot of (?!(?:whisk|tequila|vodka|rum|gin|brandy|bourbon|espresso|coffee|insulin|adrenaline))|dolly)\b/i;
const COUNT = '(?:a few|several|some|two|three|four|five|six|seven|eight|nine|ten|twenty|\\d+|an?|one)';
const SHIFT = new RegExp(`^(later(?: that (?:day|night|morning|evening|afternoon|week))?|meanwhile|elsewhere|(?:the )?next (?:day|morning|night|evening|afternoon|week)|(?:moments|minutes|hours|days|weeks|months|years) later|${COUNT} (?:minute|hour|day|week|month|year)s? later|that (?:same )?(?:night|evening|afternoon|morning)|back at|cut to|we cut to)\\b`, 'i');
export const rows = (b: Block) => wrap(textOf(b), GEOMETRY[b.el].width).length;
const blank = (b: Block | undefined) => !b || isBlank(b.el, textOf(b));

export function findHints(blocks: Block[]): Hint[] {
  const out: Hint[] = [];
  let before: { place: string; line: number } | null = null;
  blocks.forEach((b, line) => {
    if (blank(b)) return;
    const add = (kind: HintKind, lesson: string, text: string) => out.push({ kind, line, lesson, text });
    const prev = blocks[line - 1], next = blocks[line + 1];
    if (b.el === 'scene') {
      const h = parseHeading(textOf(b));
      if (!h.place) add('no-place', 'missing-pieces', 'You could start this with INT. for inside or EXT. for outside.');
      const here = [h.place, h.location, h.time].join('|').toUpperCase(), between = before ? blocks.slice(before.line + 1, line) : [];
      if (before?.place === here && h.time && !/^(LATER|MOMENTS LATER|CONTINUOUS|SAME)/i.test(h.time) && !between.some(x => x.el === 'transition' || /^(END |MONTAGE|FLASHBACK)/i.test(textOf(x)))) add('same-scene', 'new-scene', 'This is the same place and time as the scene before. It could be one longer scene, or end in LATER if time has passed.');
      before = { place: here, line };
      if (h.location && !h.time) add('no-time', 'missing-pieces', 'You could add a time of day, like DAY or NIGHT.');
    }
    if (b.el === 'action' && rows(b) > LONG) add('long-action', 'short-blocks', `This block is ${rows(b)} lines long. Splitting it can make it quicker to read.`);
    if (b.el === 'action') {
      const shift = SHIFT.exec(textOf(b).trim());
      if (shift && prev?.el !== 'scene') add('new-scene', 'new-scene', `“${shift[1]}” sounds like a new time or place. If it is, it could have its own scene heading.`);
      const slow = SLOW.exec(textOf(b)), cam = CAMERA.exec(textOf(b));
      if (slow) add('slow-verb', 'strong-verbs', `“${slow[1]}” might hit harder as a plain verb, the way “is walking” becomes “walks”.`);
      if (cam) add('camera', 'camera-words', `“${cam[0].trim().toLowerCase()}” is a camera direction. Scripts sent out to be read usually leave these to the director. If you are filming this yourself, it can stay.`);
    }
    if (b.el === 'dialogue' && rows(b) > LONG_SPEECH) add('long-speech', 'long-speeches', `This speech is ${rows(b)} lines long. A small action in the middle can give it a breath.`);
    if (b.el === 'character' && !(next && (next.el === 'dialogue' || next.el === 'paren'))) add('silent-name', 'names-and-dialogue', `${parseCue(textOf(b)).name || 'This name'} has nothing to say yet. If this is not someone speaking, action might suit it better.`);
    if ((b.el === 'dialogue' || b.el === 'paren') && !(prev && ['character', 'dialogue', 'paren'].includes(prev.el))) add('no-name', 'names-and-dialogue', 'It is not clear who says this. You could add a name above it.');
    if (b.el === 'paren' && rows(b) > 2) add('long-aside', 'parentheticals', 'This is long for a parenthetical. It might read better as an action line.');
  });
  return out;
}
