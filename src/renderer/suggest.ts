// The window for suggesting a change: each line in a box of its own, to reword, cut, or add to.
import type { EditorView } from 'prosemirror-view';
import type * as Y from 'yjs';
import { compareWords } from '../shared/compare';
import { ELEMENTS, type El, upper } from '../shared/script';
import { type Edit, MAX_EDIT, MAX_EDITS, changes, startEdits, tidy, worth } from '../shared/suggest';
import { ask, btn, h, icon } from './ui';
const NAMES: Record<El, string> = { scene: 'Scene', action: 'Action', character: 'Character', dialogue: 'Dialogue', paren: 'Parenthetical', transition: 'Transition' };

export async function suggestDialog(view: EditorView, doc: Y.Doc): Promise<{ edits: Edit[]; say: string } | null> {
  const { from, to, empty } = view.state.selection, a = view.state.doc.resolve(from).index(0), end = view.state.doc.resolve(to), b = empty ? a : Math.max(a, end.index(0) - (end.parentOffset === 0 && end.index(0) > a ? 1 : 0));
  const rows: { edit: Edit; el: HTMLElement; read: () => Edit }[] = [], list = h('div', { class: 'suggest-rows' }), say = h('input', { type: 'text', placeholder: 'Why? (optional)', 'aria-label': 'Why', maxlength: 500 });
  const row = (edit: Edit) => {
    const kind = h('select', { 'aria-label': 'Kind of line' }, ELEMENTS.map(e => h('option', { value: e, selected: e === edit.el }, NAMES[e]))), text = h('textarea', { rows: 1, 'aria-label': 'Line', maxlength: MAX_EDIT, spellcheck: true }); text.value = edit.text; let cut = false;
    const el = h('div', { class: 'suggest-row' }, kind, text, btn(icon('plus'), 'Add a line after this one', () => { if (rows.length >= MAX_EDITS) return; const r = row({ el: kind.value === 'character' ? 'dialogue' : kind.value === 'dialogue' ? 'character' : 'action', text: '' }); rows.splice(rows.indexOf(me) + 1, 0, r); el.after(r.el); r.el.querySelector('textarea')!.focus(); }, { class: 'quiet' }),
      btn(icon('close'), edit.line ? 'Cut this line, or keep it' : 'Take this line out', () => { if (!edit.line) { rows.splice(rows.indexOf(me), 1); el.remove(); return; } cut = !cut; el.classList.toggle('cut', cut); text.disabled = kind.disabled = cut; }, { class: 'quiet tip-left' }));
    const me = { edit, el, read: () => ({ ...edit, el: kind.value as El, text: text.value, ...(cut && { cut: true }) }) }; return me;
  };
  for (const e of startEdits(doc, a, b)) { const r = row(e); rows.push(r); list.append(r.el); }
  setTimeout(() => list.querySelector('textarea')?.select()); if (!(await ask('Suggest a change', [h('p', {}, 'Write it the way you would like it. The script stays as it is until someone accepts.'), list, say], 'Suggest', 'suggest-dialog'))) return null;
  const edits = rows.map(r => tidy(r.read())); return worth(edits) ? { edits, say: say.value.trim() } : { edits: [], say: '' };
}
/** The lines as they would become, with what is new and what goes. */
export const showEdits = (edits: Edit[]) => h('div', { class: 'suggestion' }, edits.filter(changes).map(e => { const look = (t: string) => (e.el === 'scene' || e.el === 'character' || e.el === 'transition' ? upper(t) : t);
  return h('div', { class: 'suggestion-line' }, h('span', { class: 'soft' }, e.cut ? `Cut ${NAMES[e.el].toLowerCase()}` : !e.line ? `New ${NAMES[e.el].toLowerCase()}` : e.el !== e.wasEl ? `${NAMES[e.wasEl!]} becomes ${NAMES[e.el].toLowerCase()}` : NAMES[e.el]), h('p', {}, e.cut ? h('del', {}, look(e.was!)) : !e.line ? h('ins', {}, look(e.text)) : compareWords(look(e.was!), look(e.text)).map(w => (w.kind === 'same' ? w.text : h(w.kind === 'add' ? 'ins' : 'del', {}, w.text))))); }));
