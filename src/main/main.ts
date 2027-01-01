import { randomUUID } from 'node:crypto';
import { app, BrowserWindow, clipboard, Menu, MenuItemConstructorOptions, dialog, ipcMain, nativeImage, nativeTheme, net, protocol, session, shell } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import config from '../../app.config.json';
import type { Format, Place, Settings, Sort } from '../shared/api';
import { block, type Script, upper } from '../shared/script';
import { parseFountain, toFountain } from '../shared/fountain';
import { parseFdx, toFdx } from '../shared/fdx';
import { type PdfExtras, toPdf } from '../shared/pdf';
import { isPictureName, listScenes, picturesIn, readBoard, taggedLines } from '../shared/board';
import { boardSheet, scriptSheets } from '../shared/paper';
import { copyNames } from '../shared/copies';
import { paperToPdf, printPaper, servePaper } from './paper';
import { load } from '../shared/ydoc';
import { isMergeFile, readMergeFile, writeMergeFile } from '../shared/mergefile';
import { type Update, download, pickUpdate, startWindows, swapMac, unpackMac } from './updater';
import { readGoal, readToday } from '../shared/goal';
import { readingPage } from '../shared/reading';
import { shelved } from '../shared/shelf';
import { readHex } from '../shared/colors';
import { type Cut, type Idea, cleanIdeas } from '../shared/drawer';
import { cleanBook } from '../shared/friends';
import { Library, writeSafely } from './library';
import { Voices } from './voices';
import { Words } from './words';

/** False in a build for the public: see scripts/build.mjs. */
declare const TESTS_ALLOWED: boolean;
app.setName(config.name);
// A second copy can run beside the first with its own data: --data-dir=/some/folder
const dirArg = process.argv.find(a => a.startsWith('--data-dir='))?.slice('--data-dir='.length);
app.setPath('userData', dirArg ? path.resolve(dirArg) : path.join(app.getPath('appData'), config.name));

// Used by the tests: run with a window nobody can see, without ever taking the keyboard or mouse from whoever is at the computer.
const background = process.argv.includes('--background');
if (background && process.platform === 'darwin') app.setActivationPolicy('accessory');

const ROOT = path.join(__dirname, '..');
const ORIGIN = 'app://main';
const mac = process.platform === 'darwin';
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

let win: BrowserWindow | null = null;
let library: Library;
let settings: Settings = { theme: 'system', plainMode: true, me: { id: '', name: '' }, hints: true, hidden: false, zoom: 1, accent: '', goal: 0, today: { day: '', rows: 0 }, sort: 'edited', muted: [], learned: [] };
const relays = process.argv.find(a => a.startsWith('--relays='));
const SORTS: Sort[] = ['edited', 'title', 'new', 'long'];
let joins: string[] = [];
const joinsFile = () => path.join(app.getPath('userData'), 'joins.json');
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', (_e, argv, cwd) => { const f = argv.slice(1).find(a => OPENS.test(a)); if (f) offer(path.resolve(cwd, f)); if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(start);
}

