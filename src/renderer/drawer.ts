// The drawer beside the page: ideas to use later, and the cut pile.
import type { EditorView } from 'prosemirror-view';
import type { Transaction } from 'prosemirror-state';
import type * as Y from 'yjs';
import { listScenes } from '../shared/board';
import { aboutScenes, setAbout } from '../shared/cards';
import { type Cut, type Idea, MAX_CUTS, MAX_IDEA, cutTitle, isGone, isIn, worthKeeping } from '../shared/drawer';
import { parsePasted } from '../shared/fountain';
import { type Block, block, textOf } from '../shared/script';
import * as cmd from './commands';
import { appear, glide } from './motion';
import { docBlocks, fromBlock, toBlock } from './schema';
import { ago, api, attempt, btn, h, icon, key, menu, plural, toast } from './ui';

// ---------- ideas belong to the writer, not to a script ----------
let ideas: Idea[] | null = null; const watchers = new Set<() => void>();
const getIdeas = async () => (ideas ??= (await attempt(() => api.getIdeas())) ?? []);
const putIdeas = async (next: Idea[]) => { ideas = next; watchers.forEach(f => f()); await attempt(() => api.setIdeas(next)); };
export async function addIdea(text: string) { const t = text.trim().slice(0, MAX_IDEA); if (!t) return false; await putIdeas([{ id: crypto.randomUUID(), text: t, at: Date.now() }, ...(await getIdeas())]); return true; }
/** From anywhere: a small box, and back to what you were doing. */
export function ideaDialog(start = ''): Promise<boolean> {
  return new Promise(done => {
    let kept = false; const save = async () => { if (!box.value.trim()) { box.focus(); return; } kept = await addIdea(box.value); d.close(); toast(`Saved to Ideas. ${key('Mod+Shift+J')} opens them in a script.`); };
    const box = h('textarea', { rows: 4, maxlength: MAX_IDEA, autofocus: true, placeholder: 'A line, a name, a scene, anything…', 'aria-label': 'Your idea', value: start, onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); save(); } } });
    const d = h('dialog', { class: 'idea', 'aria-label': 'Save an idea', onclose: () => { d.remove(); done(kept); } }, h('h2', {}, 'Save an idea'), box, h('div', { class: 'dialog-buttons' }, h('button', { type: 'button', onclick: () => d.close() }, 'Cancel'), h('button', { type: 'button', class: 'primary', onclick: save }, 'Save')));
    document.body.append(d); d.showModal(); box.focus();
  });
}

