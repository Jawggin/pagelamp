// Quiet help while typing: ghost text, autocomplete, and find highlights.
import { scaleOf } from './zoom';
import { EditorState, Plugin, PluginKey, TextSelection } from 'prosemirror-state';
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
import { El, TIMES, charactersIn, formatHeading, locationsIn, parseCue, parseHeading, upper } from '../shared/script';
import { acceptSuggestion, current, lines, setText, step, suggestion } from './commands';

const GHOST: Record<El, string> = {
  scene: 'where are we?', action: 'what do we see?', character: "who's talking?", dialogue: 'what do they say?', paren: ' how do they say it?', transition: 'how do we leave this scene?',
};
const PLAIN: Partial<Record<El, string>> = { scene: 'where are we?  try: int. kitchen night', action: 'what do we see?  or type jake: hello', character: "who's talking?  press Enter for action" };

interface Menu { kind: 'name' | 'place' | 'time'; items: string[]; index: number }
interface Assist { menu: Menu | null; hush: boolean; find: { q: string; hits: { from: number; to: number }[]; at: number } }
export const assistKey = new PluginKey<Assist>('assist');

function options(state: EditorState): Menu | null {
  const c = current(state);
  if (!state.selection.empty || c.offset < c.text.trimEnd().length || c.blank) return null;
  const others = lines(state.doc).filter((_, i) => i !== c.index);
  const pick = (kind: Menu['kind'], all: string[], q: string) => {
    const items = all.filter(x => x.startsWith(upper(q)) && x !== upper(q)).slice(0, 6);
    return items.length ? { kind, items, index: -1 } : null;
  };
  if (c.el === 'character' && !c.text.includes('(') && !c.text.includes(':')) return pick('name', charactersIn(others), c.text.trimStart());
  if (c.el === 'scene') {
    const t = /\s-\s*([a-z ]*)$/i.exec(c.text);
    if (t && parseHeading(c.text.slice(0, t.index)).location) return pick('time', TIMES, t[1]);
    const h = parseHeading(c.text);
    if (h.place && h.location && !h.time) return pick('place', locationsIn(others), h.location);
  }
  return null;
}
export function acceptOption(view: EditorView, item: string) {
  const a = assistKey.getState(view.state)!, c = current(view.state); if (!a.menu) return;
  let next = item;
  if (a.menu.kind === 'place') next = formatHeading({ ...parseHeading(c.text), location: item });
  if (a.menu.kind === 'time') next = c.text.replace(/\s-\s*[a-z ]*$/i, '') + ' - ' + item;
  step(view.state);
  const tr = setText(view.state.tr, c.pos, c.node, next);
  tr.setSelection(TextSelection.create(tr.doc, c.pos + 1 + next.length)).setMeta(assistKey, { menu: null });
  view.dispatch(tr.scrollIntoView());
}
function search(state: EditorState, q: string) {
  const hits: { from: number; to: number }[] = [], needle = upper(q);
  if (q) state.doc.forEach((n, pos) => { const t = upper(n.textContent); for (let i = t.indexOf(needle); i >= 0; i = t.indexOf(needle, i + needle.length)) hits.push({ from: pos + 1 + i, to: pos + 1 + i + q.length }); });
  return hits;
}
export function find(view: EditorView, q: string, move: 0 | 1 | -1) {
  const hits = search(view.state, q), old = assistKey.getState(view.state)!.find;
  let at = -1;
  if (hits.length) {
    if (move === 0 || old.at < 0) { at = hits.findIndex(h => h.from >= view.state.selection.from); if (at < 0) at = 0; }
    else at = (Math.min(old.at, hits.length - 1) + move + hits.length) % hits.length;
  }
  const tr = view.state.tr.setMeta(assistKey, { find: { q, hits, at } });
  if (at >= 0) tr.setSelection(TextSelection.create(tr.doc, hits[at].from, hits[at].to)).scrollIntoView();
  view.dispatch(tr);
  return { total: hits.length, at };
}
/** Swap the match that is lit up for something else, and go to the next one. */
export function replaceOne(view: EditorView, text: string) {
  const f = assistKey.getState(view.state)!.find, hit = f.hits[f.at]; if (!hit) return;
  step(view.state); const tr = text ? view.state.tr.insertText(text, hit.from, hit.to) : view.state.tr.delete(hit.from, hit.to);
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, hit.from + text.length))); step(view.state); find(view, f.q, 0);
}
/** All of them at once, as one thing to undo. Returns how many. */
export function replaceAll(view: EditorView, text: string): number {
  const { hits, q } = assistKey.getState(view.state)!.find; if (!hits.length) return 0;
  step(view.state); const tr = view.state.tr; for (const h of [...hits].reverse()) if (text) tr.insertText(text, h.from, h.to); else tr.delete(h.from, h.to);
  view.dispatch(tr); step(view.state); find(view, q, 0); return hits.length;
}
export const clearFind = (view: EditorView) => view.dispatch(view.state.tr.setMeta(assistKey, { find: { q: '', hits: [], at: -1 } }));

