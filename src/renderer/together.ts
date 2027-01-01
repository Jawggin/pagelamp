// Draws notes and "what changed" around the page. Pins float over the page and never move the text.
import { scaleOf } from './zoom';
import { Plugin, PluginKey } from 'prosemirror-state';
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
import * as Y from 'yjs';
import { FRAGMENT } from '../shared/ydoc';
import { Changes, Note, Person, addNote, addReply, deleteNote, deleteReply, editNote, introduce, listNotes, listPeople, Me, onReply } from '../shared/people';
import { current, posOf, step as undoStep } from './commands';
import { appear, glide } from './motion';
import { accept, addSuggestion, decline, standing } from '../shared/suggest';
import { showEdits, suggestDialog } from './suggest';
import { btn, h, icon, key as keys, plural, toast } from './ui';

const key = new PluginKey<DecorationSet>('together');
export const togetherPlugin = () => new Plugin<DecorationSet>({
  key, state: { init: () => DecorationSet.empty, apply: (tr, v) => tr.getMeta(key) ?? v.map(tr.mapping, tr.doc) },
  props: { decorations: s => key.getState(s) },
});
const who = (p?: Person) => p?.name ?? 'Your co-writer';

export function together(view: EditorView, doc: Y.Doc, sheet: HTMLElement, me: () => Me, changes: Changes, jump: (line: number) => void) {
  const layer = h('div', { class: 'layer' }); sheet.append(layer);
  // Built once and only relabelled: a button that is replaced mid-press never gets its click.
  const go = (d: number) => { if (!places.length) return; step = (step + d + places.length) % places.length; jump(places[step]); };
  const barText = h('span', { role: 'status' });
  const bar = h('div', { class: 'changes', hidden: true }, barText, btn(icon('up'), 'Previous change', () => go(step < 0 ? 0 : -1), { class: 'quiet' }), btn(icon('down'), 'Next change', () => go(1), { class: 'quiet' }), btn('Got it', '', () => { changes.clear(); step = -1; draw(); view.focus(); }));
  const text = h('textarea', { rows: 3, placeholder: 'Write a note about this line', 'aria-label': 'Note', onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); add(); } if (e.key === 'Escape') view.focus(); } });
  const to = h('select', { 'aria-label': 'Who is it for?' }), on = h('div', { class: 'quote' }), list = h('div', { class: 'note-list' });
  const panel = h('aside', { class: 'notes', hidden: true, 'aria-label': 'Notes' }, h('h2', {}, 'Notes'), h('div', { class: 'compose' }, on, text, h('div', { class: 'row' }, to, h('button', { type: 'button', class: 'primary', onclick: () => add() }, 'Add note')), h('button', { type: 'button', class: 'quiet suggest-open', onclick: () => suggest() }, 'Suggest a change…')), list);
  const button = btn('Notes', 'Pin a note to a line, for yourself or your co-writer', () => toggle(), { 'data-lesson': 'leave-notes' });
  // One box, kept while the list around it is redrawn, so a half-written reply is never lost.
  let replying = '';
  const reply = h('textarea', { rows: 1, class: 'reply-box', placeholder: 'Reply, then press Enter', 'aria-label': 'Reply', maxlength: 2000, onkeydown: (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } else if (e.key === 'Escape') { e.preventDefault(); startReply(''); view.focus(); } } });
  const answer = h('div', { class: 'answer' }, reply, h('button', { type: 'button', class: 'primary', onclick: () => send() }, 'Send'));
  function startReply(id: string) { if (id !== replying) reply.value = ''; replying = id; drawn = ''; draw(); if (id) { reply.focus(); answer.scrollIntoView({ block: 'nearest' }); } }
  function send() { const t = reply.value.trim(); if (!t) { reply.focus(); return; } introduce(doc, me()); addReply(doc, replying, t, me().id); startReply(''); }
  const quiet = onReply(doc, r => { if (r.by !== me().id) toast(`${name(r.by, listPeople(doc))} replied to a note.`); });
  const met = new Set<string>(); let first = true; // what has been shown before, so only new things move in
  let showDone = false, timer = 0, step = -1, places: number[] = [];

  let opened = () => {};
  function toggle(open = !!panel.hidden) { if (open) opened(); if (open === panel.hidden) glide(sheet.parentElement, () => { panel.hidden = !open; }); button.classList.toggle('on', open); if (open) { refresh(); text.focus(); } else view.focus(); }
  function add() {
    const t = text.value.trim(); if (!t) { text.focus(); return; }
    introduce(doc, me()); addNote(doc, current(view.state).index, t, me().id, to.value); text.value = ''; refresh();
  }
  async function suggest() {
    const r = await suggestDialog(view, doc); if (!r) { view.focus(); return; } if (!r.edits.length) { toast('Nothing was different, so there is nothing to suggest.'); view.focus(); return; }
    introduce(doc, me()); const id = addSuggestion(doc, r.edits, r.say, me().id, to.value); if (!id) { toast('Those lines are gone.', true); return; } if (panel.hidden) toggle(true); draw(); list.querySelector(`[data-note="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  }
  const yes = (n: Note) => { step2(); if (accept(doc, n.id)) toast(`It is in the script. ${keys('Mod+Z')} undoes it.`); else toast('Those lines are gone, so this cannot be used.', true); step2(); if (n.line >= 0) jump(Math.min(n.line, view.state.doc.childCount - 1)); };
  const step2 = () => undoStep(view.state);
  function verdict(n: Note) {
    if (n.done) return h('p', { class: 'soft' }, n.answer === 'yes' ? 'Accepted' : 'Declined'); const s = standing(doc, n.change!);
    return h('div', { class: 'verdict' }, s.usable ? s.stale + s.gone > 0 && h('p', { class: 'soft' }, s.gone ? 'Some of these lines are gone.' : 'The script has changed here since.') : h('p', { class: 'soft' }, 'These lines are gone.'),
      s.usable && h('button', { type: 'button', class: 'primary', onclick: () => yes(n) }, s.stale || s.gone ? 'Use it anyway' : 'Accept'), h('button', { type: 'button', onclick: () => decline(doc, n.id) }, 'Decline'));
  }
  const name = (id: string, all: Person[]) => (id === me().id ? 'you' : all.find(p => p.id === id)?.name ?? 'someone');
  function card(n: Note, all: Person[]) {
    return h('div', { class: 'note-card' + (n.done ? ' done' : ''), 'data-note': n.id },
      h('button', { type: 'button', class: 'quote', disabled: n.line < 0, onclick: () => jump(n.line) }, n.line < 0 ? `${n.quote || 'A line'} (removed)` : view.state.doc.child(n.line).textContent.slice(0, 60) || 'Empty line'),
      n.text && h('p', {}, n.text), n.change && showEdits(n.change), n.change && verdict(n), n.replies.map(r => h('div', { class: 'reply', 'data-reply': r.id }, h('div', { class: 'reply-who' }, h('span', { class: 'dot', style: `background:${all.find(p => p.id === r.by)?.color ?? '#888'}` }), name(r.by, all), r.by === me().id && h('button', { type: 'button', class: 'quiet reply-remove', 'aria-label': 'Delete my reply', onclick: () => deleteReply(doc, n.id, r.id) }, '×')), h('p', {}, r.text))),
      replying === n.id && !n.done ? answer : null, h('div', { class: 'note-foot' }, h('span', {}, `From ${name(n.by, all)}${n.to ? `, for ${name(n.to, all)}` : ''}`), h('span', { class: 'fill' }), !n.done && replying !== n.id && h('button', { type: 'button', class: 'quiet', onclick: () => startReply(n.id) }, 'Reply'),
        !(n.change && (!n.done || n.answer === 'yes')) && h('button', { type: 'button', class: 'quiet', onclick: () => editNote(doc, n.id, { done: !n.done }) }, n.done ? 'Reopen' : 'Done'), n.done && h('button', { type: 'button', class: 'quiet danger', onclick: () => deleteNote(doc, n.id) }, 'Delete')));
  }
  let drawn = '', pinned = '';
  function draw() {
    if (view.isDestroyed || doc.getXmlFragment(FRAGMENT).length !== view.state.doc.childCount) return;
    const all = listPeople(doc), notes = listNotes(doc), open = notes.filter(n => !n.done), done = notes.filter(n => n.done), { changed, removed } = changes.find();
    // highlights
    const size = view.state.doc.content.size, decos = changed.map(c => { const p = posOf(view.state.doc, c.line) + 1; return Decoration.inline(Math.min(p + c.from, size), Math.min(p + c.to, size), { class: 'changed', style: `--who:${c.by?.color ?? '#c2410c'}`, title: `${{ type: 'Line type changed', text: 'Written', moved: 'Scene moved here' }[c.kind]} by ${who(c.by)}` }); });
    if (decos.length || key.getState(view.state) !== DecorationSet.empty) view.dispatch(view.state.tr.setMeta(key, decos.length ? DecorationSet.create(view.state.doc, decos) : DecorationSet.empty));
    // pins and removed marks
    const box = sheet.getBoundingClientRect(), z = scaleOf(sheet), pins: HTMLElement[] = [], byLine = new Map<number, Note[]>();
    open.forEach(n => n.line >= 0 && byLine.set(n.line, [...(byLine.get(n.line) ?? []), n]));
    byLine.forEach((ns, line) => {
      const y = ((view.nodeDOM(posOf(view.state.doc, line)) as HTMLElement).getBoundingClientRect().top - box.top) / z;
      pins.push(h('button', { type: 'button', class: 'pin', style: `top:${y - 3}px;--who:${all.find(p => p.id === ns[0].by)?.color ?? '#666'}`, title: ns.map(n => n.text || 'A suggested change').join('\n'), 'aria-label': `${plural(ns.length, 'note')} on this line`, onclick: () => { toggle(true); list.querySelector(`[data-note="${ns[0].id}"]`)?.scrollIntoView({ block: 'nearest' }); } }, ns.some(n => n.change) ? '±' : String(ns.length)));
    });
    const others = all.filter(p => p.id !== me().id), partner = others.length === 1 ? others[0] : undefined;
    removed.forEach(r => {
      const p = posOf(view.state.doc, r.line) + 1 + Math.min(r.at, view.state.doc.child(r.line).content.size), c = view.coordsAtPos(p);
      pins.push(h('span', { class: 'removed', style: `top:${(c.top - box.top) / z}px;left:${(c.left - box.left) / z}px;--who:${partner?.color ?? '#c2410c'}`, title: `${who(partner)} removed: ${r.text.slice(0, 300)}` }));
    });
    const look = pins.map(x => x.outerHTML).join(); if (look !== pinned) { pinned = look; layer.replaceChildren(...pins); }
    // bar
    places = [...new Set([...changed, ...removed].map(c => c.line))].sort((a, b) => a - b);
    bar.hidden = !places.length;
    const names = [...new Set([...changed.map(c => who(c.by)), ...removed.map(() => who(partner))])].join(' and ');
    const said = `${names} changed ${plural(places.length, 'line')} while you were apart`; if (barText.textContent !== said) barText.textContent = said;
    // panel
    button.textContent = open.length ? `Notes (${open.length})` : 'Notes';
    if (panel.hidden) return;
    line();
    const options = [['', 'For anyone'], [me().id, 'For me'], ...others.map(p => [p.id, `For ${p.name}`])], k = JSON.stringify(options);
    if (to.dataset.k !== k) { const was = to.value; to.dataset.k = k; to.replaceChildren(...options.map(([v, l]) => h('option', { value: v }, l))); to.value = options.some(o => o[0] === was) ? was : ''; }
    const now = JSON.stringify([notes, all, showDone, open.map(n => n.change && standing(doc, n.change)), notes.map(n => n.line >= 0 && view.state.doc.child(n.line).textContent)]);
    if (now === drawn) return; drawn = now;
    const typing = document.activeElement === reply, a = reply.selectionStart, b = reply.selectionEnd; if (replying && !open.some(n => n.id === replying)) { replying = ''; reply.value = ''; }
    list.replaceChildren(...(open.length ? open.map(n => card(n, all)) : [h('p', { class: 'soft' }, 'No open notes.')]),
      ...(done.length ? [h('button', { type: 'button', class: 'quiet soft', onclick: () => { showDone = !showDone; refresh(); } }, `${showDone ? 'Hide' : 'Show'} done (${done.length})`), ...(showDone ? done.map(n => card(n, all)) : [])] : []));
    if (typing && reply.isConnected) { reply.focus({ preventScroll: true }); reply.setSelectionRange(a, b); }
    list.querySelectorAll<HTMLElement>('[data-note], [data-reply]').forEach(e => { const id = e.dataset.note ?? e.dataset.reply!; if (!met.has(id)) { met.add(id); if (!first) appear(e); } }); first = false;
  }
  function line() { on.textContent = `On: ${current(view.state).text.slice(0, 60) || 'this empty line'}`; }
  /** Soon, but not on every keystroke. */
  function refresh() { clearTimeout(timer); timer = window.setTimeout(draw, 60); }
  // Drawing highlights also ends in an (empty) transaction. Reacting to those would redraw forever.
  const onEdit = (tr: Y.Transaction) => { if (tr.changed.size) refresh(); };
  doc.on('afterTransaction', onEdit); refresh();
  return { whenOpened: (f: () => void) => { opened = f; }, panel, bar, button, toggle, refresh, suggest, line: () => { if (!panel.hidden) line(); }, stop: () => { clearTimeout(timer); doc.off('afterTransaction', onEdit); changes.stop(); quiet(); } };
}