const sessionSaid = { cut: false };
export function drawer(view: EditorView, doc: Y.Doc, id: string, o: { paper: () => HTMLElement | null; opened: () => void }) {
  let cuts: (Cut & { back?: boolean })[] = [], tab: 'ideas' | 'cuts' = 'ideas', gone = false, drawn = '', wrote = Promise.resolve<unknown>(undefined); const met = new Set<string>(); let first = true;
  api.getCuts(id).then(c => { if (!gone) { cuts = [...cuts, ...c.filter(x => !cuts.some(y => y.id === x.id))]; draw(); } }, () => {});
  const inPile = () => cuts.filter(c => !c.back), keep = () => { const now = inPile().slice(0, MAX_CUTS).map(({ back: _, ...c }) => c); wrote = wrote.then(() => attempt(() => api.setCuts(id, now))); };
  const seg = (t: typeof tab) => h('button', { type: 'button', role: 'tab', class: 'seg', onclick: () => { tab = t; drawn = ''; draw(); } }), ideaTab = seg('ideas'), cutTab = seg('cuts'), list = h('div', { class: 'drawer-list' });
  const box = h('textarea', { rows: 2, maxlength: MAX_IDEA, placeholder: 'A line, a name, a scene… then Enter', 'aria-label': 'New idea', onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); const t = box.value; box.value = ''; addIdea(t); } if (e.key === 'Escape') { e.preventDefault(); view.focus(); } } });
  const help = h('p', { class: 'soft drawer-help' }), panel = h('aside', { class: 'notes drawer', hidden: true, 'aria-label': 'Ideas and cuts' }, h('div', { class: 'refs-top' }, h('div', { class: 'segs', role: 'tablist' }, ideaTab, cutTab), btn(icon('close'), 'Close', () => { close(); view.focus(); }, { class: 'quiet tip-left' })), box, help, list);
  const button = btn(icon('drawer'), `Ideas and cuts  ${key('Mod+Shift+J')}`, () => toggle(), { class: 'quiet drawer-toggle', 'aria-pressed': 'false' });

  /** Put lines into the script, on the line after the cursor, or after line `at`. */
  function put(blocks: Block[], about: string[] = [], at?: number) {
    const n = at ?? cmd.current(view.state).index, old = view.state.doc.child(Math.min(n, view.state.doc.childCount - 1)), pos = cmd.posOf(view.state.doc, n), blank = !old.textContent.trim(), nodes = blocks.filter(b => textOf(b).trim()).map(fromBlock); if (!nodes.length) return;
    cmd.step(view.state); const tr = view.state.tr, from = blank ? pos : pos + old.nodeSize; if (blank) tr.replaceWith(pos, pos + old.nodeSize, nodes); else tr.insert(from, nodes); const end = from + nodes.reduce((s, x) => s + x.nodeSize, 0);
    view.dispatch(tr.setSelection(cmd.caretAt(tr.doc, end - 1)).scrollIntoView()); if (about.some(Boolean)) { const first = n + (blank ? 0 : 1), mine = listScenes(doc).filter(s => s.line >= first && s.line < first + nodes.length), has = aboutScenes(doc); mine.forEach((s, i) => { if (about[i] && !has.get(s.line)) setAbout(doc, s.line, about[i]); }); } cmd.step(view.state); view.focus();
  }
  const fromIdea = (t: string): Block[] => (t.includes('\n') ? parsePasted(t) : [block('action', t)]);
  const use = (kind: string, which: string, at?: number) => { if (kind === 'idea') { const i = ideas?.find(x => x.id === which); if (i) put(fromIdea(i.text), [], at); } else { const c = cuts.find(x => x.id === which); if (!c) return; put(c.blocks, c.about, at); check(); } };
  /** Anything that is in the script again is not in the pile, and the other way round after an undo. */
  function check() { const now = docBlocks(view.state.doc); let changed = false; for (const c of cuts) { const back = isIn(now, c.blocks) || (!!c.back && !isGone(now, c.blocks)); if (back !== !!c.back) { c.back = back; changed = true; } } if (changed) { keep(); draw(); } }

  function card(id2: string, kind: 'idea' | 'cut', top: string, text: Node[], foot: string, more: () => void, moreAt: (e: HTMLElement) => void) {
    return h('div', { class: 'note-card drawer-card', 'data-id': id2, draggable: 'true', ondragstart: (e: DragEvent) => { e.dataTransfer!.effectAllowed = 'copy'; e.dataTransfer!.setData(DRAG, `${kind}:${id2}`); } }, top && h('div', { class: 'film-title' }, top), h('div', { class: 'drawer-text' }, text), h('div', { class: 'note-foot' }, h('span', {}, foot), h('span', { class: 'fill' }), h('button', { type: 'button', class: 'quiet', onclick: more }, kind === 'idea' ? 'Put in script' : 'Put back'), btn(icon('more'), 'More', e => moreAt(e.currentTarget as HTMLElement), { class: 'quiet' })));
  }
  function draw() {
    if (gone) return; const pile = inPile(), mine = ideas ?? []; ideaTab.textContent = mine.length ? `Ideas (${mine.length})` : 'Ideas'; cutTab.textContent = pile.length ? `Cut pile (${pile.length})` : 'Cut pile'; for (const [b, t] of [[ideaTab, 'ideas'], [cutTab, 'cuts']] as const) { b.classList.toggle('on', tab === t); b.setAttribute('aria-selected', String(tab === t)); }
    if (panel.hidden) return; box.hidden = tab !== 'ideas'; help.textContent = tab === 'ideas' ? (mine.length ? 'The same ideas are here in every script. Drag one onto the page, or put it where your cursor is.' : 'Keep anything here for later. It is the same box in every script.') : pile.length ? 'Drag a piece onto the page, or put it back where your cursor is.' : 'When you delete something big, it waits here in case you miss it.';
    const look = JSON.stringify([tab, tab === 'ideas' ? mine : pile.map(c => c.id)]); if (look === drawn) return; drawn = look;
    list.replaceChildren(...(tab === 'ideas' ? mine.map(i => card(i.id, 'idea', '', [document.createTextNode(i.text)], ago(i.at), () => use('idea', i.id), at => menu(at, [{ label: 'Edit…', do: async () => { const t = await edit(i.text); if (t) putIdeas((ideas ?? []).map(x => (x.id === i.id ? { ...x, text: t } : x))); } }, { label: 'Delete', danger: true, do: () => { const was = ideas ?? []; putIdeas(was.filter(x => x.id !== i.id)); } }])))
      : pile.map(c => card(c.id, 'cut', cutTitle(c), c.blocks.filter(b => textOf(b).trim()).slice(cutTitle(c) ? 1 : 0, 6).map(b => h('p', { 'data-el': b.el }, textOf(b).slice(0, 200))), `${plural(c.blocks.filter(b => textOf(b).trim()).length, 'line')} · ${ago(c.at)}`, () => use('cut', c.id), at => menu(at, [{ label: 'Keep as an idea', do: () => addIdea(c.blocks.map(textOf).join('\n')) }, { label: 'Throw away', danger: true, do: () => { cuts = cuts.filter(x => x.id !== c.id); keep(); draw(); } }])))));
    list.querySelectorAll<HTMLElement>('[data-id]').forEach(e => { if (!met.has(e.dataset.id!)) { met.add(e.dataset.id!); if (!first) appear(e); } }); first = false;
  }
  function edit(t: string): Promise<string | null> { return new Promise(done => { let out: string | null = null; const a = h('textarea', { rows: 5, maxlength: MAX_IDEA, value: t, 'aria-label': 'Your idea' }), d = h('dialog', { class: 'idea', 'aria-label': 'Edit idea', onclose: () => { d.remove(); done(out); } }, h('h2', {}, 'Edit idea'), a, h('div', { class: 'dialog-buttons' }, h('button', { type: 'button', onclick: () => d.close() }, 'Cancel'), h('button', { type: 'button', class: 'primary', onclick: () => { out = a.value.trim() || null; d.close(); } }, 'Save'))); document.body.append(d); d.showModal(); a.focus(); }); }
  function close() { if (panel.hidden) return; glide(o.paper(), () => { panel.hidden = true; }); button.classList.remove('on'); button.setAttribute('aria-pressed', 'false'); }
  function toggle(on = panel.hidden, which?: typeof tab) { if (which) { tab = which; drawn = ''; } if (!on) { close(); view.focus(); return; } o.opened(); if (panel.hidden) glide(o.paper(), () => { panel.hidden = false; }); button.classList.add('on'); button.setAttribute('aria-pressed', 'true'); getIdeas().then(draw); draw(); if (tab === 'ideas') box.focus(); }
  const onIdeas = () => draw(); watchers.add(onIdeas);
  return {
    panel, button, close, toggle,
    /** Called with each change of mine, before it is shown, while the script still reads as it did. */
    before(tr: Transaction): (() => void) | undefined {
      const found: Cut[] = []; tr.steps.forEach((step, i) => { const s = step as unknown as { from: number; to: number; slice?: { size: number }; gapFrom?: number }; if (!s.slice || s.gapFrom !== undefined || s.to - s.from < 40 || s.slice.size > (s.to - s.from) / 2) return; const was = tr.docs[i].slice(s.from, s.to), blocks = (was.openStart || was.openEnd || was.content.firstChild?.type.name === 'line' ? cmd.wholeLines(was) : []).map(toBlock); const text = blocks.length ? blocks : [block(tr.docs[i].resolve(s.from).parent.attrs.el ?? 'action', tr.docs[i].textBetween(s.from, s.to))]; if (!worthKeeping(text)) return;
        const a = tr.docs[i].resolve(s.from).index(0), about = i === 0 ? aboutScenes(doc) : new Map<number, string>(); found.push({ id: crypto.randomUUID(), at: Date.now(), blocks: text, about: text.flatMap((b, n) => (b.el === 'scene' ? [about.get(a + n) ?? ''] : [])) }); });
      if (!found.length) return undefined;
      return () => { const now = docBlocks(view.state.doc), lost = found.filter(c => !isIn(now, c.blocks)); if (!lost.length) return; cuts = [...lost, ...cuts].slice(0, MAX_CUTS + 20); keep(); draw(); if (!sessionSaid.cut && !document.querySelector('.toast')) { sessionSaid.cut = true; toast(`That is in your cut pile, in case you want it back. ${key('Mod+Shift+J')}`); } };
    },
    check, showCuts: () => toggle(true, 'cuts'),
    drop(e: DragEvent): boolean { const d = e.dataTransfer?.getData(DRAG); if (!d) return false; e.preventDefault(); const p = view.posAtCoords({ left: e.clientX, top: e.clientY }), at = p ? view.state.doc.resolve(p.pos).index(0) : undefined, [kind, which] = d.split(':'); use(kind, which, at === undefined ? undefined : Math.min(at, view.state.doc.childCount - 1)); return true; },
    async stop() { gone = true; watchers.delete(onIdeas); await wrote; },
  };
}
const DRAG = 'text/x-drawer';