export function assistPlugin(plain: () => boolean) {
  return new Plugin<Assist>({
    key: assistKey,
    state: {
      init: () => ({ menu: null, hush: false, find: { q: '', hits: [], at: -1 } }),
      apply(tr, v, _old, state) {
        const m = tr.getMeta(assistKey);
        let { menu, hush, find } = v;
        const remote = !!tr.getMeta('y-sync$')?.isChangeOrigin;
        if (tr.docChanged) { menu = remote ? null : options(state); hush = false; if (find.q) { const hits = search(state, find.q); find = { ...find, hits, at: Math.min(find.at, hits.length - 1) }; } }
        else if (tr.selectionSet) { menu = null; hush = false; }
        return { menu, hush, find, ...m };
      },
    },
    props: {
      decorations(state) {
        const out: Decoration[] = [], c = current(state), a = assistKey.getState(state)!;
        const node = (attrs: Record<string, string>) => out.push(Decoration.node(c.pos, c.pos + c.node.nodeSize, attrs));
        if (state.selection.empty && c.blank) {
          const s = a.hush ? null : suggestion(state);
          node({ class: c.text ? 'ghost-after' : 'ghost', 'data-ghost': s ? `${s}   (press Tab)` : (plain() && PLAIN[c.el]) || GHOST[c.el] });
        } else if (state.doc.childCount === 1 && c.blank) node({ class: 'ghost', 'data-ghost': GHOST[c.el] });
        a.find.hits.forEach((h, i) => out.push(Decoration.inline(h.from, h.to, { class: i === a.find.at ? 'hit hit-now' : 'hit' })));
        return DecorationSet.create(state.doc, out);
      },
      handleKeyDown(view, e) {
        const a = assistKey.getState(view.state)!, m = a.menu;
        const set = (x: Partial<Assist>) => { view.dispatch(view.state.tr.setMeta(assistKey, x)); return true; };
        if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return false;
        if (m) {
          if (e.key === 'ArrowDown') return set({ menu: { ...m, index: (m.index + 1) % m.items.length } });
          if (e.key === 'ArrowUp' && m.index >= 0) return set({ menu: { ...m, index: m.index - 1 } });
          if (e.key === 'Escape') return set({ menu: null });
          if ((e.key === 'Tab' && !e.shiftKey) || (e.key === 'Enter' && m.index >= 0)) { acceptOption(view, m.items[Math.max(0, m.index)]); return true; }
        }
        if (!a.hush && suggestion(view.state)) {
          if (e.key === 'Tab' && !e.shiftKey) return acceptSuggestion(view.state, view.dispatch, view);
          if (e.key === 'Escape') return set({ hush: true });
        }
        return false;
      },
      handleDOMEvents: { blur(view) { if (assistKey.getState(view.state)!.menu) setTimeout(() => !view.isDestroyed && !view.hasFocus() && view.dispatch(view.state.tr.setMeta(assistKey, { menu: null })), 150); return false; } },
    },
    view(view) {
      const box = document.createElement('ul');
      box.className = 'suggest'; box.hidden = true; box.setAttribute('role', 'listbox');
      view.dom.parentElement!.append(box);
      const update = (v: EditorView) => {
        const m = assistKey.getState(v.state)!.menu;
        box.hidden = !m; if (!m) return;
        box.replaceChildren(...m.items.map((t, i) => {
          const li = document.createElement('li'); li.textContent = t; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', String(i === m.index));
          if (i === 0 && m.index < 0) { const k = document.createElement('kbd'); k.textContent = 'Tab'; li.append(k); }
          li.onmousedown = e => { e.preventDefault(); acceptOption(v, t); v.focus(); };
          return li;
        }));
        const c = v.coordsAtPos(current(v.state).pos + 1), on = box.offsetParent as HTMLElement, r = on.getBoundingClientRect(), z = scaleOf(on);
        box.style.left = `${(c.left - r.left) / z}px`; box.style.top = `${(c.bottom - r.top) / z + 4}px`;
      };
      return { update, destroy: () => box.remove() };
    },
  });
}
export const cueName = (t: string) => parseCue(t).name;