async function start() {
  library = new Library(path.join(app.getPath('userData'), 'scripts'));
  try {
    const s = JSON.parse(await fs.readFile(settingsFile(), 'utf8'));
    if (['system', 'light', 'dark'].includes(s.theme)) settings.theme = s.theme;
    if (typeof s.plainMode === 'boolean') settings.plainMode = s.plainMode;
    if (typeof s.hints === 'boolean') settings.hints = s.hints;
    if (typeof s.hidden === 'boolean') settings.hidden = s.hidden;
    settings.accent = readHex(s.accent) ?? ''; settings.goal = readGoal(s.goal); settings.today = readToday(s.today); if (SORTS.includes(s.sort)) settings.sort = s.sort;
    if (s.zoom >= .5 && s.zoom <= 3) settings.zoom = +s.zoom;
    if (Array.isArray(s.learned)) settings.learned = s.learned.map(String);
    if (Array.isArray(s.muted)) settings.muted = s.muted.map(String);
    if (typeof s.me?.id === 'string') settings.me = { id: s.me.id, name: String(s.me.name ?? '') };
  } catch { /* first run */ }
  if (!settings.me.id) { settings.me.id = randomUUID(); await writeSafely(settingsFile(), JSON.stringify(settings, null, 2)); }
  try { joins = JSON.parse(await fs.readFile(joinsFile(), 'utf8')).filter((x: unknown) => typeof x === 'string'); } catch { /* none */ }
  nativeTheme.themeSource = settings.theme;
  protocol.handle('app', async req => {
    const u = new URL(req.url), rel = path.normalize(decodeURIComponent(u.pathname)).replace(/^[/\\]+/, '') || 'index.html';
    if (u.host === 'paper') return servePaper(u, path.join(ROOT, 'dist', 'renderer'));
    const file = path.join(ROOT, 'dist', 'renderer', rel);
    if (u.host !== 'main' || !file.startsWith(path.join(ROOT, 'dist', 'renderer') + path.sep)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  session.defaultSession.setPermissionRequestHandler((_w, _p, done) => done(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.on('will-download', e => e.preventDefault()); // pages here never download anything; files are written by the app itself
  buildMenu();
  openWindow();
  app.on('activate', () => { if (!win) openWindow(); });
}
app.on('window-all-closed', () => { if (!mac) app.quit(); });
app.on('web-contents-created', (_e, wc) => {
  wc.on('will-navigate', e => e.preventDefault()); wc.on('will-frame-navigate', e => { if (!e.isMainFrame) e.preventDefault(); });
  wc.on('will-attach-webview', e => e.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
});

let quitting = false;
app.on('before-quit', () => { quitting = true; });

function openWindow() {
  const w = new BrowserWindow({
    width: 1240, height: 860, minWidth: 760, minHeight: 500, show: false, focusable: !background, title: config.name,
    titleBarStyle: mac ? 'hiddenInset' : 'default', trafficLightPosition: { x: 14, y: 12 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1c1c1e' : '#f1efea',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: true, backgroundThrottling: false,
      additionalArguments: [`--app-name=${encodeURIComponent(config.name)}`, `--app-id=${config.id}`, `--app-version=${app.getVersion()}`, ...(relays ? [relays] : [])] },
  });
  win = w;
  w.setContentProtection(settings.hidden); // before it is first shown
  if (background) { w.setIgnoreMouseEvents(true); w.setOpacity(0); w.webContents.setAudioMuted(true); }
  w.once('ready-to-show', () => (background ? w.showInactive() : w.show()));
  w.loadURL(ORIGIN + '/index.html');
  // Nothing closes until the last words are on disk.
  let flushed = false;
  w.on('close', e => {
    if (flushed || w.webContents.isCrashed()) return;
    e.preventDefault();
    flush(w).then(async ok => {
      if (!ok) {
        const { response } = await dialog.showMessageBox(w, { type: 'warning', message: 'Your latest changes could not be saved.', detail: 'Check that your disk has free space, then try again.', buttons: ['Keep the app open', 'Close anyway'], defaultId: 0, cancelId: 0 });
        if (response === 0) { quitting = false; return; }
      }
      flushed = true;
      w.close();
      if (quitting) app.quit();
    });
  });
  w.on('closed', () => { if (win === w) win = null; });
  w.webContents.on('context-menu', (_e, p) => {
    const items: MenuItemConstructorOptions[] = p.misspelledWord ? [
      ...p.dictionarySuggestions.map(s => ({ label: s, click: () => w.webContents.replaceMisspelling(s) })),
      { label: 'Add to dictionary', click: () => w.webContents.session.addWordToSpellCheckerDictionary(p.misspelledWord) }, { type: 'separator' }] : [];
    if (p.isEditable) items.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { type: 'separator' }, { role: 'selectAll' });
    else if (p.selectionText) items.push({ role: 'copy' });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: w });
  });
}
let flushId = 0;
function flush(w: BrowserWindow): Promise<boolean> {
  return new Promise(done => {
    const id = ++flushId, finish = (ok: boolean) => { clearTimeout(t); ipcMain.off('flushed', on); done(ok); };
    const on = (_e: unknown, got: number, ok: boolean) => { if (got === id) finish(ok); };
    const t = setTimeout(() => finish(false), 8000);
    ipcMain.on('flushed', on);
    w.webContents.send('flush', id);
  });
}

// ---------- what the window may ask for ----------
function handle(name: string, f: (...a: any[]) => unknown) {
  ipcMain.handle(name, (e, ...a) => {
    if (new URL(e.senderFrame?.url ?? 'about:blank').origin !== ORIGIN && !e.senderFrame?.url.startsWith(ORIGIN + '/')) throw new Error('Not allowed');
    return f(...a);
  });
}
handle('list', () => library.list());
handle('create', async (s?: Script) => library.open((await library.add(s?.blocks?.length ? s : { blocks: [block('scene')], titlePage: { title: 'Untitled script' } })).id));
handle('setVoices', (id: string, v: Record<string, string>) => library.setVoices(id, v));
handle('setDismissed', (id: string, keys: string[]) => library.setDismissed(id, keys));
handle('open', (id: string) => library.open(id));
handle('save', (id: string, state: Uint8Array, i: { title: string; pages: number }) => library.save(id, state, i));
handle('rename', (id: string, t: string) => library.rename(id, String(t)));
handle('duplicate', async (id: string) => { await library.duplicate(id); });
handle('trash', (id: string) => library.setTrashed(id, true));
handle('restore', (id: string) => library.setTrashed(id, false));
handle('deleteForever', async (id: string) => {
  const i = await library.info(id);
  const { response } = await dialog.showMessageBox(win!, { type: 'warning', message: `Remove “${i.title}” from ${config.name}?`, detail: `It moves to your computer's ${mac ? 'Trash' : 'Recycle Bin'}, along with its backups.`, buttons: ['Remove', 'Cancel'], defaultId: 1, cancelId: 1 });
  if (response === 0) await shell.trashItem(library.dir(id));
});
handle('backups', (id: string) => library.backups(id));
handle('openBackup', (id: string, d: string) => library.openBackup(id, d));
handle('pictures', (id: string) => library.pictures(id));
handle('picture', (id: string, n: string) => library.picture(id, n));
handle('keepPicture', (id: string, n: string, b: Uint8Array) => library.keepPicture(id, n, b));
handle('convertPicture', async (f: string) => {
  if (!/\.(heic|heif|tiff?)$/i.test(f) || (await fs.stat(f)).size > 100e6) return null;
  const i = await nativeImage.createThumbnailFromPath(f, { width: 1600, height: 1600 }).catch(() => null);
  return i && !i.isEmpty() ? new Uint8Array(i.toPNG()) : null;
});
const real = __dirname.replace(/app\.asar(?=$|[\\/])/, 'app.asar.unpacked'), words = new Words(real);
// Tests can point this at a server on this computer, and nowhere else. The files must still be exactly the right ones.
const voiceFeed = !TESTS_ALLOWED ? undefined : /^--voice-feed=(http:\/\/localhost:\d+)$/.exec(process.argv.find(a => a.startsWith('--voice-feed=')) ?? '')?.[1];
const voices = new Voices(path.join(app.getPath('userData'), 'voices'), real, voiceFeed);
handle('voiceStatus', () => voices.status());
handle('voiceGet', () => voices.get(n => win?.webContents.send('voice-progress', n)));
handle('voiceStop', () => voices.stop());
handle('voiceRemove', () => voices.remove());
handle('voiceSay', (t: string, v: string, s: number) => voices.say(t, v, s));
app.on('will-quit', () => voices.quit());
const audioFiles = new Set<string>();
handle('chooseAudio', async (title: string, kind: string) => {
  const ext = kind === 'wav' ? 'wav' : 'm4a', r = await dialog.showSaveDialog(win!, { title: 'Save as audio', defaultPath: path.join(app.getPath('documents'), `${fileName(String(title))}.${ext}`), filters: [{ name: 'Audio', extensions: [ext] }] });
  if (r.canceled || !r.filePath) return null; audioFiles.add(r.filePath); return r.filePath;
});
handle('writeAudio', async (f: string, b: Uint8Array) => { if (!audioFiles.delete(f)) throw new Error('Not allowed'); await writeSafely(f, b); });
handle('checkWords', (t: string[]) => (Array.isArray(t) ? words.check(t) : []));
handle('setIgnored', (id: string, k: string[]) => library.setIgnored(id, k));
handle('getCuts', (id: string) => library.cuts(id));
handle('setCuts', (id: string, c: Cut[]) => library.setCuts(id, c));
const ideasFile = () => path.join(app.getPath('userData'), 'ideas.json');
handle('getIdeas', async () => { try { return cleanIdeas(JSON.parse(await fs.readFile(ideasFile(), 'utf8'))); } catch { return []; } });
handle('setIdeas', (i: Idea[]) => writeSafely(ideasFile(), JSON.stringify(cleanIdeas(i), null, 2)));
handle('versions', (id: string) => library.versions(id));
handle('saveVersion', (id: string, state: Uint8Array, v: { name: string; pages: number }) => library.saveVersion(id, state, v));
handle('renameVersion', (id: string, v: string, name: string) => library.renameVersion(id, v, name));
handle('deleteVersion', async (id: string, v: string) => {
  const it = (await library.versions(id)).find(x => x.id === v); if (!it) return false;
  const { response } = await dialog.showMessageBox(win!, { type: 'warning', message: `Delete the version “${it.name}”?`, detail: `It moves to your computer's ${mac ? 'Trash' : 'Recycle Bin'}. Your script stays as it is.`, buttons: ['Delete', 'Cancel'], defaultId: 1, cancelId: 1 });
  if (response !== 0) return false; await shell.trashItem(library.versionFile(id, v)); await library.forgetVersion(id, v); return true;
});
handle('olderCopy', (id: string, which: string) => library.olderCopy(id, which));
handle('openOlder', (id: string, which: string) => library.openOlder(id, which));
handle('setPlace', (id: string, p: Place) => library.setPlace(id, p));
handle('shelfScript', (id: string) => { const s = shelved(id); if (!s) throw new Error('That script is not on the shelf.'); return fs.readFile(path.join(ROOT, 'dist', 'shelf', `${s.id}.fountain`), 'utf8'); });
handle('openScriptPage', async (url: string) => { const u = readingPage(url); if (!u) throw new Error('That page cannot be opened from here.'); await shell.openExternal(u); });
handle('getSettings', () => settings);
handle('setSettings', async (s: Partial<Settings>) => {
  if (s.theme && ['system', 'light', 'dark'].includes(s.theme)) nativeTheme.themeSource = settings.theme = s.theme;
  if (typeof s.plainMode === 'boolean') settings.plainMode = s.plainMode;
  if (typeof s.hints === 'boolean') settings.hints = s.hints;
  if (typeof s.hidden === 'boolean') { settings.hidden = s.hidden; win?.setContentProtection(s.hidden); buildMenu(); }
  if (s.goal !== undefined) settings.goal = readGoal(s.goal);
  if (s.today) settings.today = readToday(s.today);
  if (s.sort && SORTS.includes(s.sort)) settings.sort = s.sort;
  if (typeof s.accent === 'string') settings.accent = readHex(s.accent) ?? '';
  if (typeof s.zoom === 'number' && s.zoom >= .5 && s.zoom <= 3) settings.zoom = s.zoom;
  if (Array.isArray(s.learned)) settings.learned = s.learned.map(String).slice(0, 500);
  if (Array.isArray(s.muted)) settings.muted = s.muted.map(String).slice(0, 50);
  if (typeof s.me?.name === 'string') settings.me.name = s.me.name.trim().slice(0, 40);
  await writeSafely(settingsFile(), JSON.stringify(settings, null, 2));
  return settings;
});
handle('importFile', async () => {
  const r = await dialog.showOpenDialog(win!, { title: 'Import a script', properties: ['openFile'], filters: [{ name: 'Scripts', extensions: [config.fileExtension, 'fountain', 'fdx', 'txt', 'spmd'] }] });
  return r.canceled || !r.filePaths[0] ? null : importPath(r.filePaths[0]);
});
async function importPath(f: string) {
  if ((await fs.stat(f)).size > (f.endsWith('.' + config.fileExtension) ? 400e6 : 20e6)) throw new Error('That file is too big to be a script.');
  const bytes = new Uint8Array(await fs.readFile(f));
  if (isMergeFile(bytes)) { const { state, pictures } = readMergeFile(bytes); return { info: await library.receive(state, undefined, pictures), skipped: 0, merged: state }; }
  if (f.endsWith('.' + config.fileExtension)) throw new Error('This script file is damaged. Ask for it to be sent again.');
  const text = new TextDecoder().decode(bytes);
  const s = /\.fdx$/i.test(f) || /^\uFEFF?\s*<\?xml/.test(text) ? parseFdx(text) : parseFountain(text);
  if (!s.blocks.length) throw new Error('No script text was found in that file.');
  s.titlePage.title = s.titlePage.title.replace(/\s*\n\s*/g, ' ') || path.basename(f).replace(/\.[^.]+$/, '');
  return { info: await library.add(s), skipped: s.skipped };
}
// Script files opened from the desktop: a double-click, or a drop on the app's icon.
let waitingFile: string | null = null;
const OPENS = new RegExp(`\\.(${config.fileExtension}|fdx|fountain)$`, 'i');
const offer = (f: string | undefined) => { if (!f || !OPENS.test(f)) return; waitingFile = path.resolve(f); if (win) win.webContents.send('menu', 'open-file'); else if (app.isReady()) openWindow(); };
app.on('open-file', (e, f) => { e.preventDefault(); offer(f); });
offer(process.argv.slice(1).find(a => OPENS.test(a)));
handle('takeFile', async () => { const f = waitingFile; waitingFile = null; return f ? importPath(f) : null; });
const fileName = (t: string) => (t || 'Untitled script').replace(/[\\/:*?"<>|\x00-\x1f]/g, '').replace(/^\.+/, '').trim().slice(0, 100).replace(/[. ]+$/, '').replace(/^(con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i, '$1 script') || 'Script'; // Windows refuses some names
handle('exportMergeFile', async (title: string, doc: string, state: Uint8Array, id: string) => {
  const r = await dialog.showSaveDialog(win!, { title: 'Save a script file for your co-writer', defaultPath: path.join(app.getPath('documents'), `${fileName(title)}.${config.fileExtension}`), filters: [{ name: `${config.name} script`, extensions: [config.fileExtension] }] });
  if (r.canceled || !r.filePath) return null;
  const pictures = (await Promise.all(picturesIn(load(state)).map(n => library.picture(id, n)))).filter(b => b !== null);
  await writeSafely(r.filePath, writeMergeFile({ doc, state, pictures }));
  return r.filePath;
});
handle('setCode', (id: string, code: string | null) => library.setCode(id, code));
const friendsFile = () => path.join(app.getPath('userData'), 'friends.json');
handle('getFriends', async () => { try { return cleanBook(JSON.parse(await fs.readFile(friendsFile(), 'utf8'))); } catch { return cleanBook({}); } });
let savingFriends: Promise<unknown> = Promise.resolve();
handle('setFriends', (b: unknown) => (savingFriends = savingFriends.catch(() => {}).then(() => writeSafely(friendsFile(), JSON.stringify(cleanBook(b), null, 2)))));
handle('joins', () => joins);
const setJoin = async (code: string, on: boolean) => { joins = [...joins.filter(c => c !== code), ...(on ? [code] : [])]; await writeSafely(joinsFile(), JSON.stringify(joins)); };
handle('setJoin', setJoin);
handle('finishJoin', async (code: string, state: Uint8Array) => { const i = await library.receive(state, code); await setJoin(code, false); return library.open(i.id); });
// ---------- updates ----------
// Tests can point this at a server on this computer, and nowhere else.
const feed = !TESTS_ALLOWED ? undefined : /^--update-feed=(http:\/\/localhost:\d+)$/.exec(process.argv.find(a => a.startsWith('--update-feed=')) ?? '')?.[1];
const RELEASES = `https://github.com/${config.repo}/releases`;
let update: Update | null = null, updating = false;
handle('checkUpdate', async () => {
  if (!feed && !app.isPackaged) return null;
  const r = await fetch(feed ? `${feed}/latest` : `https://api.github.com/repos/${config.repo}/releases/latest`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'desktop-app' }, signal: AbortSignal.timeout(10000) }).catch(() => null);
  if (!r?.ok) throw new Error('Could not check for updates. Try again when you are online.');
  update = pickUpdate(await r.json(), app.getVersion(), { name: config.name, platform: process.platform, arch: process.arch, from: feed ? `${feed}/download` : `${RELEASES}/download` });
  return update && { version: update.version };
});
handle('openUpdatePage', () => shell.openExternal(`${RELEASES}/latest`));
handle('installUpdate', async () => {
  if (!update || !win || updating) return false;
  const u = update, w = win, bundle = /^(.*?\.app)\/Contents\/MacOS\//.exec(process.execPath)?.[1];
  if (!u.file || (mac && !app.isPackaged)) { await shell.openExternal(`${RELEASES}/latest`); throw new Error('This version has to be installed by hand. Its page is open in your browser.'); }
  updating = true;
  const dir = await fs.mkdtemp(path.join(app.getPath('temp'), 'update-'));
  try {
    let last = -1;
    const file = await download(u.file, dir, n => { if (n !== last) { last = n; w.webContents.send('update-progress', n); } });
    let fresh = '';
    if (mac) {
      fresh = await unpackMac(file, dir, config.name, config.id, u.version);
      // Opened straight from the disk image, or somewhere this account cannot change
      const can = bundle && !bundle.startsWith('/Volumes/') && !bundle.includes('/AppTranslocation/') && await fs.access(path.dirname(bundle), 2).then(() => true, () => false);
      if (!can) throw new Error(`Move ${config.name} into your Applications folder first, then update.`);
    }
    if (!(await flush(w))) throw new Error('Your latest changes could not be saved, so the update was stopped.');
    if (mac) swapMac(fresh, bundle!, dir, process.argv.slice(1).filter(a => a.startsWith('--data-dir=')));
    else await startWindows(file).catch(async () => { if (await shell.openPath(file)) throw new Error('The setup file could not be opened.'); });
    setTimeout(() => app.quit(), 300);
    return true;
  } catch (e) { updating = false; await fs.rm(dir, { recursive: true, force: true }).catch(() => {}); throw e; }
});
handle('copy', (t: string) => clipboard.writeText(String(t)));
let fonts: Promise<Uint8Array[]> | null = null;
async function makePdf(s: Script, extras: PdfExtras) {
  fonts ??= Promise.all(['Regular', 'Bold', 'Italic', 'BoldItalic'].map(async n => new Uint8Array(await fs.readFile(path.join(ROOT, 'dist', 'renderer', 'fonts', `CourierPrime-${n}.ttf`)))));
  const [regular, bold, italic, boldItalic] = await fonts; return toPdf(s, { regular, bold, italic, boldItalic }, config.name, extras);
}
handle('exportCopies', async (s: Script, given: string[]) => {
  const names = copyNames(Array.isArray(given) ? given.join('\n') : ''), title = fileName(s.titlePage.title), file = (n: string) => `${title} (copy for ${fileName(n)})`; if (!names.length) return null;
  const files: [string, string][] = []; let to = '';
  if (names.length === 1) {
    const r = await dialog.showSaveDialog(win!, { title: 'Export PDF', defaultPath: path.join(app.getPath('documents'), `${file(names[0])}.pdf`), filters: [{ name: 'PDF', extensions: ['pdf'] }] }); if (r.canceled || !r.filePath) return null; files.push([names[0], to = r.filePath]);
  } else {
    const r = await dialog.showOpenDialog(win!, { title: `Where should the ${names.length} PDFs go?`, buttonLabel: 'Save here', defaultPath: app.getPath('documents'), properties: ['openDirectory', 'createDirectory'] }); if (r.canceled || !r.filePaths[0]) return null; to = r.filePaths[0];
    const taken = new Set((await fs.readdir(to)).map(f => f.toLowerCase())); // never write over a file that is already there
    for (const n of names) { let f = `${file(n)}.pdf`; for (let k = 2; taken.has(f.toLowerCase()); k++) f = `${file(n)} ${k}.pdf`; taken.add(f.toLowerCase()); files.push([n, path.join(to, f)]); }
  }
  const missing = new Set<string>(); for (const [n, f] of files) { const pdf = await makePdf(s, { copyFor: n }); pdf.missing.forEach(c => missing.add(c)); await writeSafely(f, pdf.bytes); }
  return { path: to, count: files.length, missing: [...missing] };
});
handle('printScript', (s: Script) => printPaper(scriptSheets(s)));
handle('exportBoard', async (title: string, state: Uint8Array, id: string) => {
  const doc = load(state), items = readBoard(doc); if (!items.length) throw new Error('The Board is empty.');
  const r = await dialog.showSaveDialog(win!, { title: 'Export Board', defaultPath: path.join(app.getPath('documents'), `${fileName(title)} (board).pdf`), filters: [{ name: 'PDF', extensions: ['pdf'] }] }); if (r.canceled || !r.filePath) return null;
  const pics = new Map<string, Uint8Array>(); for (const n of new Set(items.flatMap(i => i.pic ?? []))) { const b = isPictureName(n) ? await library.picture(id, n) : null; if (b) pics.set(n, b); }
  const scenes = new Map(listScenes(doc).map((x, n) => [x.line, `${n + 1}  ${upper(x.text) || 'New scene'}`])), tags = new Map([...taggedLines(doc)].map(([k, line]) => [k, scenes.get(line) ?? '']));
  await writeSafely(r.filePath, await paperToPdf(boardSheet(String(title || 'Untitled script').slice(0, 200), items.filter(i => i.kind === 'note' || pics.has(i.pic!)), tags), pics)); return r.filePath;
});
handle('exportFile', async (s: Script, format: Format, extras: PdfExtras = {}) => {
  const kind = { pdf: 'PDF', fountain: 'Fountain', fdx: 'Final Draft' }[format];
  if (!kind) throw new Error('Unknown format');
  const name = fileName(s.titlePage.title);
  const r = await dialog.showSaveDialog(win!, { title: `Export ${kind}`, defaultPath: path.join(app.getPath('documents'), `${name}${extras.label ? ` (${extras.label})` : ''}.${format}`), filters: [{ name: kind, extensions: [format] }] });
  if (r.canceled || !r.filePath) return null;
  let missing: string[] = [], notePages = 0;
  if (format === 'pdf') {
    const pdf = await makePdf(s, extras);
    missing = pdf.missing; notePages = pdf.notePages;
    await writeSafely(r.filePath, pdf.bytes);
  } else await writeSafely(r.filePath, format === 'fdx' ? toFdx(s) : toFountain(s));
  return { path: r.filePath, missing, notePages };
});

// ---------- menu ----------
function buildMenu() {
  const send = (cmd: string) => () => win?.webContents.send('menu', cmd);
  const item = (label: string, cmd: string, accelerator?: string): MenuItemConstructorOptions => ({ label, accelerator, click: send(cmd) });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' } as MenuItemConstructorOptions] : []),
    { label: 'File', submenu: [
      item('New Script', 'new', 'CmdOrCtrl+N'), item('New from a Story Shape…', 'start'), item('My Scripts', 'home', 'CmdOrCtrl+Shift+H'), item('Import…', 'import', 'CmdOrCtrl+O'), { type: 'separator' },
      item('Share…', 'share'), item('Join a Script…', 'join'), item('Friends…', 'friends', 'CmdOrCtrl+Shift+F'), item('Save Script File for Co-writer…', 'export-merge'), { type: 'separator' },
      item('Title Page…', 'titlepage'), item('Save a Version…', 'version', 'CmdOrCtrl+Shift+S'), item('Versions…', 'versions'), { type: 'separator' }, item('Export PDF…', 'export-pdf', 'CmdOrCtrl+E'), item('Export PDF for Actors…', 'export-actors'), item('Export PDF for a Contest…', 'export-contest'), item('Export PDF with My Notes…', 'export-personal'), item('Export PDF with a Name on Each Copy…', 'export-copies'), item('Export Board as PDF…', 'export-board'), item('Save as Audio…', 'export-audio'), item('Export Fountain…', 'export-fountain'), item('Export Final Draft…', 'export-fdx'), { type: 'separator' }, item('Print…', 'print', 'CmdOrCtrl+P'),
      { type: 'separator' }, mac ? { role: 'close' } : { role: 'quit' }] },
    { label: 'Edit', submenu: [
      item('Undo', 'undo', 'CmdOrCtrl+Z'), item('Redo', 'redo', mac ? 'Cmd+Shift+Z' : 'Ctrl+Y'), { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'pasteAndMatchStyle' }, { role: 'selectAll' },
      { type: 'separator' }, item('Find…', 'find', 'CmdOrCtrl+F'), item('Find and Replace…', 'replace', 'CmdOrCtrl+Alt+F'), item('Read Aloud', 'read', 'CmdOrCtrl+Shift+R'), item('Table Read…', 'table', 'CmdOrCtrl+Shift+T'), item('Voices…', 'voices'), item('Rename Character…', 'rename-character'), item('Save an Idea…', 'idea', 'CmdOrCtrl+Shift+I'), { type: 'separator' }, item('Suggest a Change…', 'suggest', 'CmdOrCtrl+Shift+E'), item('Two People at Once', 'dual', 'CmdOrCtrl+Shift+U'), item('Add Music Cue', 'cue-music'), item('Add Sound Cue', 'cue-sound'), item('Add Lighting Cue', 'cue-lights'), item('Add End of Music', 'cue-out')] },
    { label: 'View', submenu: [item('Switch Between Script and Learn', 'switch', 'CmdOrCtrl+L'), item('Show or Hide Board', 'board', 'CmdOrCtrl+Shift+B'), item('Read Film Scripts', 'scripts'), item('Scene Cards', 'cards', 'CmdOrCtrl+Shift+K'), item('Story Map', 'map', 'CmdOrCtrl+Shift+M'), item('Characters', 'cast', 'CmdOrCtrl+Shift+P'), item('Ideas and Cuts', 'drawer', 'CmdOrCtrl+Shift+J'), item('Review', 'review', 'CmdOrCtrl+Shift+G'), item('Focus Mode', 'focus', 'CmdOrCtrl+Shift+D'), item('Daily Goal…', 'goal'), item('Show or Hide Hints', 'hints'), item('Colors…', 'colors'), { label: 'Hide from Screenshots and Screen Sharing', type: 'checkbox', checked: settings.hidden, click: send('hidden') }, { type: 'separator' }, item('Bigger Page', 'zoom-in', 'CmdOrCtrl+Plus'), { ...item('Bigger Page', 'zoom-in', 'CmdOrCtrl+='), visible: false, acceleratorWorksWhenHidden: true }, item('Smaller Page', 'zoom-out', 'CmdOrCtrl+-'), item('Page at 100%', 'zoom-reset', 'CmdOrCtrl+0'), item('Fit Page to Window', 'zoom-fit', 'CmdOrCtrl+9'),
      { label: 'Size of Everything', submenu: [{ role: 'zoomIn', label: 'Bigger', accelerator: 'CmdOrCtrl+Alt+=' }, { role: 'zoomOut', label: 'Smaller', accelerator: 'CmdOrCtrl+Alt+-' }, { role: 'resetZoom', label: 'Normal', accelerator: 'CmdOrCtrl+Alt+0' }] }, { type: 'separator' }, { role: 'togglefullscreen' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' } as MenuItemConstructorOptions])] },
    { role: 'windowMenu' },
    { role: 'help', submenu: [item('What’s Where', 'where'), item('Keyboard Shortcuts', 'shortcuts', 'CmdOrCtrl+/'), item('Check for Updates…', 'update')] },
  ]));
}
