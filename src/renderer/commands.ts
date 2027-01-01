import { Fragment, Node, Slice } from 'prosemirror-model';
import { Command, EditorState, TextSelection, Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { undo as yUndo, redo as yRedo, yUndoPluginKey } from 'y-prosemirror';
import { El, ELEMENTS, Line, NEXT, charactersIn, convertPlain, duals, formatCue, isBlank, isCaps, parseCue, suggestSpeaker, upper } from '../shared/script';
import { line, schema } from './schema';

/** A co-writer's app could send a kind of line that does not exist. Until it is put right, it counts as action. */
const elOf = (n: Node): El => (ELEMENTS.includes(n.attrs.el) ? n.attrs.el : 'action');
export interface Cur { index: number; pos: number; node: Node; el: El; text: string; offset: number; blank: boolean }
export function current(state: EditorState): Cur {
  const $f = state.selection.$from, node = $f.depth ? $f.parent : state.doc.child(Math.min($f.index(0), state.doc.childCount - 1));
  const index = Math.min($f.index(0), state.doc.childCount - 1);
  const pos = $f.depth ? $f.before(1) : 0;
  return { index, pos, node, el: elOf(node), text: node.textContent, offset: $f.depth ? $f.parentOffset : 0, blank: isBlank(node.attrs.el, node.textContent) };
}
const linesCache = new WeakMap<Node, Line[]>();
export function lines(doc: Node): Line[] {
  let l = linesCache.get(doc);
  if (!l) { l = []; doc.forEach(n => l!.push({ el: elOf(n), text: n.textContent, ...(n.attrs.dual && { dual: true }) })); linesCache.set(doc, l); }
  return l;
}
export const posOf = (doc: Node, index: number) => { let p = 0; for (let i = 0; i < index; i++) p += doc.child(i).nodeSize; return p; };
/** The character line that a dialogue or parenthetical belongs to (or the line itself). */
export function cueIndex(doc: Node, index: number): number {
  for (let i = index; i >= 0; i--) { const el = doc.child(i).attrs.el; if (el === 'character') return i; if (el !== 'dialogue' && el !== 'paren') return -1; }
  return -1;
}
export const suggestion = (state: EditorState): string | null => {
  const c = current(state);
  return state.selection.empty && c.el === 'character' && c.blank ? suggestSpeaker(lines(state.doc), c.index) : null;
};

/** Change only the letters that differ, so cursors and a co-writer's edits stay put. */
export function setText(tr: Transaction, pos: number, node: Node, next: string) {
  const old = node.textContent;
  if (old === next) return tr;
  let a = 0; while (a < old.length && a < next.length && old[a] === next[a]) a++;
  let b = 0; while (b < old.length - a && b < next.length - a && old[old.length - 1 - b] === next[next.length - 1 - b]) b++;
  const mid = next.slice(a, next.length - b), from = pos + 1 + a, to = pos + 1 + old.length - b;
  return mid ? tr.replaceWith(from, to, schema.text(mid, node.childCount ? tr.doc.resolve(from).marks() : undefined)) : tr.delete(from, to);
}

// ---------- undo ----------
const manager = (state: EditorState) => yUndoPluginKey.getState(state)?.undoManager;
/** Start a new undo step. */
export const step = (state: EditorState) => manager(state)?.stopCapturing();
let converted: { raw: string; depth: number } | null = null, declined: string | null = null;
export const undo: Command = state => {
  // Undoing a conversion means "no, I meant what I typed": do not convert that text again.
  if (converted && manager(state)?.undoStack.length === converted.depth) declined = converted.raw;
  converted = null;
  return yUndo(state) as unknown as boolean;
};
export const redo: Command = state => yRedo(state) as unknown as boolean;

// ---------- elements ----------
export const setElement = (el: El): Command => (state, dispatch) => {
  if (!dispatch) return true;
  step(state);
  const { from, to, empty } = state.selection, tr = state.tr;
  const only = current(state);
  state.doc.nodesBetween(from, to, (n, pos) => {
    if (n.type.name !== 'line') return true;
    const at = tr.mapping.map(pos), was = n.attrs.el as El, t = n.textContent;
    if (was === el) return false;
    tr.setNodeMarkup(at, null, { el });
    if (el === 'paren') { if (!t.startsWith('(')) tr.insertText('(', at + 1); if (!t.endsWith(')')) tr.insertText(')', tr.doc.nodeAt(at)!.nodeSize + at - 1); }
    else if (was === 'paren') { if (t.endsWith(')')) tr.delete(at + n.nodeSize - 2, at + n.nodeSize - 1); if (t.startsWith('(')) tr.delete(at + 1, at + 2); }
    return false;
  });
  if (empty && el === 'paren' && only.blank) tr.setSelection(TextSelection.create(tr.doc, only.pos + 2));
  dispatch(tr.scrollIntoView());
  return true;
};
export const cycleElement = (dir: 1 | -1): Command => (state, dispatch, view) => {
  const c = current(state);
  if (!state.selection.empty || !c.blank) return true; // Tab never does anything surprising to written text
  return setElement(ELEMENTS[(ELEMENTS.indexOf(c.el) + dir + ELEMENTS.length) % ELEMENTS.length])(state, dispatch, view);
};
export const acceptSuggestion: Command = (state, dispatch) => {
  const s = suggestion(state); if (!s) return false;
  const c = current(state);
  if (dispatch) { step(state); const tr = state.tr.insertText(s, c.pos + 1, c.pos + c.node.nodeSize - 1); addAfter(tr, c.pos, 'dialogue'); dispatch(tr.scrollIntoView()); }
  return true;
};
function addAfter(tr: Transaction, pos: number, el: El) {
  const at = pos + tr.doc.nodeAt(pos)!.nodeSize;
  tr.insert(at, line(el)).setSelection(TextSelection.create(tr.doc, at + 1));
}

// ---------- Enter ----------
export const enter = (plain: () => boolean): Command => (state, dispatch, view) => {
  if (!dispatch || !view) return true;
  if (!state.selection.empty) { dispatch(state.tr.deleteSelection()); state = view.state; }
  const c = current(state), { el, text, offset } = c;
  if (c.blank) {
    if (el === 'action') return true; // spacing is automatic, so there is nothing to add
    return setElement(el === 'paren' ? 'dialogue' : 'action')(state, dispatch, view);
  }
  const atEnd = !text.slice(offset).trim() || (el === 'paren');
  if (plain() && atEnd && text !== declined) {
    const known = charactersIn(lines(state.doc).filter((_, i) => i !== c.index));
    const parts = convertPlain(text, el, known);
    if (parts) {
      step(state);
      // Shown exactly as typed first, outside history, so one undo lands on the raw text and not on capitals.
      if (isCaps(el)) { dispatch(state.tr.setNodeMarkup(c.pos, null, { el: 'action' }).setMeta('addToHistory', false)); state = view.state; step(state); }
      const node = state.doc.nodeAt(c.pos)!, color = c.node.attrs.color; // tidying a heading keeps its color
      const made = parts.map(p => (p.text !== undefined ? schema.node('line', { el: p.el, color: p.el === 'scene' ? color : null }, p.text ? schema.text(p.text) : undefined) : schema.node('line', { el: p.el }, node.content.cut(p.from!, p.to))));
      const last = parts[parts.length - 1].el;
      const tr = state.tr.replaceWith(c.pos, c.pos + node.nodeSize, [...made, line(NEXT[last])]);
      const end = c.pos + made.reduce((n, m) => n + m.nodeSize, 0);
      dispatch(tr.setSelection(TextSelection.create(tr.doc, end + 1)).scrollIntoView());
      step(view.state);
      converted = { raw: text, depth: manager(view.state)?.undoStack.length ?? 0 };
      return true;
    }
  }
  declined = null;
  step(state);
  const tr = state.tr;
  if (atEnd) addAfter(tr, c.pos, NEXT[el]);
  else if (!text.slice(0, offset).trim()) tr.insert(c.pos, line(el === 'dialogue' ? 'dialogue' : 'action'));
  else tr.split(state.selection.from, 1, [{ type: schema.nodes.line, attrs: { el: el === 'dialogue' || el === 'character' ? 'dialogue' : 'action' } }]);
  dispatch(tr.scrollIntoView());
  return true;
};
export const softBreak: Command = (state, dispatch) => {
  const el = current(state).el;
  if (isCaps(el) || el === 'paren') return true;
  dispatch?.(state.tr.insertText('\n').scrollIntoView());
  return true;
};

// ---------- deleting ----------
export const backspace: Command = (state, dispatch, view) => {
  const c = current(state);
  if (!state.selection.empty) return false;
  if (c.el === 'paren' && c.blank && c.text) return setElement('dialogue')(state, dispatch, view);
  if (c.offset > 0 || c.index === 0) return false;
  const prev = state.doc.child(c.index - 1), start = c.pos - prev.nodeSize;
  if (!dispatch) return true;
  if (!c.text) { const tr = state.tr.delete(c.pos, c.pos + c.node.nodeSize); dispatch(tr.setSelection(TextSelection.create(tr.doc, c.pos - 1)).scrollIntoView()); }
  else if (!prev.content.size) dispatch(state.tr.delete(start, c.pos).scrollIntoView());
  else dispatch(state.tr.join(c.pos).scrollIntoView());
  return true;
};
export const deleteForward: Command = (state, dispatch) => {
  const c = current(state);
  if (!state.selection.empty || c.offset < c.node.content.size || c.index === state.doc.childCount - 1) return false;
  if (!c.text) { dispatch?.(state.tr.delete(c.pos, c.pos + c.node.nodeSize)); return true; }
  dispatch?.(state.tr.join(c.pos + c.node.nodeSize));
  return true;
};

// ---------- typing ----------
const ph = '(?:int|ext|i\\/e|int\\.?\\/ext|ext\\.?\\/int)';
const HEADING_START = new RegExp(`^${ph}\\.$`, 'i');
export function typed(view: EditorView, from: number, to: number, text: string): boolean {
  const state = view.state, c = current(state);
  if (from !== to) return false;
  const next = c.text.slice(0, c.offset) + text;
  if (text === '.' && c.offset === c.text.length && HEADING_START.test(next) && ['action', 'character', 'transition'].includes(c.el)) {
    view.dispatch(state.tr.insertText(text, from, to).setNodeMarkup(c.pos, null, { el: 'scene' }).scrollIntoView());
    return true;
  }
  if (text === '(' && c.el === 'dialogue' && !c.text) return setElement('paren')(state, view.dispatch, view);
  if (text === ')' && c.el === 'paren' && c.text[c.offset] === ')') { view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, from + 1))); return true; }
  return false;
}
export function insertLines(state: EditorState, nodes: Node[]): Transaction {
  const tr = state.tr; if (!state.selection.empty) tr.deleteSelection();
  const $f = tr.selection.$from, node = $f.parent, pos = $f.before(1);
  let at: number;
  if (isBlank(node.attrs.el, node.textContent)) { tr.replaceWith(pos, pos + node.nodeSize, nodes); at = pos; }
  else {
    if ($f.parentOffset === 0) at = pos;
    else if ($f.parentOffset === node.content.size) at = pos + node.nodeSize;
    else { tr.split($f.pos); at = $f.pos + 1; }
    tr.insert(at, nodes);
  }
  const end = at + nodes.reduce((n, m) => n + m.nodeSize, 0);
  return tr.setSelection(TextSelection.create(tr.doc, end - 1)).scrollIntoView();
}
export const wholeLines = (s: Slice) => { const out: Node[] = []; (s.content as Fragment).forEach(n => n.type.name === 'line' && out.push(n)); return out; };

