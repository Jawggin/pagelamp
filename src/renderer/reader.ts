// Read aloud, using only the voices already on this computer.
import { Plugin, PluginKey } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import * as Y from 'yjs';
import { FRAGMENT } from '../shared/ydoc';
import { charactersIn } from '../shared/script';
import { NARRATOR, Voice, assignVoices, pieces, sayLine, speaker } from '../shared/speech';
import { current, lines, posOf } from './commands';
import { docBlocks } from './schema';
import { ask, btn, h, icon, toast } from './ui';

const key = new PluginKey<DecorationSet>('reading');
export const readingPlugin = () => new Plugin<DecorationSet>({ key, state: { init: () => DecorationSet.empty, apply: (tr, v) => tr.getMeta(key) ?? v.map(tr.mapping, tr.doc) }, props: { decorations: s => key.getState(s) } });
const NAMES = '#names';

export function reader(view: EditorView, doc: Y.Doc, scroller: HTMLElement, voices: Record<string, string>, save: (v: Record<string, string>) => void) {
  const synth = window.speechSynthesis, all = () => synth.getVoices(), root = () => doc.getXmlFragment(FRAGMENT).toArray();
  synth.addEventListener('voiceschanged', () => {}); all(); // asking once makes the list load
  let state: 'off' | 'on' | 'paused' = 'off', at: unknown = null, part = 0, turn = 0, rate = 1, held: SpeechSynthesisUtterance | null = null, cast = new Map<string, Voice>();
  const now = h('span', { class: 'now' }), pause = h('button', { type: 'button', onclick: () => (state === 'on' ? hold() : resume()) }, 'Pause');
  const speed = h('select', { 'aria-label': 'Speed', onchange: () => { rate = Number(speed.value); if (state === 'on') { quiet(); say(); } } }, [['0.8', 'Slower'], ['1', 'Normal speed'], ['1.25', 'Faster'], ['1.5', 'Fastest']].map(([v, l]) => h('option', { value: v, selected: v === '1' }, l)));
  const bar = h('div', { class: 'changes reading-bar', hidden: true, role: 'region', 'aria-label': 'Read aloud' }, now, pause, h('button', { type: 'button', onclick: () => stop() }, 'Stop'), speed, h('button', { type: 'button', class: 'quiet', onclick: () => choose() }, 'Voices…'));
  const button = btn(icon('sound'), 'Read aloud from this line', () => (state === 'off' ? start() : stop()), { class: 'quiet' });

  const people = () => charactersIn(lines(view.state.doc));
  const recast = () => { cast = assignVoices(people(), all(), navigator.language, voices); };
  function quiet() { clearTimeout(patience); turn++; held = null; synth.cancel(); }
  function mark(line: number) {
    const d = view.state.doc, p = line >= 0 ? posOf(d, line) : 0;
    view.dispatch(view.state.tr.setMeta(key, line < 0 ? DecorationSet.empty : DecorationSet.create(d, [Decoration.node(p, p + d.child(line).nodeSize, { class: 'reading' })])));
    if (line < 0) return;
    const r = (view.nodeDOM(p) as HTMLElement).getBoundingClientRect(), s = scroller.getBoundingClientRect();
    if (r.top < s.top + 40 || r.bottom > s.bottom - 80) scroller.scrollTop += r.top - s.top - s.height / 3;
  }
  let starting = false, patience = 0;
  async function start() {
    if (starting) return; starting = true;
    for (let i = 0; i < 40 && !all().length; i++) await new Promise(r => setTimeout(r, 75)); // the list can take a moment to load
    starting = false; if (view.isDestroyed || state !== 'off') return;
    recast();
    if (!cast.size) { toast('This computer has no voices installed. You can add some in its speech or accessibility settings.', true); return; }
    at = root()[current(view.state).index]; part = 0; state = 'on'; bar.hidden = false; pause.textContent = 'Pause'; button.classList.add('on'); say();
  }
  function stop() { if (state === 'off') return; state = 'off'; quiet(); bar.hidden = true; button.classList.remove('on'); if (!view.isDestroyed) { mark(-1); view.focus(); } }
  // Stopping and picking up the same sentence works on every system; the built-in pause does not.
  function hold() { state = 'paused'; quiet(); pause.textContent = 'Resume'; }
  function resume() { state = 'on'; pause.textContent = 'Pause'; say(); }
  /** Say the current piece, then move on. The line is found fresh each time, so edits and moves are fine. */
  function say() {
    if (state !== 'on') return;
    const kids = root(), blocks = docBlocks(view.state.doc); let i = kids.indexOf(at as Y.XmlElement);
    if (i < 0 || kids.length !== blocks.length) { stop(); return; }
    let what = sayLine(blocks, i, !!voices[NAMES]), bits = what ? pieces(what.text) : [];
    while (!what || part >= bits.length) { i++; part = 0; if (i >= blocks.length) { stop(); return; } what = sayLine(blocks, i, !!voices[NAMES]); bits = what ? pieces(what.text) : []; if (what && !bits.length) what = null; }
    at = kids[i]; if (!cast.has(what.who)) recast();
    const v = cast.get(what.who), voice = all().find(x => x.voiceURI === v?.uri), mine = ++turn, u = new SpeechSynthesisUtterance(bits[part]);
    if (voice) { u.voice = voice; u.lang = voice.lang; } u.pitch = v?.pitch ?? 1; u.rate = rate;
    // Far longer than the words could take: the computer's sound is not answering.
    clearTimeout(patience); patience = window.setTimeout(() => { if (mine !== turn) return; stop(); toast('The computer’s voice is not responding. Its sound may be busy in another app. Try again in a moment.', true); }, 8000 + bits[part].length * 200);
    u.onend = () => { if (mine === turn) { clearTimeout(patience); part++; say(); } };
    u.onerror = e => { if (mine !== turn) return; if (e.error === 'interrupted' || e.error === 'canceled') { hold(); return; } stop(); toast('The voice stopped working. Try another one under Voices.', true); };
    held = u; mark(i); now.textContent = `${speaker(what.who)}${voice ? ` · ${voice.name.replace(/\s*\(.*\)$/, '')}` : ''}`; synth.speak(u);
  }
  async function choose() {
    const was = state; if (state === 'on') hold(); recast();
    const local = all().filter(v => v.localService), near = navigator.language.slice(0, 2), order = [...local.filter(v => v.lang.startsWith(near)), ...local.filter(v => !v.lang.startsWith(near))];
    const rows = [NARRATOR, ...people()].map(w => {
      const s = h('select', { 'aria-label': `Voice for ${speaker(w)}` }, order.map(v => h('option', { value: v.voiceURI, selected: v.voiceURI === cast.get(w)?.uri }, `${v.name.replace(/\s*\(.*\)$/, '')} (${v.lang})`)));
      const play = h('button', { type: 'button', 'aria-label': `Hear the voice for ${speaker(w)}`, onclick: () => { quiet(); const u = new SpeechSynthesisUtterance(w ? `Hello. I'm ${speaker(w).toLowerCase()}.` : 'Interior. Kitchen. Night.'); u.voice = all().find(v => v.voiceURI === s.value) ?? null; u.pitch = s.value === cast.get(w)?.uri ? cast.get(w)!.pitch : 1; held = u; synth.speak(u); } }, 'Hear it');
      return { w, s, el: h('div', { class: 'row voice-row' }, h('span', { class: 'voice-who' }, speaker(w)), s, play) };
    });
    const names = h('input', { type: 'checkbox', checked: !!voices[NAMES] });
    if (await ask('Voices', [h('div', { class: 'voice-list' }, rows.map(r => r.el)), h('label', { class: 'check' }, names, 'Say each name before they speak')], 'Save')) {
      for (const r of rows) if (r.s.value !== cast.get(r.w)?.uri) voices[r.w] = r.s.value;
      if (names.checked) voices[NAMES] = '1'; else delete voices[NAMES];
      save({ ...voices });
    }
    quiet(); recast(); if (was === 'on') resume();
  }
  return { bar, button, stop, get busy() { return !!held; } };
}
