import { expect, it } from 'vitest';
import * as Y from 'yjs';
import { addReply, deleteNote, listNotes } from '../src/shared/people';
import { moveLines } from '../src/shared/moves';
import { block, textOf } from '../src/shared/script';
import { ACCEPT, accept, addSuggestion, decline, readEdits, standing, startEdits, tidy } from '../src/shared/suggest';
import { FRAGMENT, load, newDoc, readBlocks, save } from '../src/shared/ydoc';
const make = () => newDoc({ blocks: [block('scene', 'INT. A - DAY'), { el: 'action', runs: [{ t: 'Rain on the ' }, { t: 'old', b: true }, { t: ' roof.' }] }, block('character', 'ANA'), block('dialogue', 'Go home now.'), block('scene', 'INT. B - DAY'), block('action', 'Quiet.')], titlePage: { title: '' } }), texts = (d: Y.Doc) => readBlocks(d).map(textOf), edit = (d: Y.Doc, a: number, b: number, t: (string | null)[]) => startEdits(d, a, b).map((e, i) => (t[i] === null ? { ...e, cut: true } : { ...e, text: t[i] ?? e.text }));
const swap = (a: Y.Doc, b: Y.Doc) => { Y.applyUpdate(b, save(a)); Y.applyUpdate(a, save(b)); };
it('waits for an answer, then changes only what differs', () => {
  const d = make(), was = readBlocks(d), id = addSuggestion(d, edit(d, 1, 1, ['Rain on the old tin roof.']), 'Louder', 'a', '')!; expect(readBlocks(d)).toEqual(was); const n = listNotes(d)[0]; expect([n.text, n.line, n.done, n.change!.length]).toEqual(['Louder', 1, false, 1]);
  const um = new Y.UndoManager([d.getXmlFragment(FRAGMENT), d.getMap('notes')], { trackedOrigins: new Set([ACCEPT]) }); expect(accept(d, id)).toBe(true); expect(texts(d)[1]).toBe('Rain on the old tin roof.'); expect(readBlocks(d)[1].runs.find(r => r.b)?.t.trim()).toContain('old'); expect([listNotes(d)[0].done, listNotes(d)[0].answer]).toEqual([true, 'yes']); expect(accept(d, id)).toBe(false);
  um.undo(); expect(readBlocks(d)).toEqual(was); expect([listNotes(d)[0].done, listNotes(d)[0].answer]).toEqual([false, undefined]); um.redo(); expect(listNotes(d)[0].answer).toBe('yes');
});
it('adds, cuts and changes the kind of line', () => {
  const d = make(), e = edit(d, 2, 3, ['BEN', null]); e.splice(1, 0, { el: 'paren', text: 'quietly' }, { el: 'dialogue', text: 'Stay.' }); e.unshift({ el: 'action', text: 'A knock.' }); const id = addSuggestion(d, e, '', 'a', '')!; accept(d, id);
  expect(readBlocks(d).map(b => [b.el, textOf(b)]).slice(1, 6)).toEqual([['action', 'Rain on the old roof.'], ['action', 'A knock.'], ['character', 'BEN'], ['paren', '(quietly)'], ['dialogue', 'Stay.']]); expect(texts(d).length).toBe(8);
  const k = make(), one = startEdits(k, 5, 5); one[0].el = 'transition'; one[0].text = 'cut to:'; accept(k, addSuggestion(k, one, '', 'a', '')!); expect(readBlocks(k)[5]).toEqual(block('transition', 'CUT TO:')); const only = newDoc({ blocks: [block('action', 'x')], titlePage: { title: '' } }); accept(only, addSuggestion(only, edit(only, 0, 0, [null]), '', 'a', '')!); expect(texts(only)).toEqual(['']);
});
it('says no to nothing, and can be declined', () => { const d = make(); expect(addSuggestion(d, startEdits(d, 0, 3), 'x', 'a', '')).toBeNull(); expect(tidy(edit(d, 3, 3, ['  '])[0]).cut).toBe(true); const id = addSuggestion(d, edit(d, 3, 3, ['Go.']), '', 'a', '')!, was = texts(d); addReply(d, id, 'Why?', 'b'); decline(d, id); expect([listNotes(d)[0].answer, listNotes(d)[0].replies.length]).toEqual(['no', 1]); expect(texts(d)).toEqual(was); deleteNote(d, id); expect(listNotes(d)).toEqual([]); });
it('follows its lines, and says when they changed or went', () => {
  const d = make(), id = addSuggestion(d, edit(d, 3, 3, ['Go home tonight.']), '', 'a', '')!, e = () => listNotes(d)[0].change!; moveLines(d, 0, 4, 6); expect(standing(d, e())).toEqual({ stale: 0, gone: 0, usable: true }); expect(listNotes(d)[0].line).toBe(5); accept(d, id); expect(texts(d)[5]).toBe('Go home tonight.');
  const k = make(), f = k.getXmlFragment(FRAGMENT), two = addSuggestion(k, edit(k, 3, 3, ['Stay.']), '', 'a', '')!, ch = () => listNotes(k)[0].change!; ((f.get(3) as Y.XmlElement).get(0) as Y.XmlText).insert(0, 'Just '); expect(standing(k, ch()).stale).toBe(1); f.delete(3, 1); expect(standing(k, ch())).toEqual({ stale: 0, gone: 1, usable: false }); expect(accept(k, two)).toBe(false);
});
it('travels to a co-writer, and two answers at once still agree', () => { const a = make(), b = load(save(a)), id = addSuggestion(a, edit(a, 3, 3, ['Stay.']), 'Softer', 'a', 'b')!; swap(a, b); expect(listNotes(b)[0].change).toEqual(listNotes(a)[0].change); accept(a, id); decline(b, id); swap(a, b); expect(texts(a)).toEqual(texts(b)); expect(listNotes(a)).toEqual(listNotes(b)); });
it('shows older versions something they can read, and ignores nonsense', () => { const d = make(); addSuggestion(d, edit(d, 3, 3, ['Stay.']), 'Softer', 'a', ''); expect([...d.getMap<Y.Map<any>>('notes').values()][0].get('text')).toBe('Softer\nSuggestion: Stay.'); for (const bad of [null, 5, 'x', '{}', '[]', '[{"el":"action","text":"new"}]', '[{"line":"a:b"}]']) expect(readEdits(bad)).toBeNull(); const r = readEdits('[{"line":"1:2","el":"<b>","text":7,"cut":"yes"}]')!; expect(r).toEqual([{ line: '1:2', el: 'action', wasEl: 'action', was: '', text: '' }]); });
