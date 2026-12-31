// Gentle notices about formatting. They only ever describe; nothing here changes a script.
import { Block, isBlank, parseCue, parseHeading, textOf } from './script';
import { GEOMETRY, wrap } from './layout';

export type HintKind = 'no-time' | 'no-place' | 'long-action' | 'silent-name' | 'no-name' | 'long-aside';
export interface Hint { kind: HintKind; line: number; text: string; lesson: string }
export const LONG = 4;
export const rows = (b: Block) => wrap(textOf(b), GEOMETRY[b.el].width).length;
const blank = (b: Block | undefined) => !b || isBlank(b.el, textOf(b));

export function findHints(blocks: Block[]): Hint[] {
  const out: Hint[] = [];
  blocks.forEach((b, line) => {
    if (blank(b)) return;
    const add = (kind: HintKind, lesson: string, text: string) => out.push({ kind, line, lesson, text });
    const prev = blocks[line - 1], next = blocks[line + 1];
    if (b.el === 'scene') {
      const h = parseHeading(textOf(b));
      if (!h.place) add('no-place', 'missing-pieces', 'You could start this with INT. for inside or EXT. for outside.');
      if (h.location && !h.time) add('no-time', 'missing-pieces', 'You could add a time of day, like DAY or NIGHT.');
    }
    if (b.el === 'action' && rows(b) > LONG) add('long-action', 'short-blocks', `This block is ${rows(b)} lines long. Splitting it can make it quicker to read.`);
    if (b.el === 'character' && !(next && (next.el === 'dialogue' || next.el === 'paren'))) add('silent-name', 'names-and-dialogue', `${parseCue(textOf(b)).name || 'This name'} has nothing to say yet. If this is not someone speaking, action might suit it better.`);
    if ((b.el === 'dialogue' || b.el === 'paren') && !(prev && ['character', 'dialogue', 'paren'].includes(prev.el))) add('no-name', 'names-and-dialogue', 'It is not clear who says this. You could add a name above it.');
    if (b.el === 'paren' && rows(b) > 2) add('long-aside', 'parentheticals', 'This is long for a parenthetical. It might read better as an action line.');
  });
  return out;
}
