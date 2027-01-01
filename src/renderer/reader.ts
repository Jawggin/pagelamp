// Read aloud and table reads, with the better voices if they are here and this computer's own if not.
import { Plugin, PluginKey } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import type { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { lineFinder } from '../shared/board';
import { lineId } from '../shared/moves';
import { type Me, type Person } from '../shared/people';
import { FRAGMENT, readTitlePage } from '../shared/ydoc';
import { charactersIn } from '../shared/script';
import { NARRATOR, type Say, type Voice, type VoiceInfo, assignVoices, pieces, sayLine, speaker } from '../shared/speech';
import { ME, type Table, partsOf, readNext, readTable } from '../shared/table';
import { runningTime, sayTime } from '../shared/time';
import { isBetter } from '../shared/voices';
import { audioKind, makeAudio, sayings } from './audio';
import { betterBox, betterList, betterReady, clip, play, size } from './bettervoices';
import { current, lines, posOf } from './commands';
import { docBlocks } from './schema';
import { api, ask, attempt, btn, h, icon, toast } from './ui';

const key = new PluginKey<DecorationSet>('reading');
export const readingPlugin = () => new Plugin<DecorationSet>({ key, state: { init: () => DecorationSet.empty, apply: (tr, v) => tr.getMeta(key) ?? v.map(tr.mapping, tr.doc) }, props: { decorations: s => key.getState(s) } });
const NAMES = '#names', AHEAD = 3, label = (v: VoiceInfo) => (v.better ? `${v.name}, ${v.about}` : `${v.name.replace(/\s*\(.*\)$/, '')} (${v.lang})`);

export function reader(view: EditorView, doc: Y.Doc, scroller: HTMLElement, voices: Record<string, string>, save: (v: Record<string, string>) => void, awareness: Awareness, me: () => Me) {
  const synth = window.speechSynthesis, all = (): VoiceInfo[] => [...betterList(), ...synth.getVoices()], root = () => doc.getXmlFragment(FRAGMENT).toArray();
  synth.addEventListener('voiceschanged', () => {}); synth.getVoices(); betterReady(); // asking once makes the list load
  let state: 'off' | 'on' | 'paused' | 'waiting' = 'off', at: unknown = null, part = 0, turn = 0, rate = 1, held: SpeechSynthesisUtterance | null = null, hush = () => {}, cast = new Map<string, Voice>(), table: Table | null = null, leading = false, muted = false;
  const now = h('span', { class: 'now', role: 'status' }), pause = h('button', { type: 'button', onclick: () => (state === 'on' || state === 'waiting' ? hold() : resume()) }, 'Pause'), next = h('button', { type: 'button', class: 'primary', hidden: true, onclick: () => pass() }, 'Next');
  const speed = h('select', { 'aria-label': 'Speed', onchange: () => { rate = Number(speed.value); if (state === 'on') { quiet(); say(); } } }, [['0.8', 'Slower'], ['1', 'Normal speed'], ['1.25', 'Faster'], ['1.5', 'Fastest']].map(([v, l]) => h('option', { value: v, selected: v === '1' }, l)));
  const soundHere = h('button', { type: 'button', class: 'quiet', hidden: true, onclick: () => { muted = !muted; soundHere.textContent = muted ? 'Turn sound on' : 'Turn sound off'; if (muted) { clearTimeout(patience); held = null; synth.cancel(); hush(); } } }, 'Turn sound off'), voicesB = h('button', { type: 'button', class: 'quiet', onclick: () => choose() }, 'Voices…');
  const bar = h('div', { class: 'changes reading-bar', hidden: true, role: 'region', 'aria-label': 'Read aloud' }, now, next, pause, h('button', { type: 'button', onclick: () => stop() }, 'Stop'), speed, soundHere, voicesB);
  const button = btn(icon('sound'), 'Read aloud from this line', () => (state === 'off' ? start() : stop()), { class: 'quiet' });

  const people = () => charactersIn(lines(view.state.doc)), following = () => !!table && !leading;
  const recast = () => { cast = assignVoices(people(), all(), navigator.language, voices); };
  function quiet() { clearTimeout(patience); turn++; held = null; synth.cancel(); hush(); hush = () => {}; }
  function mark(line: number, mine = false) {
    const d = view.state.doc, p = line >= 0 ? posOf(d, line) : 0;
    view.dispatch(view.state.tr.setMeta(key, line < 0 ? DecorationSet.empty : DecorationSet.create(d, [Decoration.node(p, p + d.child(line).nodeSize, { class: mine ? 'reading mine' : 'reading' })])));
    if (line < 0) return;
    const r = (view.nodeDOM(p) as HTMLElement).getBoundingClientRect(), s = scroller.getBoundingClientRect();
    if (r.top < s.top + 40 || r.bottom > s.bottom - 80) scroller.scrollTop += r.top - s.top - s.height / 3;
  }
  let starting = false, patience = 0;
  async function start(parts?: Record<string, string>) {
    if (starting) return; starting = true; await betterReady();
    for (let i = 0; i < 40 && !all().length; i++) await new Promise(r => setTimeout(r, 75)); // the list can take a moment to load
    starting = false; if (view.isDestroyed || state !== 'off') return;
    recast();
    if (!cast.size) { toast('This computer has no voices installed. You can add some in its speech or accessibility settings.', true); return; }
    const line = root()[current(view.state).index] as Y.XmlElement; if (parts) { table = { id: crypto.randomUUID(), by: me().id, cast: parts, line: lineId(line), n: 0 }; leading = true; }
    at = line; part = 0; begin(); say();
  }
  function begin() { state = 'on'; bar.hidden = false; pause.textContent = 'Pause'; button.classList.add('on'); const f = following(); pause.hidden = speed.hidden = voicesB.hidden = f; soundHere.hidden = !f; next.hidden = true; }
  function stop() {
    if (state === 'off') return; state = 'off'; quiet(); bar.hidden = true; button.classList.remove('on'); if (table) { left = table.id; if (leading) awareness.setLocalStateField('table', null); else awareness.setLocalStateField('next', null); table = null; leading = false; muted = false; soundHere.textContent = 'Turn sound off'; }
    if (!view.isDestroyed) { mark(-1); view.focus(); }
  }
  // Stopping and picking up the same sentence works on every system; the built-in pause does not.
  function hold() { state = 'paused'; quiet(); next.hidden = true; pause.textContent = 'Resume'; }
  function resume() { state = 'on'; pause.textContent = 'Pause'; say(); }
  const broke = (e: unknown) => { stop(); toast(e instanceof Error ? e.message.replace(/^Error invoking remote method '\w+': (?:Error: )?/, '') : 'The voice stopped working. Try another one under Voices.', true); };
  /** What comes at or after a place in the script. */
  function from(blocks: ReturnType<typeof docBlocks>, i: number, p: number): { i: number; part: number; what: Say; bits: string[] } | null {
    for (; i < blocks.length; i++, p = 0) { const what = sayLine(blocks, i, !!voices[NAMES]), bits = what ? pieces(what.text) : []; if (what && p < bits.length) return { i, part: p, what, bits }; } return null;
  }
  const player = (who: string) => (table && who ? table.cast[who] : undefined);
  const nameOf = (p: string) => { let n = ''; awareness.getStates().forEach(s => { if (s.user?.id === p) n = String(s.user.name || '').slice(0, 40); }); return n || 'Your co-writer'; };
  /** Say the current piece, then move on. The line is found fresh each time, so edits and moves are fine. */
  function say() {
    if (state !== 'on') return;
    const kids = root(), blocks = docBlocks(view.state.doc), i = kids.indexOf(at as Y.XmlElement);
    if (i < 0 || kids.length !== blocks.length) { stop(); return; }
    const spot = from(blocks, i, part); if (!spot) { stop(); return; } const { what, bits } = spot, fresh = at !== kids[spot.i] || part === 0; at = kids[spot.i]; part = spot.part; if (!cast.has(what.who)) recast();
    if (table && leading && fresh) { table = { ...table, line: lineId(at as Y.XmlElement), n: table.n + 1 }; awareness.setLocalStateField('table', table); }
    const who = player(what.who); if (who) { yours(spot.i, what.who, who); return; }
    mark(spot.i); next.hidden = true; speak(bits[part], what.who, () => { part++; say(); });
    for (let n = 0, s: typeof spot | null = spot; n < AHEAD && s; n++) { s = from(blocks, s.i, s.part + 1); if (!s) break; const v = cast.get(s.what.who); if (v && isBetter(v.uri) && !player(s.what.who)) clip(s.bits[s.part], v.uri, rate).catch(() => {}); } // the next few get made meanwhile
  }
  function speak(text: string, who: string, then: () => void) {
    const v = cast.get(who), voice = all().find(x => x.voiceURI === v?.uri), mine = ++turn, title = `${speaker(who)}${voice ? ` · ${voice.name.replace(/\s*\(.*\)$/, '')}` : ''}`;
    if (voice && isBetter(voice.voiceURI)) { const wait = setTimeout(() => { if (mine === turn) now.textContent = 'Getting the voice ready…'; }, 350); clip(text, voice.voiceURI, rate).finally(() => clearTimeout(wait)).then(pcm => { if (mine !== turn) return; now.textContent = title; hush = play(pcm, () => { if (mine === turn) then(); }); }, e => { if (mine === turn) broke(e); }); return; }
    now.textContent = title; const u = new SpeechSynthesisUtterance(text), own = synth.getVoices().find(x => x.voiceURI === voice?.voiceURI); if (own) { u.voice = own; u.lang = own.lang; } u.pitch = v?.pitch ?? 1; u.rate = rate;
    // Far longer than the words could take: the computer's sound is not answering.
    clearTimeout(patience); patience = window.setTimeout(() => { if (mine !== turn) return; stop(); toast('The computer’s voice is not responding. Its sound may be busy in another app. Try again in a moment.', true); }, 8000 + text.length * 200);
    u.onend = () => { if (mine === turn) { clearTimeout(patience); then(); } };
    u.onerror = e => { if (mine !== turn) return; if (e.error === 'interrupted' || e.error === 'canceled') { if (!following()) hold(); return; } broke(null); };
    held = u; synth.speak(u);
  }

  // ---------- table reads ----------
  /** A person reads this line. Everyone waits for them. */
  function yours(line: number, who: string, person: string) {
    quiet(); state = 'waiting'; const mine = person === ME || person === me().id; mark(line, mine); now.textContent = mine ? `Your line, as ${speaker(who)}` : `${nameOf(person)} reads ${speaker(who)}`; next.hidden = !mine && !leading; next.textContent = mine ? 'Next' : 'Skip'; if (mine && !document.querySelector('dialog[open]')) next.focus({ preventScroll: true }); // so Space or Enter moves on
  }
  function pass() {
    if (state !== 'waiting' || !table) return; next.hidden = true; if (!leading) { awareness.setLocalStateField('next', { id: table.id, n: table.n }); state = 'on'; now.textContent = 'Next line…'; return; }
    const kids = root(), i = kids.indexOf(at as Y.XmlElement); if (i < 0 || i + 1 >= kids.length) { stop(); return; } at = kids[i + 1]; part = 0; state = 'on'; say();
  }
  let left = '', asked = '';
  const invite = h('div', { class: 'changes table-invite', hidden: true, role: 'region', 'aria-label': 'Table read' });
  function onPresence() {
    if (view.isDestroyed) return; let theirs: Table | null = null, by = ''; awareness.getStates().forEach((s, id) => { if (id === doc.clientID) return; const t = readTable(s.table); if (t && (!theirs || t.id === table?.id)) { theirs = t; by = String(s.user?.name || 'Your co-writer').slice(0, 40); } const n = readNext(s.next); if (leading && table && n && n.id === table.id && n.n === table.n && state === 'waiting' && s.user?.id === playing()) pass(); });
    if (following() && (theirs as Table | null)?.id !== table!.id) { stop(); toast('The table read has ended.'); } const t = theirs as Table | null;
    if (!t) { invite.hidden = true; asked = ''; return; } if (following()) { if (t.n !== table!.n) { table = t; follow(); } return; }
    if (state !== 'off' || t.id === left) { invite.hidden = true; return; } if (asked === t.id && !invite.hidden) return; asked = t.id; const parts = partsOf(t, me().id).map(speaker);
    invite.replaceChildren(h('span', {}, `${by} started a table read${parts.length ? `. You read ${parts.join(', ')}` : ''}`), h('button', { type: 'button', class: 'primary', onclick: () => join() }, 'Join'), h('button', { type: 'button', class: 'quiet', onclick: () => { left = t.id; invite.hidden = true; } }, 'Not now')); invite.hidden = false;
  }
  const playing = () => { const i = root().indexOf(at as Y.XmlElement), s = i >= 0 ? sayLine(docBlocks(view.state.doc), i, !!voices[NAMES]) : null; return s ? player(s.who) : undefined; };
  async function join() { await betterReady(); recast(); awareness.getStates().forEach((s, id) => { const t = id !== doc.clientID && readTable(s.table); if (t && t.id === asked) table = t; }); invite.hidden = true; if (!table || state !== 'off') return; leading = false; begin(); follow(); }
  function follow() {
    quiet(); state = 'on'; next.hidden = true; const i = lineFinder(doc)([table!.line]), blocks = docBlocks(view.state.doc), what = i >= 0 && i < blocks.length ? sayLine(blocks, i, !!voices[NAMES]) : null; if (!what) return; at = root()[i]; if (!cast.has(what.who)) recast();
    const who = player(what.who); if (who) { yours(i, what.who, who); return; } mark(i); now.textContent = speaker(what.who); const bits = pieces(what.text); let k = 0; const go = () => { if (muted || k >= bits.length) return; speak(bits[k++], what.who, go); }; go();
  }
  async function tableRead() {
    if (state !== 'off') stop(); const names = people(); if (!names.length) { toast('Nobody speaks in this script yet.'); return; } const here: Person[] = []; awareness.getStates().forEach((s, id) => { if (id !== doc.clientID && s.user?.id && s.user.id !== me().id && !here.some(p => p.id === s.user.id)) here.push({ id: String(s.user.id), name: String(s.user.name || 'Your co-writer').slice(0, 40), color: '' }); });
    const rows = names.map(n => ({ n, s: h('select', { 'aria-label': `Who reads ${speaker(n)}?` }, h('option', { value: '' }, 'A computer voice'), h('option', { value: me().id }, 'Me'), here.map(p => h('option', { value: p.id }, p.name))) })); if (rows.length) rows[0].s.value = me().id; if (here.length && rows[1]) rows[1].s.value = here[0].id;
    if (!(await ask('Table read', [h('p', {}, here.length ? 'Choose who plays whom. Voices read the rest, and everyone waits when it is somebody’s line.' : 'Play some of the characters yourself. Voices read the rest, and wait for you at your lines. Share the script and a friend can join in.'), h('div', { class: 'voice-list' }, rows.map(r => h('div', { class: 'row voice-row' }, h('span', { class: 'voice-who' }, speaker(r.n)), r.s))), h('p', { class: 'soft' }, 'It starts from the line you are on. Press Space when you have finished yours.')], 'Start'))) return;
    await start(Object.fromEntries(rows.filter(r => r.s.value).map(r => [r.n, r.s.value])));
  }
  awareness.on('change', onPresence);

  // ---------- choosing voices ----------
  async function choose() {
    const was = state; if (state === 'on' || state === 'waiting') hold(); await betterReady(); recast(); let again = false;
    const local = all().filter(v => v.localService), near = navigator.language.slice(0, 2), order = [...local.filter(v => v.better), ...local.filter(v => !v.better && v.lang.startsWith(near)), ...local.filter(v => !v.better && !v.lang.startsWith(near))];
    const rows = [NARRATOR, ...people()].map(w => {
      const option = (v: VoiceInfo) => h('option', { value: v.voiceURI, selected: v.voiceURI === cast.get(w)?.uri }, label(v)), better = order.filter(v => v.better), plain = order.filter(v => !v.better);
      const s = h('select', { 'aria-label': `Voice for ${speaker(w)}` }, better.length ? [h('optgroup', { label: 'Better voices' }, better.map(option)), h('optgroup', { label: 'This computer’s voices' }, plain.map(option))] : plain.map(option));
      const line = w ? `Hello. I'm ${speaker(w).toLowerCase()}.` : 'Interior. Kitchen. Night.', hear = h('button', { type: 'button', 'aria-label': `Hear the voice for ${speaker(w)}`, onclick: () => { quiet(); const mine = turn; if (isBetter(s.value)) { clip(line, s.value, rate).then(p => { if (mine === turn) hush = play(p, () => {}); }, e => toast(String(e?.message ?? e).replace(/^.*Error: /, ''), true)); return; } const u = new SpeechSynthesisUtterance(line); u.voice = synth.getVoices().find(v => v.voiceURI === s.value) ?? null; u.pitch = s.value === cast.get(w)?.uri ? cast.get(w)!.pitch : 1; held = u; synth.speak(u); } }, 'Hear it');
      return { w, s, el: h('div', { class: 'row voice-row' }, h('span', { class: 'voice-who' }, speaker(w)), s, hear) };
    });
    const names = h('input', { type: 'checkbox', checked: !!voices[NAMES] }), box = betterBox(() => { again = true; (box.closest('dialog') as HTMLDialogElement | null)?.close(''); });
    if (await ask('Voices', [box, h('div', { class: 'voice-list' }, rows.map(r => r.el)), h('label', { class: 'check' }, names, 'Say each name before they speak')], 'Save')) {
      for (const r of rows) if (r.s.value !== cast.get(r.w)?.uri) voices[r.w] = r.s.value;
      if (names.checked) voices[NAMES] = '1'; else delete voices[NAMES];
      save({ ...voices });
    }
    quiet(); recast(); if (again) { await choose(); } if (was === 'on' || was === 'waiting') resume();
  }

  // ---------- save as audio ----------
  let saving = false, halt = false;
  const savingText = h('span', { role: 'status' }), savingBar = h('div', { class: 'changes audio-bar', hidden: true, role: 'region', 'aria-label': 'Saving audio' }, savingText, h('button', { type: 'button', onclick: () => { halt = true; } }, 'Stop'));
  async function saveAudio() {
    if (saving) { toast('The audio is still being made.'); return; } if (!(await betterReady())) { const box = betterBox(() => (box.closest('dialog') as HTMLDialogElement | null)?.close('ok')); if (!(await ask('Save as audio', [h('p', {}, `This needs the better voices, a one-time ${size} download.`), box], 'Carry on')) || !(await betterReady())) return; }
    const everything = docBlocks(view.state.doc), here = current(view.state).index; let a = here; while (a > 0 && everything[a].el !== 'scene') a--; let b = here + 1; while (b < everything.length && everything[b].el !== 'scene') b++; const scene = everything.slice(a, b), which = h('select', { 'aria-label': 'How much' }, h('option', { value: 'all' }, 'The whole script'), h('option', { value: 'scene' }, 'Only this scene'));
    const est = h('p', { class: 'soft' }), count = () => { est.textContent = `The recording will be ${sayTime(runningTime((which.value === 'all' ? everything : scene).map(x => ({ el: x.el, text: x.runs.map(r => r.t).join(''), dual: false })))) || 'empty'}. You can keep writing while it is made.`; }; which.onchange = count; count();
    if (!(await ask('Save as audio', [h('p', {}, 'Everyone keeps the voice they have under Voices.'), which, est], 'Save'))) return; const blocks = which.value === 'all' ? everything : scene, plain = assignVoices(charactersIn(blocks.map(x => ({ el: x.el, text: x.runs.map(r => r.t).join('') }))), betterList(), 'en', voices), todo = sayings(blocks, plain, !!voices[NAMES]); if (!todo.length) { toast('There is nothing to read yet.'); return; }
    const kind = await audioKind(), to = await attempt(() => api.chooseAudio(readTitlePage(doc).title, kind)); if (!to) return; saving = true; halt = false; savingText.textContent = 'Making the audio…'; savingBar.hidden = false; const t0 = Date.now();
    try { const bytes = await makeAudio(todo, kind, d => { const left = (Date.now() - t0) / d * (1 - d) / 1000; savingText.textContent = `Making the audio: ${Math.floor(d * 100)}%${d > .03 && left > 20 ? `, ${sayTime(left)} left` : ''}`; }, () => halt || view.isDestroyed); if (bytes) { await api.writeAudio(to, bytes); toast(`Saved ${to.split(/[\\/]/).pop()}`); } else if (!view.isDestroyed) toast('Stopped. Nothing was saved.'); }
    catch (e) { toast(String((e as Error)?.message ?? e).replace(/^.*Error: /, ''), true); } finally { saving = false; savingBar.hidden = true; }
  }
  return { bar, invite, savingBar, button, stop, tableRead, saveAudio, choose, close() { stop(); halt = true; awareness.off('change', onPresence); }, get busy() { return !!held; } };
}
