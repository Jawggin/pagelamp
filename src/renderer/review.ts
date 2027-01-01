// One list of things worth a second look, beside the page. Nothing changes unless you say so.
import type { EditorView } from 'prosemirror-view';
import type * as Y from 'yjs';
import { planned, renameCast } from '../shared/cast';
import { type Finding, type Fix, type Group, consistency, format } from '../shared/review';
import { type Block, formatHeading, parseHeading, textOf, upper } from '../shared/script';
import { type Hit, toCheck, wordFindings } from '../shared/slips';
import * as cmd from './commands';
import { glide } from './motion';
import { docBlocks } from './schema';
import { api, attempt, btn, h, icon, key, menu, nav, plural, toast } from './ui';

const answers = new Map<string, Hit[]>(); // what the checker said about each line of text, for as long as the app is open
const GROUPS: [Group, string, string][] = [['consistency', 'Story', 'Names, places, times and loose ends'], ['words', 'Words', 'Spelling and grammar'], ['format', 'Format', 'The same hints as in the margin']], MANY = 40;
export function reviewPanel(view: EditorView, doc: Y.Doc, id: string, ignoredAtStart: string[], o: { paper: () => HTMLElement | null; opened: () => void; go: (line: number, from?: number, to?: number) => void }) {
  const ignored = new Set(ignoredAtStart), list = h('div', { class: 'review-list' }), status = h('p', { class: 'soft review-status', role: 'status' }), again = h('button', { type: 'button', class: 'quiet soft', hidden: true, onclick: () => { ignored.clear(); keep(); drawn = ''; draw(); } });
  const panel = h('aside', { class: 'notes review', hidden: true, 'aria-label': 'Review' }, h('div', { class: 'refs-top' }, h('h2', {}, 'Review'), btn(icon('close'), 'Close', () => { close(); view.focus(); }, { class: 'quiet tip-left' })), status, list, again);
  const button = btn(icon('check'), `Review  ${key('Mod+Shift+G')}`, () => toggle(), { class: 'quiet review-toggle', 'aria-pressed': 'false' }), more = new Set<Group>();
  let timer = 0, gone = false, drawn = '', asking = 0, trouble = false;
  const keep = () => attempt(() => api.setIgnored(id, [...ignored])), skip = (k: string) => { ignored.add(k); keep(); drawn = ''; draw(); };

  /** Ask the checker about lines it has not seen, a few at a time, so the list fills in while you read. */
  async function ask(blocks: Block[]) {
    const mine = ++asking, left = toCheck(blocks).filter(t => !answers.has(t)); trouble = false; draw(left.length);
    for (let i = 0; i < left.length && mine === asking && !gone && !panel.hidden; i += 40) { const part = left.slice(i, i + 40), got = await api.checkWords(part).catch(() => null); if (!got) { trouble = true; break; } part.forEach((t, n) => answers.set(t, got[n] ?? [])); draw(left.length - i - part.length); }
    if (mine === asking) draw(0);
  }
  function all(): Finding[] { const b = docBlocks(view.state.doc); return [...consistency(b), ...wordFindings(b, answers, planned(doc)), ...format(b)].filter(f => !ignored.has(f.key) && !ignored.has(f.like)); }
  function fix(f: Finding, x: Fix) {
    const node = view.state.doc.childCount > f.line ? view.state.doc.child(f.line) : null; if (!node) return; cmd.step(view.state);
    if (x.kind === 'text') { const at = cmd.posOf(view.state.doc, f.line) + 1; if (node.textContent.slice(x.from, x.to) !== f.key.split(':')[1] && node.textContent.slice(x.from, x.to).toLowerCase() !== f.key.split(':')[1]) { run(); return; } view.dispatch(x.text ? view.state.tr.insertText(x.text, at + x.from, at + x.to) : view.state.tr.delete(at + x.from, at + x.to)); }
    else if (x.kind === 'name') { const n = cmd.renameCharacter(view, x.from, x.to, true, () => renameCast(doc, x.from, x.to)); toast(`Changed in ${plural(n, 'place')}. ${key('Mod+Z')} undoes it.`); }
    else { let n = 0; cmd.lines(view.state.doc).forEach((l, i) => { if (l.el !== 'scene') return; const hd = parseHeading(l.text); if (upper(hd.location) === x.from) { cmd.setLineText(view, i, formatHeading({ ...hd, location: x.to })); n++; } }); toast(`Changed in ${plural(n, 'heading')}. ${key('Mod+Z')} undoes it.`); }
    cmd.step(view.state); run();
  }
  function card(f: Finding, text: string) {
    const quote = f.from !== undefined ? [text.slice(Math.max(0, f.from - 24), f.from).replace(/^\S*\s/, f.from > 24 ? '…' : '$&'), h('mark', {}, text.slice(f.from, f.to)), text.slice(f.to, f.to! + 24)] : [text.slice(0, 60) || 'Empty line'];
    return h('div', { class: 'note-card finding', 'data-key': f.key }, h('button', { type: 'button', class: 'quote', onclick: () => o.go(f.line, f.from, f.to) }, quote), h('p', {}, f.text),
      h('div', { class: 'note-foot finding-foot' }, f.fixes.map(x => h('button', { type: 'button', class: 'fix', onclick: () => fix(f, x) }, x.label)), h('span', { class: 'fill' }), h('button', { type: 'button', class: 'quiet', onclick: () => skip(f.key) }, 'Ignore'), btn(icon('more'), 'More', e => menu(e.currentTarget as HTMLElement, [{ label: f.like.startsWith('SpellCheck:') ? 'Ignore this word everywhere' : 'Ignore all like this', do: () => skip(f.like) }, ...(f.lesson ? [{ label: 'See the lesson', do: () => nav.lesson(f.lesson!) }] : [])]), { class: 'quiet' })));
  }
  function draw(left = 0) {
    if (gone || view.isDestroyed || panel.hidden) return; const found = all(), b = docBlocks(view.state.doc); status.textContent = left ? `Reading… ${plural(left, 'line')} to go.` : trouble ? 'The spelling and grammar check could not start. The rest is here.' : found.length ? `${plural(found.length, 'thing')} to look at. They are only suggestions.` : 'Nothing to look at. Nice work.';
    again.hidden = !ignored.size; again.textContent = `Show what I ignored (${ignored.size})`; const look = JSON.stringify([found.map(f => [f.key, f.line, f.from]), [...more], ignored.size]); if (look === drawn) return; drawn = look; const at = panel.scrollTop;
    list.replaceChildren(...GROUPS.flatMap(([g, name, about]) => { const mine = found.filter(f => f.group === g); if (!mine.length) return []; const shown = more.has(g) ? mine : mine.slice(0, MANY); return [h('section', { 'data-group': g }, h('h3', { title: about }, `${name} (${mine.length})`), shown.map(f => card(f, textOf(b[f.line]))), mine.length > shown.length && h('button', { type: 'button', class: 'quiet soft', onclick: () => { more.add(g); drawn = ''; draw(); } }, `Show ${mine.length - shown.length} more`))]; })); panel.scrollTop = at;
  }
  function run() { clearTimeout(timer); if (panel.hidden || gone) return; ask(docBlocks(view.state.doc)); }
  function close() { if (panel.hidden) return; asking++; glide(o.paper(), () => { panel.hidden = true; }); button.classList.remove('on'); button.setAttribute('aria-pressed', 'false'); }
  function toggle(on = panel.hidden) { if (!on) { close(); view.focus(); return; } o.opened(); if (panel.hidden) glide(o.paper(), () => { panel.hidden = false; }); button.classList.add('on'); button.setAttribute('aria-pressed', 'true'); drawn = ''; run(); }
  return { panel, button, toggle, close, refresh: () => { if (panel.hidden) return; clearTimeout(timer); timer = window.setTimeout(run, 700); }, stop() { gone = true; asking++; clearTimeout(timer); } };
}