export const caretAt = (doc: Node, pos: number) => TextSelection.create(doc, pos);
// ---------- used by the toolbar ----------
/** An empty scene heading, as line number `at`. An empty last line makes way for it. */
export function insertScene(view: EditorView, at: number) {
  const { doc, tr } = view.state, last = doc.child(doc.childCount - 1), end = at >= doc.childCount, over = end && last.attrs.el !== 'scene' && isBlank(last.attrs.el, last.textContent), pos = posOf(doc, over ? doc.childCount - 1 : Math.min(at, doc.childCount));
  if (over) tr.replaceWith(pos, pos + last.nodeSize, line('scene')); else tr.insert(pos, line('scene'));
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 1)));
}
/** Take out whole lines. A script always keeps one, so taking everything leaves an empty heading. */
export function deleteLines(view: EditorView, from: number, count: number) {
  const { doc, tr } = view.state, a = posOf(doc, from), b = posOf(doc, from + count); if (count >= doc.childCount) tr.replaceWith(a, b, line('scene')); else tr.delete(a, b);
  view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(a + 1, tr.doc.content.size - 1)))));
}
/** A cue on a line of its own: this line if it is empty, otherwise the next one. */
export function addCue(view: EditorView, text: string) {
  const { state } = view, c = current(state), node = schema.node('line', { el: 'action' }, schema.text(text)); step(state);
  const at = c.blank ? c.pos : c.pos + c.node.nodeSize, tr = c.blank ? state.tr.replaceWith(c.pos, c.pos + c.node.nodeSize, node) : state.tr.insert(at, node);
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + node.nodeSize - 1)).scrollIntoView()); step(view.state); view.focus();
}
export function setLineColor(view: EditorView, index: number, color: string | null) {
  const { doc } = view.state; if (index < 0 || index >= doc.childCount) return;
  const node = doc.child(index); if (node.attrs.color === color) return;
  view.dispatch(view.state.tr.setNodeMarkup(posOf(doc, index), null, { ...node.attrs, color }));
}
export function setLineText(view: EditorView, index: number, text: string) {
  const doc = view.state.doc; if (index < 0 || index >= doc.childCount) return;
  const tr = setText(view.state.tr, posOf(doc, index), doc.child(index), text);
  if (tr.docChanged) view.dispatch(tr);
}
export function setSpeaker(view: EditorView, name: string) {
  const state = view.state, c = current(state), i = cueIndex(state.doc, c.index);
  step(state);
  if (i < 0) {
    // Speech with nobody's name on it: add the missing name above it.
    let first = c.index; while (first > 0 && ['dialogue', 'paren'].includes(state.doc.child(first - 1).attrs.el)) first--;
    view.dispatch(state.tr.insert(posOf(state.doc, first), line('character', upper(name))));
    return;
  }
  const node = state.doc.child(i), pos = posOf(state.doc, i), old = parseCue(node.textContent);
  const tr = setText(state.tr, pos, node, formatCue({ name, ext: old.ext }));
  if (i === c.index) {
    const after = pos + tr.doc.nodeAt(pos)!.nodeSize, next = tr.doc.nodeAt(after);
    if (c.blank) {
      if (!next || !['dialogue', 'paren'].includes(next.attrs.el)) addAfter(tr, pos, 'dialogue');
      else tr.setSelection(TextSelection.create(tr.doc, after + 1));
    } else tr.setSelection(TextSelection.create(tr.doc, after - 1));
  }
  view.dispatch(tr.scrollIntoView());
}
export function toggleExtension(view: EditorView, ext: string) {
  const { doc } = view.state, i = cueIndex(doc, current(view.state).index); if (i < 0) return;
  const cue = parseCue(doc.child(i).textContent); if (!cue.name) return;
  const other = ['V.O.', 'O.S.', 'O.C.'];
  const rest = cue.ext.filter(e => !other.includes(e));
  setLineText(view, i, formatCue({ name: cue.name, ext: cue.ext.includes(ext) ? rest : [ext, ...rest] }));
}
/** Which two speeches the cursor could put side by side: the line to mark, and whether it is already marked. */
export function dualAt(state: EditorState): { cue: number; on: boolean } | null {
  const all = lines(state.doc), at = current(state).index, i = cueIndex(state.doc, at); if (i < 0) return null;
  const had = duals(all).find(d => at >= d.a && at < d.end); if (had) return { cue: had.b, on: true };
  const fits = (cue: number) => cue > 0 && cue < all.length && all[cue].el === 'character' && duals(all.map((l, n) => (n === cue ? { ...l, dual: true } : l))).some(d => d.b === cue);
  if (fits(i)) return { cue: i, on: false }; let next = i + 1; while (next < all.length && ['dialogue', 'paren'].includes(all[next].el)) next++; return fits(next) && all[next].text.trim() ? { cue: next, on: false } : null;
}
export function toggleDual(view: EditorView): boolean {
  const d = dualAt(view.state); if (!d) return false; const node = view.state.doc.child(d.cue); step(view.state);
  view.dispatch(view.state.tr.setNodeMarkup(posOf(view.state.doc, d.cue), null, { ...node.attrs, dual: d.on ? null : true }).scrollIntoView()); step(view.state); return true;
}
export function renameCharacter(view: EditorView, from: string, to: string, mentions: boolean, along?: () => void) {
  const { state } = view, tr = state.tr, target = upper(to.trim().replace(/[()]/g, ''));
  if (!target) return 0;
  let n = 0;
  const title = (s: string) => s.toLowerCase().replace(/(^|[\s-])\p{L}/gu, x => x.toUpperCase());
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(${esc(from)}|${esc(title(from))})(?![\\p{L}\\p{N}])`, 'gu');
  step(state);
  state.doc.forEach((node, pos) => {
    const at = tr.mapping.map(pos), t = node.textContent;
    if (node.attrs.el === 'character') { const cue = parseCue(t); if (cue.name === from) { setText(tr, at, node, formatCue({ ...cue, name: target })); n++; } }
    else if (mentions) for (const m of [...t.matchAll(re)].reverse()) { const p = at + 1 + m.index; tr.insertText(m[0] === from ? target : title(target), p, p + m[0].length); }
  });
  if (tr.docChanged) { view.dispatch(tr); along?.(); } // together, so one undo takes back both
  step(view.state);
  return n;
}
