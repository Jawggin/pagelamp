import { EditorState } from 'prosemirror-state';
import { TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { keymap } from 'prosemirror-keymap';
import { baseKeymap, toggleMark } from 'prosemirror-commands';
import * as Y from 'yjs';
import { initProseMirrorDoc, yCursorPlugin, ySyncPlugin, ySyncPluginKey, yUndoPlugin, yUndoPluginKey } from 'y-prosemirror';
import { Awareness } from 'y-protocols/awareness';
import type { Format, Opened, Settings } from '../shared/api';
import { hintDots } from './hintdots';
import { SCENE_COLORS } from '../shared/scenecolors';
import { reader, readingPlugin } from './reader';
import { MOVE, followMoves, lineId, moveLines, movedTo, scenes } from '../shared/moves';
import { listNotes, listPeople } from '../shared/people';
import type { PdfExtras } from '../shared/pdf';
import { Block, CUES, El, ELEMENTS, TIMES, TRANSITIONS, TitlePage, charactersIn, formatHeading, isBlank, locationsIn, parseCue, parseHeading, upper, Place } from '../shared/script';
import { blocksToFountain, parsePasted } from '../shared/fountain';
import { MERGED } from '../shared/sync';
import { Changes, introduce, person, signEdits } from '../shared/people';
import { Link } from './link';
import { BOARD, keepTags, lineFinder, lineName, picturesByLine, picturesIn } from '../shared/board';
import { pictureMark, scenePics } from './scenepics';
import { sceneRefs } from './refs';
import { CARDS, CARD_EDIT, keepCards, promptsFor } from '../shared/cards';
import { wall } from './wall';
import { CAST, CAST_EDIT, planned, renameCast } from '../shared/cast';
import { castPages } from './cast';
import { drawer } from './drawer';
import { reviewPanel } from './review';
import { RESTORE } from '../shared/versions';
import { ACCEPT } from '../shared/suggest';
import { type VersionTools, saveVersion, versionsDialog } from './versions';
import { type Board, board, saveBoard } from './board';
import { copyNames } from '../shared/copies';
import { newCode } from '../shared/code';
import { shareDialog, status as linkStatus } from './share';
import { together, togetherPlugin } from './together';
import type { Session } from './join';
import { FRAGMENT, docId, keepTidy, load, readTitlePage, save as encode, tidyScript, writeTitlePage } from '../shared/ydoc';
import { docBlocks, fromBlock, schema, toBlock } from './schema';
import * as cmd from './commands';
import { pagesKey, pagesPlugin } from './pages';
import { assistKey, assistPlugin, clearFind, find, replaceAll, replaceOne } from './assist';
import { colorsDialog } from './colors';
import { glide, scrollGently, slideFrom } from './motion';
import { runningTime, sayTime } from '../shared/time';
import { pagesToday, sayPages, wrote } from '../shared/goal';
import { goalDialog } from './goal';
import { shortcutsDialog } from './shortcuts';
import { pageZoom } from './zoom';
import { api, ask, askText, attempt, btn, h, icon, key, mac, menu, nav, plural, toast, toggleHidden } from './ui';

const NAMES: Record<El, [string, string]> = {
  scene: ['Scene', 'Use it when the place or the time changes.'],
  action: ['Action', 'Use it for anything we see or hear, in the present tense.'],
  character: ['Character', 'Use it when someone is about to speak. This is their name.'],
  dialogue: ['Dialogue', 'Use it for the words they say out loud.'],
  paren: ['Parenthetical', 'Use it when a line could be taken the wrong way, like (joking).'],
  transition: ['Transition', 'Use it when the jump to the next scene matters. Most scenes need none.'],
};
const LESSON: Record<El, string> = { scene: 'new-scene', action: 'action-lines', character: 'names-and-dialogue', dialogue: 'names-and-dialogue', paren: 'parentheticals', transition: 'transitions' };
let reached = ''; // the day the goal was met, so it is said once
export interface Writer { id: string; goal?: (s: Settings) => void; /** Opens on the cards, for a script made from a story shape. */ plan?: () => void; board?: Board; offer?: () => Promise<{ code: string; title: string } | null>; focus(): void; quiet(): void; merge(state: Uint8Array): void; menu(c: string): boolean; flush(): Promise<void>; close(): Promise<void> }

export function write(root: HTMLElement, opened: Opened, settings: Settings, goHome: () => void, session?: Session, practice?: (b: Block[]) => void): Writer {
  const { id } = opened.info, doc = session?.doc ?? new Y.Doc(), awareness = session?.awareness ?? new Awareness(doc);
  if (!session) Y.applyUpdate(doc, opened.state);
  let code = opened.info.code, link: Link | null = session?.link ?? null;
  const me = () => settings.me, changes = new Changes(doc, me().id, opened.seen);
  tidyScript(doc); const untidy = keepTidy(doc), unfollow = followMoves(doc);
  const fragment = doc.getXmlFragment(FRAGMENT), plain = () => settings.plainMode;

  // ---------- saving ----------
  const status = h('span', { class: 'status', role: 'status' }, 'Saved');
  let dirty = false, timer = 0, since = 0, busy: Promise<void> | null = null;
  const saveNow = async (): Promise<void> => {
    if (practice) { dirty = false; return; } // a practice page has nowhere to save to
    clearTimeout(timer);
    if (busy) { await busy.catch(() => {}); if (!dirty) return; return saveNow(); }
    if (!dirty) return;
    dirty = false; since = 0;
    busy = api.save(id, encode(doc), { title: readTitlePage(doc).title, pages: pagesKey.getState(view.state)!.layout.count });
    try { await busy; if (!dirty) { status.textContent = 'Saved'; status.classList.remove('bad'); } }
    catch (e) { dirty = true; status.textContent = "Couldn't save. Trying again…"; status.classList.add('bad'); timer = window.setTimeout(() => saveNow().catch(() => {}), 4000); throw e; }
    finally { busy = null; }
  };
  doc.on('update', () => {
    dirty = true; since ||= Date.now();
    if (!status.classList.contains('bad')) status.textContent = 'Saving…';
    clearTimeout(timer); timer = window.setTimeout(() => saveNow().catch(() => {}), Math.max(0, Math.min(500, since + 2500 - Date.now())));
  });

  // ---------- the page ----------
  const hex = (c: unknown) => (/^#[0-9a-f]{6}$/i.test(String(c)) ? String(c) : '#0f766e');
  const cursor = (u: any) => h('span', { class: 'cursor', style: `--who:${hex(u.color)}`, contenteditable: 'false' }, h('span', {}, String(u.name || 'Co-writer').slice(0, 40)));
  const mount = h('div', { class: 'sheet' }), scroller = h('div', { class: 'scroller' }, mount);
  let pasted = false;
  const marks = { b: toggleMark(schema.marks.strong), i: toggleMark(schema.marks.em), u: toggleMark(schema.marks.underline) };
  const start = initProseMirrorDoc(fragment, schema);
  let extras: ReturnType<typeof together> | undefined, hints: ReturnType<typeof hintDots> | undefined, pics: ReturnType<typeof scenePics> | undefined, refs: ReturnType<typeof sceneRefs> | undefined, cards: ReturnType<typeof wall> | undefined, cast: ReturnType<typeof castPages> | undefined, side2: ReturnType<typeof drawer> | undefined, review: ReturnType<typeof reviewPanel> | undefined;
  const view: EditorView = new EditorView(mount, {
    state: EditorState.create({
      doc: start.doc,
      plugins: [
        ySyncPlugin(fragment, { mapping: start.mapping }), yUndoPlugin({ protectedNodes: new Set(['line']), trackedOrigins: [MOVE] }), // undoing my line never takes a partner's words with it
        assistPlugin(plain), togetherPlugin(), readingPlugin(), yCursorPlugin(awareness, { cursorBuilder: cursor, selectionBuilder: (u: any) => ({ style: `background-color:${hex(u.color)}38` }) }),
        keymap({
          'Enter': cmd.enter(plain), 'Shift-Enter': cmd.softBreak, 'Tab': cmd.cycleElement(1), 'Shift-Tab': cmd.cycleElement(-1),
          'Backspace': cmd.backspace, 'Mod-Backspace': cmd.backspace, 'Delete': cmd.deleteForward, 'Mod-z': cmd.undo, 'Mod-Shift-z': cmd.redo, 'Mod-y': cmd.redo, 'Mod-b': marks.b, 'Mod-i': marks.i, 'Mod-u': marks.u,
          ...Object.fromEntries(ELEMENTS.map((e, i) => [`Mod-${i + 1}`, cmd.setElement(e)])),
        }),
        keymap({ Escape: () => { if (!focusing()) return false; focusMode(); return true; } }), keymap(baseKeymap), pagesPlugin(),
      ],
    }),
    scrollThreshold: { top: 60, bottom: 90, left: 0, right: 0 }, scrollMargin: { top: 80, bottom: 140, left: 0, right: 0 },
    attributes: { class: 'script', spellcheck: 'true', 'aria-label': 'Script', role: 'textbox', 'aria-multiline': 'true', tabindex: '0' },
    handleTextInput: cmd.typed, handleDrop: (_v, e) => !!side2?.drop(e as DragEvent),
    clipboardTextSerializer: s => (s.content.childCount > 1 ? blocksToFountain(cmd.wholeLines(s).map(toBlock)) : s.content.textBetween(0, s.content.size, '\n')),
    handlePaste(v, e, slice) {
      pasted = true; setTimeout(() => { pasted = false; });
      const html = e.clipboardData?.getData('text/html') ?? '', text = e.clipboardData?.getData('text/plain') ?? '';
      if (html.includes('data-pm-slice')) {
        const own = cmd.wholeLines(slice);
        if (own.length < 2) return false;
        cmd.step(v.state); v.dispatch(cmd.insertLines(v.state, own)); return true;
      }
      if (!text) return true;
      const c = cmd.current(v.state);
      cmd.step(v.state);
      if (text.trim().includes('\n')) { const b = parsePasted(text); if (b.length) v.dispatch(cmd.insertLines(v.state, b.map(fromBlock))); return true; }
      const one = parsePasted(text.trim());
      if (c.blank && one.length === 1 && one[0].el !== 'action') v.dispatch(cmd.insertLines(v.state, [fromBlock(one[0])]));
      else v.dispatch(v.state.tr.insertText(text.replace(/\s*\n\s*/g, ' ')).scrollIntoView());
      return true;
    },
    dispatchTransaction(tr) { if (view.isDestroyed) return; const before = tr.docChanged ? pagesKey.getState(view.state)!.layout.rows : 0, synced = tr.getMeta('y-sync$'), cut = tr.docChanged && !synced?.isChangeOrigin ? side2?.before(tr) : undefined; if (cut) cmd.step(view.state); /* a big cut is undone by itself */ view.updateState(view.state.apply(tr)); if (cut) cmd.step(view.state); refresh(); const from = tr.getMeta('y-sync$'), mine = !from?.isChangeOrigin || from.isUndoRedoOperation; cut?.(); if (tr.docChanged && (synced?.isUndoRedoOperation || tr.getMeta('uiEvent') === 'paste' || tr.getMeta('uiEvent') === 'drop' || pasted)) side2?.check(); if (tr.docChanged && mine) count1(pagesKey.getState(view.state)!.layout.rows - before); if (mine && !tr.getMeta('pointer') && (tr.docChanged || tr.selectionSet)) middle(); extras?.line(); if (tr.docChanged) { extras?.refresh(); pics?.refresh(); refs?.refresh(); cards?.refresh(); cast?.refresh(); review?.refresh(); } if (tr.docChanged || tr.selectionSet) hints?.refresh(); },
  });

  // ---------- writing together ----------
  extras = together(view, doc, mount, me, changes, i => jump(i));
  const dismissed = new Set(opened.info.dismissed ?? []);
  const setHints = async (on: boolean) => { settings.hints = on; if (on) settings.muted = []; hints?.refresh(); await attempt(() => api.setSettings({ hints: on, muted: settings.muted })); toast(on ? 'Hints are on.' : 'Hints are off. Turn them back on under ⋯.'); };
  if (!practice) hints = hintDots(view, doc, mount, { on: () => settings.hints, muted: k => settings.muted.includes(k), mute: k => { settings.muted = [...settings.muted, k]; attempt(() => api.setSettings({ muted: settings.muted })); toast('You will not see that kind again. Turning hints off and on under ⋯ brings them all back.'); }, dismissed, dismiss: k => { dismissed.add(k); attempt(() => api.setDismissed(id, [...dismissed])); }, allOff: () => setHints(false) });
  const shareButton = h('button', { type: 'button', class: 'share-button', onmousedown: (e: Event) => e.preventDefault(), onclick: () => share() }, 'Share');
  let wasWith = '';
  const showLink = () => {
    shareButton.replaceChildren(...(link ? linkStatus(link) : ['Share']));
    const withNow = link?.state === 'connected' ? link.partners.join(' and ') : '';
    if (withNow && !wasWith) toast(`${withNow} is here.`);
    wasWith = withNow;
  };
  const appear = () => { introduce(doc, me()); awareness.setLocalStateField('user', { id: me().id, name: me().name, color: person(doc, me().id)!.color }); };
  // The board's pictures: shown from this computer, and fetched from a co-writer when one is missing
  const pane = practice ? undefined : board(doc, id); if (!practice) { refs = sceneRefs(doc, id, { paper: () => mount.parentElement, opened: () => { side2?.close(); review?.close(); if (!extras!.panel.hidden) extras!.toggle(false); }, back: () => view.focus() }); pics = scenePics(view, doc, mount, line => refs!.toggle(line)); side2 = drawer(view, doc, id, { paper: () => mount.parentElement, opened: () => { refs?.close(); review?.close(); showCards(false); showCast(false); if (!extras!.panel.hidden) extras!.toggle(false); } }); review = reviewPanel(view, doc, id, opened.info.ignored ?? [], { paper: () => mount.parentElement, opened: () => { refs?.close(); side2?.close(); showCards(false); showCast(false); if (!extras!.panel.hidden) extras!.toggle(false); }, go: (line, from, to) => { jump(line); if (from === undefined) return; const at = cmd.posOf(view.state.doc, line) + 1, n = view.state.doc.child(line).content.size; view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at + Math.min(from, n), at + Math.min(to ?? from, n)))); } }); extras.whenOpened(() => { refs!.close(); side2!.close(); review!.close(); }); }
  const shelf = { missing: async () => { const want = picturesIn(doc); if (!want.length) return []; const have = new Set(await api.pictures(id)); return want.filter(n => !have.has(n)); }, find: async (n: string) => (picturesIn(doc).includes(n) ? api.picture(id, n) : null), keep: async (n: string, b: Uint8Array) => { await api.keepPicture(id, n, b); pane?.arrived(); refs?.refresh(); cast?.refresh(); } };
  const onCards = () => cards?.refresh(); doc.getMap(CARDS).observe(onCards);
  const undoer = yUndoPluginKey.getState(view.state)!.undoManager; undoer.addToScope(doc.getMap(CARDS)); undoer.addTrackedOrigin(CARD_EDIT); undoer.addTrackedOrigin(RESTORE); undoer.addToScope(doc.getMap(CAST)); undoer.addTrackedOrigin(CAST_EDIT); undoer.addToScope(doc.getMap('notes')); undoer.addTrackedOrigin(ACCEPT);
  const onCast = () => { cast?.refresh(); link?.look(); refresh(true); }; doc.getMap(CAST).observe(onCast); // what is written on a card undoes with everything else
  const onBoard = () => { cards?.refresh(); link?.look(); pics?.refresh(); refs?.refresh(); refresh(true); };
  doc.getMap(BOARD).observeDeep(onBoard);
  const connect = () => { if (!code) return; link ??= new Link(doc, awareness, code); link.shelf = shelf; link.look(); link.onChange = showLink; appear(); showLink(); };
  const onPeople = () => { if (link) appear(); };
  doc.getMap('people').observe(onPeople);
  const sign = (tr: Y.Transaction) => { if (tr.local && tr.origin === ySyncPluginKey && tr.changed.size) signEdits(doc, me()); };
  doc.on('afterTransaction', sign);
  const begin = async (c: string) => { docId(doc); await saveNow(); await api.setCode(id, c); code = c; connect(); };
  /** What a friend needs to join this script, sharing it first if it is not shared yet. */
  const offer = async () => { settings.me = (await api.getSettings()).me; if (!code) await begin(newCode()); return { code: code!, title: readTitlePage(doc).title }; };
  const share = async () => {
    await shareDialog({ settings, code: () => code, link: () => link, sendFile,
      start: begin, offer,
      stop: async () => { await api.setCode(id, null); code = undefined; const l = link; link = null; showLink(); await l?.close(); } });
    view.focus();
  };
  async function sendFile() {
    introduce(doc, me());
    const f = await attempt(() => api.exportMergeFile(readTitlePage(doc).title, docId(doc), encode(doc), id));
    if (f) toast('Saved. Send it to your co-writer, and they open it with Import.');
    view.focus();
  }
  const leave = () => { link?.close(); };
  addEventListener('pagehide', leave);

  // If the line I am on moves, by my hand or a partner's, my cursor goes with it.
  let held: { id: string; offset: number } | null = null;
  const holdCaret = (tr: Y.Transaction) => { const c = tr.local && tr.origin !== MOVE ? null : cmd.current(view.state); held = c && fragment.length === view.state.doc.childCount ? { id: lineId(fragment.get(c.index) as Y.XmlElement), offset: c.offset } : null; };
  const placeCaret = () => {
    const was = held; held = null; if (!was || fragment.length !== view.state.doc.childCount) return;
    const all = fragment.toArray() as Y.XmlElement[]; if (all.some(e => lineId(e) === was.id)) return;
    const to = movedTo(doc, was.id), i = to ? all.indexOf(to) : -1; if (i < 0) return;
    const p = cmd.posOf(view.state.doc, i) + 1; view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, p + Math.min(was.offset, view.state.doc.child(i).content.size))));
  };
  doc.on('beforeTransaction', holdCaret); doc.on('afterTransaction', placeCaret);
  const voice = reader(view, doc, scroller, { ...(opened.info.voices ?? {}) }, v => attempt(() => api.setVoices(id, v)), awareness, me);

  // ---------- toolbar ----------
  const elButtons = ELEMENTS.map((e, i) => btn(NAMES[e][0], `${NAMES[e][1]}  ${key(`Mod+${i + 1}`)}`, () => { cmd.setElement(e)(view.state, view.dispatch, view); view.focus(); }, { class: 'el', 'data-el-button': e, 'data-lesson': LESSON[e] }));
  const markButtons = ([['b', 'B', 'Bold'], ['i', 'I', 'Italic'], ['u', 'U', 'Underline']] as const).map(([k, l, n]) =>
    btn(l, `${n}  ${key('Mod+' + l)}`, () => { marks[k](view.state, view.dispatch); view.focus(); }, { class: 'mark mark-' + k, 'aria-label': n }));
  const heading = () => parseHeading(cmd.current(view.state).text);
  const setHeading = (part: object) => { const c = cmd.current(view.state); if (c.el === 'scene') cmd.setLineText(view, c.index, formatHeading({ ...heading(), ...part })); };
  const endOfLine = () => { const c = cmd.current(view.state); view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, c.pos + c.node.nodeSize - 1)).scrollIntoView()); view.focus(); };

  const places = (['INT', 'EXT', 'INT/EXT'] as Place[]).map(p => btn(p, p === 'INT' ? 'Inside' : p === 'EXT' ? 'Outside' : 'Both, like someone in a doorway or a car', () => { cmd.step(view.state); setHeading({ place: p }); if (heading().location) endOfLine(); else locationBox.focus(); }, { class: 'seg', 'aria-label': p, 'data-lesson': 'scene-headings' }));
  const listId = `locations-${id || 'practice'}`;
  const locationList = h('datalist', { id: listId });
  const locationBox = h('input', { type: 'text', class: 'location', list: listId, placeholder: 'Where?', 'aria-label': 'Location', spellcheck: 'false', autocomplete: 'off',
    oninput: () => setHeading({ location: locationBox.value }), onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); endOfLine(); } }, onblur: () => refresh() });
  const timeBox = h('select', { 'aria-label': 'Time of day', 'data-tip': 'When does it happen?', 'data-lesson': 'scene-headings', onchange: () => { cmd.step(view.state); setHeading({ time: timeBox.value }); endOfLine(); } });
  const whoBox = h('select', { class: 'who', 'aria-label': "Who's talking", 'data-tip': "Who's talking? Changes this line only.", 'data-lesson': 'names-and-dialogue', onchange: async () => {
    let name: string | null = whoBox.value;
    if (name === '+') { name = await askText('New character', '', 'Add', 'Name'); if (!name) { refresh(true); view.focus(); return; } }
    if (name) cmd.setSpeaker(view, parseCue(name).name);
    view.focus();
  } });
  const ext = ([['V.O.', 'Voice over: we hear them, but they are not in the scene'], ['O.S.', 'Off screen: they are nearby, but we cannot see them']] as const).map(([x, t]) => btn(x, t, () => { cmd.step(view.state); cmd.toggleExtension(view, x); view.focus(); }, { class: 'seg', 'aria-label': x, 'data-lesson': 'voices' }));
  const atOnce = () => { if (!cmd.toggleDual(view)) toast('Put the cursor in one of two speeches that follow each other, then try again.'); view.focus(); }, dualBtn = btn('At once', 'These two talk at the same time, side by side. It pairs this speech with the one before it.', atOnce, { class: 'seg dual-button', 'aria-pressed': 'false' });
  const CUTS: Record<string, string> = { 'FADE IN:': 'The picture appears from black, usually the very first thing in a script', 'CUT TO:': 'An ordinary cut to the next scene', 'SMASH CUT TO:': 'A sudden, jarring cut, often for shock or a joke', 'DISSOLVE TO:': 'One picture melts into the next, often to show time passing', 'FADE OUT.': 'The picture goes to black, usually at the end' };
  const cuts = TRANSITIONS.map(t => btn(t.replace(/[:.]$/, ''), CUTS[t], () => { const c = cmd.current(view.state); cmd.step(view.state); cmd.setLineText(view, c.index, t); endOfLine(); }, { class: 'seg', 'data-cut': t, 'data-lesson': t.startsWith('FADE') ? 'open-and-close' : 'transitions' }));
  // ---------- scene colors (optional, just to organize; never exported) ----------
  const sceneColor = () => { const c = cmd.current(view.state); return c.el === 'scene' ? (view.state.doc.child(c.index)?.attrs.color ?? '') : ''; };
  const applyColor = (color: string) => { const c = cmd.current(view.state); if (c.el !== 'scene') return; cmd.step(view.state); cmd.setLineColor(view, c.index, color || null); view.focus(); };
  const colorAll = (by: 'location' | 'time' | 'clear') => {
    cmd.step(view.state);
    const doc = view.state.doc, map = new Map<string, string>(); let tr = view.state.tr;
    for (let i = 0; i < doc.childCount; i++) {
      const node = doc.child(i); if (node.attrs.el !== 'scene') continue;
      let color = '';
      if (by !== 'clear') { const hd = parseHeading(node.textContent), key = (by === 'location' ? upper(hd.location) : hd.time) || '(none)';
        if (!map.has(key)) map.set(key, SCENE_COLORS[map.size % SCENE_COLORS.length].id); color = map.get(key)!; }
      if ((node.attrs.color ?? '') !== color) tr = tr.setNodeMarkup(cmd.posOf(doc, i), null, { ...node.attrs, color: color || null });
    }
    if (tr.docChanged) view.dispatch(tr);
    cmd.step(view.state); view.focus();
  };
  const swatch = (color: string) => h('span', {}, h('span', { class: 'swatch' + (color ? '' : ' none'), 'data-color': color || undefined }), color ? SCENE_COLORS.find(c => c.id === color)!.name : 'None');
  const colorBtn = btn('Color', 'Give this scene a color, just to help you find your way around. It is never part of the script.', e => {
    const now = sceneColor();
    menu(e.currentTarget as HTMLElement, [
      ...SCENE_COLORS.map(c => ({ label: swatch(c.id), checked: now === c.id, do: () => applyColor(c.id) })),
      { label: swatch(''), checked: !now, do: () => applyColor('') }, null,
      { label: 'Color every scene by location', do: () => colorAll('location') },
      { label: 'Color every scene by time of day', do: () => colorAll('time') },
      { label: 'Clear all colors', danger: true, do: () => colorAll('clear') },
    ]);
  }, { class: 'quiet color-button' });
  const groups: Partial<Record<El, HTMLElement>> = {
    scene: h('div', { class: 'context' }, h('div', { class: 'segs' }, places), locationBox, locationList, timeBox, colorBtn),
    character: h('div', { class: 'context' }, whoBox, h('div', { class: 'segs' }, ext, dualBtn), btn('Rename…', 'Rename this character everywhere', () => { renameCharacter(); }, { class: 'quiet', 'data-lesson': 'same-names' })),
    transition: h('div', { class: 'context' }, h('div', { class: 'segs' }, cuts)),
  };
  const cueBtn = btn('Cue', 'Add music, a sound or a light change on its own line. Or type “music: soft piano” and press Enter.', e => menu(e.currentTarget as HTMLElement, [
    { label: 'Music', hint: 'starts', do: () => cmd.addCue(view, CUES.music) }, { label: 'Music fades out', do: () => cmd.addCue(view, CUES.out) }, null,
    { label: 'Sound', do: () => cmd.addCue(view, CUES.sound) }, { label: 'Lights', do: () => cmd.addCue(view, CUES.lights) }]), { class: 'quiet cue-button', 'data-lesson': 'music-cues' });
  const context = h('div', { class: 'context-slot' }, Object.values(groups));

  const title = h('input', { type: 'text', class: 'title', 'aria-label': 'Script title', spellcheck: 'false', maxlength: 200, value: readTitlePage(doc).title,
    onchange: () => { writeTitlePage(doc, { title: title.value.trim() || 'Untitled script' }); }, onfocus: () => title.select(), onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); title.blur(); view.focus(); } } });
  const togglePlain = () => { settings.plainMode = !settings.plainMode; attempt(() => api.setSettings({ plainMode: settings.plainMode })); view.dispatch(view.state.tr); view.focus(); toast(settings.plainMode ? 'Plain typing is on. Type “jake: who’s there?” and press Enter.' : `Plain typing is off. ${api.app.name} leaves your lines as you type them.`); };
  const undoB = btn(icon('undo'), `Undo  ${key('Mod+Z')}`, () => { cmd.undo(view.state); view.focus(); }, { class: 'quiet' }), redoB = btn(icon('redo'), `Redo  ${mac ? '⇧⌘Z' : 'Ctrl+Y'}`, () => { cmd.redo(view.state); view.focus(); }, { class: 'quiet' });

  // ---------- find ----------
  const findCount = h('span', { class: 'find-count' }), findBox = h('input', { type: 'text', placeholder: 'Find in script', 'aria-label': 'Find in script',
    oninput: () => doFind(0), onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); doFind(e.shiftKey ? -1 : 1); } if (e.key === 'Escape') closeFind(); } });
  const newBox = h('input', { type: 'text', placeholder: 'Replace with', 'aria-label': 'Replace with', onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); swap(); } if (e.key === 'Escape') closeFind(); } });
  const swap = () => { if (!findBox.value) { findBox.focus(); return; } doFind(0); replaceOne(view, newBox.value); doFind(0); newBox.focus(); };
  const swapAll = () => { if (!findBox.value) { findBox.focus(); return; } const n = (doFind(0), replaceAll(view, newBox.value)); doFind(0); toast(n ? `Replaced in ${plural(n, 'place')}. ${key('Mod+Z')} puts them back.` : 'Nothing to replace.'); newBox.focus(); };
  const swapRow = h('div', { class: 'find-row', hidden: true }, newBox, btn('Replace', '', swap), btn('Replace all', '', swapAll));
  const swapButton = btn('Replace', 'Find and replace', () => { swapRow.hidden = false; swapButton.hidden = true; newBox.focus(); }, { class: 'quiet swap-toggle' });
  const findBar = h('div', { class: 'find', hidden: true }, h('div', { class: 'find-row' }, findBox, findCount, btn(icon('up'), 'Previous', () => doFind(-1), { class: 'quiet' }), btn(icon('down'), 'Next', () => doFind(1), { class: 'quiet' }), swapButton, btn(icon('close'), 'Close', () => closeFind(), { class: 'quiet' })), swapRow);
  const doFind = (m: 0 | 1 | -1) => { const r = find(view, findBox.value, m); findCount.textContent = findBox.value ? (r.total ? `${r.at + 1} of ${r.total}` : 'Not found') : ''; };
  const openFind = (both = false) => { findBar.hidden = false; if (both) { swapRow.hidden = false; swapButton.hidden = true; } findBox.focus(); findBox.select(); if (findBox.value) doFind(0); };
  const closeFind = () => { findBar.hidden = true; swapRow.hidden = true; swapButton.hidden = false; clearFind(view); view.focus(); };

  // ---------- sidebar, footer ----------
  const sceneList = h('ol', { class: 'scenes' }), side = h('nav', { class: 'side', 'aria-label': 'Scenes' }, h('h2', {}, 'Scenes'), sceneList);
  /** Put scene number `n` before scene number `before` (or last). Both count from 0. */
  const moveScene = (n: number, before: number) => {
    const all = scenes(cmd.lines(view.state.doc).map(l => l.el)), s = all[n]; if (!s || fragment.length !== view.state.doc.childCount) return;
    voice.stop(); cmd.step(view.state);
    const ids = moveLines(doc, s[0], s[1], all[before]?.[0] ?? fragment.length);
    cmd.step(view.state); if (ids.size) hints?.moved(ids);
  };
  let dragging = -1;
  const dropAt = (li: HTMLElement, e: DragEvent) => { const r = li.getBoundingClientRect(); return [...sceneList.children].indexOf(li) + (e.clientY > r.top + r.height / 2 ? 1 : 0); };
  const clearDrop = () => sceneList.querySelectorAll('.drop-above,.drop-below').forEach(x => x.classList.remove('drop-above', 'drop-below'));
  const sceneItem = (s: { i: number; text: string }, n: number, on: boolean, color: string, pictures: number, part: string) => {
    const li: HTMLLIElement = h('li', { draggable: 'true',
      ondragstart: (e: DragEvent) => { dragging = n; li.classList.add('dragging'); e.dataTransfer!.effectAllowed = 'move'; e.dataTransfer!.setData('text/x-scene', String(n)); },
      ondragend: () => { dragging = -1; clearDrop(); refresh(true); },
      ondragover: (e: DragEvent) => { if (dragging < 0) return; e.preventDefault(); clearDrop(); const at = dropAt(li, e); li.classList.add(at > n ? 'drop-below' : 'drop-above'); },
      ondrop: (e: DragEvent) => { if (dragging < 0) return; e.preventDefault(); const from = dragging, at = dropAt(li, e); dragging = -1; clearDrop(); moveScene(from, at); view.focus(); } },
      h('button', { type: 'button', class: on ? 'on' : '', 'aria-current': on ? 'true' : undefined, 'data-tip': `Click to go there, drag to move it  ${mac ? '⌥↑ ⌥↓' : 'Alt+↑ ↓'}`, onclick: () => jump(s.i),
        onkeydown: (e: KeyboardEvent) => { if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return; e.preventDefault(); const to = e.key === 'ArrowUp' ? n - 1 : n + 1; if (to < 0 || to >= sceneList.children.length) return; moveScene(n, to > n ? to + 1 : to); (sceneList.children[to]?.querySelector('button') as HTMLElement | null)?.focus(); } }, color ? h('span', { class: 'scene-dot', 'data-color': color }) : null, upper(s.text.trim()) || part || 'New scene'), pictures ? pictureMark(pictures, 'scene-pics', () => refs!.toggle(s.i)) : null);
    return li;
  };
  // ---------- the story as cards ----------
  const cardsButton = btn(icon('cards'), `Scene cards  ${key('Mod+Shift+K')}`, () => { if (!cards?.on) cards?.setMap(false); showCards(); }, { class: 'quiet cards-toggle', 'aria-pressed': 'false' });
  if (!practice) cards = wall(view, doc, id, { plain, move: (n, before) => moveScene(n, before), go: line => { showCards(false); jump(line); } });
  const castButton = btn(icon('people'), `Characters  ${key('Mod+Shift+P')}`, () => showCast(), { class: 'quiet cast-toggle', 'aria-pressed': 'false' });
  if (!practice) cast = castPages(view, doc, id, { go: line => { showCast(false); jump(line); }, rename: n => renameCharacter(n) });
  function showCast(on = !cast?.on) {
    if (!cast || on === cast.on) return; const at = cmd.cueIndex(view.state.doc, cmd.current(view.state).index); if (on) { showCards(false); document.body.classList.remove('focus'); extras!.toggle(false); refs?.close(); side2?.close(); review?.close(); closeFind(); voice.stop(); }
    root.firstElementChild!.classList.toggle('walled', on); castButton.classList.toggle('on', on); castButton.setAttribute('aria-pressed', String(on)); cast.show(on, at >= 0 ? parseCue(view.state.doc.child(at).textContent).name : '');
    if (!on) { view.focus(); extras?.refresh(); hints?.refresh(); pics?.refresh(); view.dispatch(view.state.tr.scrollIntoView()); }
  }
  function showCards(on = !cards?.on) {
    if (!cards || on === cards.on) return; if (on) { showCast(false); document.body.classList.remove('focus'); extras!.toggle(false); refs?.close(); side2?.close(); review?.close(); closeFind(); voice.stop(); }
    root.firstElementChild!.classList.toggle('walled', on); cardsButton.classList.toggle('on', on); cardsButton.setAttribute('aria-pressed', String(on)); cards.show(on, cmd.current(view.state).index);
    if (!on) { view.focus(); extras?.refresh(); hints?.refresh(); pics?.refresh(); view.dispatch(view.state.tr.scrollIntoView()); }
  }
  const versionTools: VersionTools = { id, doc, state: () => encode(doc), pages: () => pagesKey.getState(view.state)!.layout.count, open: s => nav.open(s), before: () => { commit(); voice.stop(); cmd.step(view.state); }, after: () => { cmd.step(view.state); refresh(true); pics?.refresh(); hints?.refresh(); cards?.refresh(); } };
  const count = h('span', { class: 'count' });
  // ---------- today's pages ----------
  const goalText = h('span', {}), goalBar = h('span', { class: 'goal-bar' }), goalButton = h('button', { type: 'button', class: 'quiet goal', hidden: true, 'data-tip': 'Daily goal', onmousedown: (e: Event) => e.preventDefault(), onclick: () => goalDialog().then(s => { if (s) setGoal(s); view.focus(); }) }, goalBar, goalText);
  let goalTimer = 0; const day = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const keepToday = () => { if (!goalTimer) return; clearTimeout(goalTimer); goalTimer = 0; return api.setSettings({ today: settings.today }).catch(() => {}); };
  function showGoal() { goalButton.hidden = !settings.goal || !!practice; if (goalButton.hidden) return; const n = pagesToday(settings.today, day()); goalBar.style.setProperty('--done', String(Math.min(1, n / settings.goal))); goalButton.classList.toggle('met', n >= settings.goal); const said = `${Math.floor(n * 10) / 10} of ${settings.goal} ${settings.goal === 1 ? 'page' : 'pages'} today`; if (goalText.textContent !== said) goalText.textContent = said; }
  function setGoal(s: Settings) { settings.goal = s.goal; showGoal(); }
  function count1(rows: number) {
    if (practice || !rows) return; const was = pagesToday(settings.today, day()); settings.today = wrote(settings.today, day(), rows); const now = pagesToday(settings.today, day());
    clearTimeout(goalTimer); goalTimer = window.setTimeout(keepToday, 1500); showGoal(); if (settings.goal && was < settings.goal && now >= settings.goal && reached !== day()) { reached = day(); toast(`That’s ${sayPages(settings.goal)} today. Nice work.`); }
  }
  // ---------- nothing but the page ----------
  const focusing = () => document.body.classList.contains('focus');
  const leaveFocus = h('button', { type: 'button', class: 'leave-focus', onmousedown: (e: Event) => e.preventDefault(), onclick: () => focusMode() }, 'Leave focus mode');
  function middle() { if (!focusing() || !view.hasFocus()) return; const c = view.coordsAtPos(view.state.selection.head), s = scroller.getBoundingClientRect(); scroller.scrollTop += (c.top + c.bottom) / 2 - (s.top + s.height * .45); }
  function focusMode() { if (practice) return; const on = !focusing(); if (on) { extras!.toggle(false); refs?.close(); side2?.close(); review?.close(); } document.body.classList.toggle('focus', on); view.focus(); if (on) { middle(); toast('Only the page. Press Esc to come back.'); } else view.dispatch(view.state.tr.scrollIntoView()); }
  const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && focusing() && findBar.hidden && !document.querySelector('dialog[open], .menu')) { e.preventDefault(); focusMode(); } };
  document.addEventListener('keydown', onEsc);
  const zoom = pageZoom(mount, scroller, practice ? 1 : settings.zoom, { save: z => { if (practice) return; settings.zoom = z; attempt(() => api.setSettings({ zoom: z })); }, focus: () => view.focus() });
  const jump = (index: number) => {
    showCards(false); showCast(false); // a line can only be shown on the page
    const pos = cmd.posOf(view.state.doc, index), n = view.state.doc.child(index);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos + n.nodeSize - 1)));
    view.focus();
    const d = view.nodeDOM(pos) as HTMLElement;
    scrollGently(scroller, d.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 60);
  };

  // ---------- title page, export, rename ----------
  async function titlePage() {
    const t = readTitlePage(doc);
    const f = (name: keyof TitlePage, ph: string, cls = '') => h('input', { type: 'text', name, value: String(t[name] ?? ''), placeholder: ph, 'aria-label': ph, class: cls, spellcheck: 'false' });
    const fields = { title: f('title', 'Title', 'tp-title'), author: f('author', 'Your name'), basedOn: f('basedOn', 'Based on… (optional)'), draft: f('draft', 'Draft or date (optional)'), contact: h('textarea', { name: 'contact', rows: 3, placeholder: 'Contact details (optional)', 'aria-label': 'Contact details' }) };
    fields.contact.value = t.contact ?? '';
    const include = h('input', { type: 'checkbox', checked: t.include || !t.author });
    const ok = await ask('', [h('div', { class: 'tp' }, fields.title, h('span', {}, 'written by'), fields.author, fields.basedOn, h('div', { class: 'tp-foot' }, fields.draft, fields.contact)), h('label', { class: 'check' }, include, 'Include this page when exporting')], 'Save', 'titlepage');
    if (ok) {
      writeTitlePage(doc, { title: fields.title.value.trim() || 'Untitled script', author: fields.author.value.trim(), basedOn: fields.basedOn.value.trim(), draft: fields.draft.value.trim(), contact: fields.contact.value.trim(), include: include.checked });
      title.value = readTitlePage(doc).title; refresh(true);
    }
    view.focus();
  }
  async function exportAs(f: Format, extras?: PdfExtras) {
    const script = { blocks: docBlocks(view.state.doc), titlePage: readTitlePage(doc) };
    if (!script.blocks.some(b => !isBlank(b.el, b.runs.map(r => r.t).join('')))) { toast('Write something first, then export it.'); return; }
    const r = await attempt(() => api.exportFile(script, f, extras));
    if (r) toast(r.missing.length ? `Exported, but these characters are not in Courier Prime and print as “?”: ${r.missing.slice(0, 8).join(' ')}` : `Exported to ${r.path.split(/[\\/]/).pop()}${r.notePages ? `, with ${plural(r.notePages, 'page')} of notes at the end` : ''}`, r.missing.length > 0);
    view.focus();
  }
  /** Returns the new name, if it was changed. */
  async function renameCharacter(which?: string): Promise<string | null> {
    const all = charactersIn(cmd.lines(view.state.doc));
    if (!all.length) { toast('No characters yet.'); return null; }
    const i = cmd.cueIndex(view.state.doc, cmd.current(view.state).index), now = which ?? (i >= 0 ? parseCue(view.state.doc.child(i).textContent).name : all[0]); let done: string | null = null;
    const from = h('select', { 'aria-label': 'Character' }, all.map(n => h('option', { value: n, selected: n === now }, n))), to = h('input', { type: 'text', placeholder: 'New name', 'aria-label': 'New name', required: true, autofocus: true, maxlength: 60 });
    const also = h('input', { type: 'checkbox' }), warn = h('p', { class: 'note' });
    to.oninput = () => { const n = parseCue(to.value).name; warn.textContent = n !== from.value && all.includes(n) ? `${n} is already in the script. Their lines will be combined.` : ''; };
    if (await ask('Rename character everywhere', [h('div', { class: 'row' }, from, h('span', {}, '→'), to), h('label', { class: 'check' }, also, 'Also where the name appears in action and dialogue'), warn], 'Rename')) {
      const name = parseCue(to.value).name; const n = cmd.renameCharacter(view, from.value, name, also.checked, () => renameCast(doc, from.value, name));
      if (n) { done = name; toast(`Renamed in ${plural(n, 'place')}.`); }
    }
    if (!which) view.focus(); return done;
  }
  async function forActors() {
    const who = h('select', { 'aria-label': 'Whose lines to mark' }, h('option', { value: '' }, 'Nobody'), charactersIn(cmd.lines(view.state.doc)).map(n => h('option', { value: n }, n)));
    if (await ask('PDF for actors', [h('p', {}, 'Adds scene numbers in the margins. You can also mark one person’s lines in yellow.'), h('label', { class: 'field' }, 'Mark lines for', who)], 'Export')) await exportAs('pdf', { label: who.value ? who.value.toLowerCase() : 'actors', sceneNumbers: true, highlight: who.value || undefined });
  }
  const written = () => { const script = { blocks: docBlocks(view.state.doc), titlePage: readTitlePage(doc) }; if (script.blocks.some(b => !isBlank(b.el, b.runs.map(r => r.t).join('')))) return script; toast('Write something first.'); return null; };
  async function forReaders() {
    const script = written(); if (!script) return; const box = h('textarea', { rows: 5, placeholder: 'Ana\nBen', 'aria-label': 'Names, one on each line', autofocus: true, required: true });
    if (!(await ask('A name on each copy', [h('p', {}, 'Each person gets their own PDF, with their name faintly across every page. If a copy gets around, you can tell whose it was.'), h('label', { class: 'field tall' }, 'Who is it for? One name on each line.', box)], 'Export')) || !copyNames(box.value).length) { view.focus(); return; }
    const r = await attempt(() => api.exportCopies(script, copyNames(box.value))); if (r) toast(r.missing.length ? `Exported, but these characters print as “?”: ${r.missing.slice(0, 8).join(' ')}` : r.count === 1 ? `Exported to ${r.path.split(/[\\/]/).pop()}` : `${r.count} PDFs are in ${r.path.split(/[\\/]/).pop()}.`, r.missing.length > 0); view.focus();
  }
  async function print() { const script = written(); if (script && (await attempt(() => api.printScript(script)))) toast('Sent to your printer.'); view.focus(); }
  const exportBoard = () => saveBoard(doc, id);
  const forContest = () => exportAs('pdf', { label: 'contest', anonymous: true });
  function forMe() {
    const l = pagesKey.getState(view.state)!.layout, all = listPeople(doc), page = (line: number) => l.pages.findIndex(p => p.lines.some(x => x.block === line)) + 1;
    return exportAs('pdf', { label: 'my notes', notes: listNotes(doc).filter(n => !n.done).map(n => ({ page: n.line >= 0 && page(n.line) ? `p. ${page(n.line)}` : '(removed)', quote: n.line >= 0 ? view.state.doc.child(n.line).textContent : n.quote, text: [n.text, ...n.replies.map(r => `${all.find(p => p.id === r.by)?.name ?? 'Someone'} replied: ${r.text}`)].join('\n'), by: all.find(p => p.id === n.by)?.name ?? 'Someone' })) });
  }
  const exportItems = () => [{ label: 'PDF', hint: 'to print or send', do: () => exportAs('pdf') }, { label: 'PDF for actors…', hint: 'scene numbers, marked lines', do: forActors }, { label: 'PDF for a contest', hint: 'title only, no names', do: forContest }, { label: 'PDF for me', hint: 'with open notes at the end', do: forMe }, { label: 'PDF with a name on each copy…', hint: 'to trace who shared it', do: forReaders }, ...(practice ? [] : [{ label: 'Board as PDF', hint: 'pictures and notes', do: exportBoard }]), null, { label: 'Audio…', hint: 'to listen on the way', do: () => { voice.saveAudio(); } }, { label: 'Print…', hint: key('Mod+P'), do: print }, null, { label: 'Final Draft (.fdx)', do: () => exportAs('fdx') }, { label: 'Fountain (.fountain)', do: () => exportAs('fountain') }];
  const theme = (t: Settings['theme'], label: string) => ({ label, checked: settings.theme === t, do: async () => { Object.assign(settings, await api.setSettings({ theme: t })); view.focus(); } });
  const toggleSide = () => { glide(mount.parentElement, () => { root.firstElementChild!.classList.toggle('no-side'); }); view.focus(); };

  const topHeading = practice ? null : h('h1', { class: 'hidden-text' }, 'Untitled script'), kindNow = h('span', { class: 'hidden-text', role: 'status' }); let saidKind = '';
  root.replaceChildren(h('div', { class: practice ? 'write practice' : 'write', role: practice ? undefined : 'main', 'aria-label': practice ? undefined : 'Script' }, topHeading,
    h('header', { class: 'top', role: 'group', 'aria-label': 'Script tools' }, btn(icon('back'), 'My scripts', goHome, { class: 'quiet' }), cardsButton, castButton, btn(icon('side'), 'Show or hide scenes', toggleSide, { class: 'quiet side-toggle' }), title, h('span', { class: 'fill' }),
      review?.button, side2?.button, undoB, redoB,
      extras.button, shareButton, btn('Export', '', e => menu(e.currentTarget as HTMLElement, exportItems())),
      btn(icon('more'), 'More', async e => { const at = e.currentTarget as HTMLElement, hiddenNow = (await api.getSettings()).hidden; menu(at, [{ label: 'Find…', hint: key('Mod+F'), do: () => { showCards(false); showCast(false); openFind(); } }, { label: 'Find and replace…', do: () => { showCards(false); showCast(false); openFind(true); } }, { label: 'Read aloud', hint: key('Mod+Shift+R'), do: () => { showCards(false); showCast(false); voice.button.click(); } }, { label: 'Focus mode', hint: key('Mod+Shift+D'), do: () => { showCards(false); showCast(false); focusMode(); } }, { label: 'Scene cards', hint: key('Mod+Shift+K'), checked: !!cards?.on && !cards.mapOn, do: () => { cards?.setMap(false); showCards(true); } }, { label: 'Story map', checked: !!cards?.on && cards.mapOn, do: () => { cards?.setMap(true); showCards(true); } }, { label: 'Characters', hint: key('Mod+Shift+P'), checked: !!cast?.on, do: () => showCast() }, null, { label: 'Plain typing', checked: settings.plainMode, do: togglePlain }, { label: 'When to use what', do: () => nav.lesson('guide') }, { label: 'Versions…', do: () => { versionsDialog(versionTools).then(() => view.hasFocus() || view.isDestroyed || cards?.on || view.focus()); } }, { label: 'Title page…', do: titlePage }, { label: 'Rename character…', do: renameCharacter }, { label: 'Show hints', checked: settings.hints, do: () => { setHints(!settings.hints); view.focus(); } }, { label: 'Hide from screenshots', checked: hiddenNow, do: async () => { await toggleHidden(); view.focus(); } }, null, theme('system', 'Match my computer'), theme('light', 'Light'), theme('dark', 'Dark'), { label: 'Colors…', do: () => { colorsDialog().then(() => view.focus()); } }, null, { label: 'Daily goal…', do: () => goalButton.click() }, { label: 'Keyboard shortcuts', hint: key('Mod+/'), do: () => { shortcutsDialog().then(() => view.focus()); } }]); }, { class: 'quiet tip-left' })),
    h('div', { class: 'bar', role: 'toolbar', 'aria-label': 'Line type' }, h('div', { class: 'els' }, elButtons), context, h('span', { class: 'fill' }), cueBtn, h('div', { class: 'marks' }, markButtons)),
    h('div', { class: 'body' }, side, h('div', { class: 'stage' }, extras.bar, voice.invite, voice.bar, voice.savingBar, findBar, scroller, kindNow), extras.panel, refs?.panel, side2?.panel, review?.panel, cards?.el, cast?.el),
    leaveFocus, h('footer', { role: 'group', 'aria-label': 'About this script' }, count, goalButton, h('span', { class: 'fill' }), status, zoom.controls)));

  // ---------- keep the controls and the script telling the same story ----------
  const setOptions = (s: HTMLSelectElement | HTMLDataListElement, items: [string, string][]) => { const k = JSON.stringify(items); if (s.dataset.k !== k) { s.dataset.k = k; s.replaceChildren(...items.map(([v, l]) => h('option', { value: v }, l))); } };
  let lastDoc: unknown = null, lastIndex = -1;
  function refresh(force = false) {
    const state = view.state, c = cmd.current(state), all = cmd.lines(state.doc);
    elButtons.forEach((b, i) => { const on = ELEMENTS[i] === c.el; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    if (saidKind !== c.el) { saidKind = c.el; kindNow.textContent = elButtons[ELEMENTS.indexOf(c.el)].textContent; } // for anyone who cannot see where the line sits
    const speech = ['character', 'dialogue', 'paren'].includes(c.el), g = speech ? 'character' : c.el;
    for (const [k, el] of Object.entries(groups)) el!.hidden = k !== g;
    context.hidden = !groups[g];
    if (c.el === 'scene') {
      const hd = parseHeading(c.text);
      places.forEach(b => b.classList.toggle('on', b.textContent === hd.place));
      if (document.activeElement !== locationBox || lastIndex !== c.index) locationBox.value = upper(hd.location);
      setOptions(locationList, locationsIn(all.filter((_, i) => i !== c.index)).map(l => [l, l]));
      setOptions(timeBox, [['', 'Time…'], ...TIMES.map(t => [t, t] as [string, string]), ...(hd.time && !TIMES.includes(hd.time) ? [[hd.time, hd.time] as [string, string]] : [])]);
      timeBox.value = hd.time;
    }
    if (speech) {
      const i = cmd.cueIndex(state.doc, c.index), cue = i >= 0 ? parseCue(all[i].text) : { name: '', ext: [] };
      const names = charactersIn(i === c.index ? all.filter((_, n) => n !== i) : all);
      for (const n of planned(doc)) if (!names.includes(n)) names.push(n); // people with a page who have not spoken yet
      if (cue.name && !names.includes(cue.name)) names.unshift(cue.name);
      setOptions(whoBox, [['', "Who's talking?"], ...names.map(n => [n, n] as [string, string]), ['+', '＋ New character…']]);
      whoBox.value = cue.name;
      ext.forEach(b => { b.classList.toggle('on', cue.ext.includes(b.textContent!)); b.disabled = !cue.name; }); const pair = cmd.dualAt(view.state); dualBtn.disabled = !pair; dualBtn.classList.toggle('on', !!pair?.on); dualBtn.setAttribute('aria-pressed', String(!!pair?.on));
    }
    if (c.el === 'transition') cuts.forEach(b => b.classList.toggle('on', upper(c.text.trim()) === b.dataset.cut));
    markButtons.forEach((b, i) => { const m = [schema.marks.strong, schema.marks.em, schema.marks.underline][i], s = state.selection; b.classList.toggle('on', s.empty ? !!m.isInSet(state.storedMarks ?? s.$from.marks()) : state.doc.rangeHasMark(s.from, s.to, m)); });
    if (force || lastDoc !== state.doc || lastIndex !== c.index) {
      const heads = all.map((l, i) => ({ ...l, i })).filter(l => l.el === 'scene');
      const here = heads.filter(s => s.i <= c.index).pop()?.i;
      const colors = heads.map(s => String(state.doc.child(s.i).attrs.color ?? ''));
      const byLine = picturesByLine(doc), parts = promptsFor(doc), part = heads.map(s => parts.get(s.i)?.part ?? ''), counts = heads.map(s => byLine.get(s.i) ?? 0);
      const k = JSON.stringify([heads, here, colors, counts, part]);
      if (sceneList.dataset.k !== k && dragging < 0) {
        sceneList.dataset.k = k;
        const kin = () => { const seen = new Map<string, number>(); return [...sceneList.children].map(e => { const t = e.textContent!, n = seen.get(t) ?? 0; seen.set(t, n + 1); return [`${n}:${t}`, e as HTMLElement] as const; }); };
        const was = sceneList.offsetParent ? new Map(kin().map(([k, e]) => [k, e.offsetTop])) : new Map<string, number>();
        sceneList.replaceChildren(...heads.map((s, n) => sceneItem(s, n, s.i === here, colors[n], counts[n], part[n])));
        if (was.size === heads.length) kin().forEach(([k, e]) => { const y = was.get(k); if (y !== undefined) slideFrom(e, 0, y - e.offsetTop); }); // scenes that changed places slide to their new ones
        sceneList.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
      }
    }
    if (force || lastDoc !== state.doc) {
      const l = pagesKey.getState(state)!.layout, t = readTitlePage(doc), secs = runningTime(all);
      count.textContent = `${plural(l.count, 'page')}${t.include ? ' + title page' : ''}${secs ? ` · ${sayTime(secs)}` : ''}`; count.title = 'The time is a guess from your dialogue and action, not from the page count.';
      if (!practice) document.title = t.title || api.app.name; if (topHeading && topHeading.textContent !== t.title) topHeading.textContent = t.title || 'Untitled script';
      practice?.(docBlocks(state.doc));
      if (!findBar.hidden && findBox.value) { const f = assistKey.getState(state)!.find; findCount.textContent = f.hits.length ? `${f.at + 1} of ${f.hits.length}` : 'Not found'; }
    }
    lastDoc = state.doc; lastIndex = c.index;
  }
  refresh(true);
  // Back to the line I was on, wherever it has moved to since; or the end, the first time
  const spot = practice ? undefined : opened.info.place, lines = view.state.doc.childCount, found = spot ? lineFinder(doc)([spot.name]) : -1, at = spot ? Math.min(found >= 0 ? found : spot.line, lines - 1) : lines - 1;
  const last = cmd.posOf(view.state.doc, at) + 1 + Math.min(spot?.offset ?? Infinity, view.state.doc.child(at).content.size);
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, last)).scrollIntoView());
  if (spot && at > 0) { const c = view.coordsAtPos(last), s = scroller.getBoundingClientRect(); scroller.scrollTop += c.top - (s.top + s.height / 3); }
  showGoal();
  let keptPlace = JSON.stringify(spot); const keepPlace = async () => { if (practice || view.isDestroyed || fragment.length !== view.state.doc.childCount) return; const c = cmd.current(view.state), p = { name: lineName(doc, c.index), line: c.index, offset: c.offset }, k = JSON.stringify(p); if (k !== keptPlace) { keptPlace = k; await api.setPlace(id, p).catch(() => {}); } };
  view.focus();
  scroller.onmousedown = e => { if (e.target === scroller) { e.preventDefault(); view.focus(); } };
  if (opened.recovered) toast('This script was damaged, so your most recent backup was opened instead.', true);

  const onMeta = () => { if (document.activeElement !== title) title.value = readTitlePage(doc).title; refresh(true); };
  doc.getMap('meta').observe(onMeta);
  connect();
  if (session) { dirty = true; saveNow().catch(() => {}); }

  const commit = () => { if ((cards?.on && cards.el.contains(document.activeElement)) || (cast?.on && cast.el.contains(document.activeElement))) (document.activeElement as HTMLElement).blur(); if (!practice) { keepTags(doc); keepCards(doc); } if (document.activeElement === title) title.blur(); };
  return {
    id, offer: practice ? undefined : offer, focus: () => { if (cast?.on) cast.show(true); else if (cards?.on) (cards.el.querySelector('.scene-card') as HTMLElement | null)?.focus({ preventScroll: true }); else view.focus(); }, quiet: () => voice.stop(),
    board: pane, goal: setGoal, plan: () => { showCards(true); cards?.begin(); }, merge: state => { const whole = load(encode(doc)); Y.applyUpdate(whole, state); tidyScript(whole); Y.applyUpdate(doc, Y.encodeStateAsUpdate(whole, Y.encodeStateVector(doc)), MERGED); /* put right before the page sees it */ pane?.arrived(); refs?.refresh(); },
    menu(c) {
      if (document.querySelector('dialog[open]') && !['undo', 'redo'].includes(c)) return true;
      if (c === 'cards') { if (cards?.on && cards.mapOn) cards.setMap(false); else { cards?.setMap(false); showCards(); } return true; }
      if (c === 'map') { if (cards?.on && cards.mapOn) showCards(false); else { cards?.setMap(true); showCards(true); } return true; }
      if (c === 'cast') { showCast(); return true; }
      if (c === 'review') { review?.toggle(); return true; }
      if (c === 'drawer') { side2?.toggle(); return true; }
      if ((cards?.on || cast?.on) && /^(find|replace|focus|read|zoom|cue)/.test(c)) { showCards(false); showCast(false); } // these are about the page
      const inBox = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement;
      const typing = inBox && document.activeElement !== locationBox;
      switch (c) {
        case 'undo': if (typing) document.execCommand('undo'); else cmd.undo(view.state); return true;
        case 'redo': if (typing) document.execCommand('redo'); else cmd.redo(view.state); return true;
        case 'find': openFind(); return true;
        case 'replace': openFind(true); return true;
        case 'focus': focusMode(); return true;
        case 'zoom-in': zoom.bigger(); return true;
        case 'zoom-out': zoom.smaller(); return true;
        case 'zoom-reset': zoom.reset(); return true;
        case 'zoom-fit': zoom.fit(); return true;
        case 'hints': setHints(!settings.hints); return true;
        case 'share': share(); return true;
        case 'export-merge': sendFile(); return true;
        case 'version': if (!practice) saveVersion(versionTools).then(() => view.isDestroyed || cards?.on || view.focus()); return true;
        case 'versions': if (!practice) versionsDialog(versionTools); return true;
        case 'titlepage': titlePage(); return true;
        case 'rename-character': renameCharacter(); return true;
        case 'export-pdf': exportAs('pdf'); return true;
        case 'export-actors': forActors(); return true;
        case 'export-contest': forContest(); return true;
        case 'export-personal': forMe(); return true;
        case 'dual': atOnce(); return true;
        case 'suggest': extras!.suggest(); return true;
        case 'cue-music': cmd.addCue(view, CUES.music); return true;
        case 'cue-sound': cmd.addCue(view, CUES.sound); return true;
        case 'cue-lights': cmd.addCue(view, CUES.lights); return true;
        case 'cue-out': cmd.addCue(view, CUES.out); return true;
        case 'read': voice.button.click(); return true;
        case 'table': voice.tableRead(); return true;
        case 'voices': voice.choose(); return true;
        case 'export-audio': voice.saveAudio(); return true;
        case 'export-copies': forReaders(); return true;
        case 'export-board': if (!practice) exportBoard(); return true;
        case 'print': print(); return true;
        case 'export-fdx': exportAs('fdx'); return true;
        case 'export-fountain': exportAs('fountain'); return true;
      }
      return false;
    },
    flush: async () => { commit(); await saveNow(); await keepPlace(); await keepToday(); },
    close: async () => { commit(); await saveNow(); await keepPlace(); await keepToday(); await side2?.stop(); review?.stop(); document.removeEventListener('keydown', onEsc); removeEventListener('pagehide', leave); extras?.stop(); hints?.stop(); voice.close(); zoom.stop(); pane?.stop(); pics?.stop(); refs?.stop(); cards?.stop(); cast?.stop(); doc.getMap(CARDS).unobserve(onCards); doc.getMap(CAST).unobserve(onCast); doc.getMap(BOARD).unobserveDeep(onBoard); unfollow(); untidy(); doc.off('beforeTransaction', holdCaret); doc.off('afterTransaction', placeCaret); await link?.close(); view.destroy(); awareness.destroy(); doc.destroy(); },
  };
}
