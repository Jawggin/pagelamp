// Drives the real app. Each scenario gets its own copy with its own data folder.
//   npm run e2e            all scenarios
//   npm run e2e -- typing  just one
import { _electron } from 'playwright-core';
import assert from 'node:assert/strict';
import { createReadStream, mkdtempSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import path from 'node:path';
import { build } from 'esbuild';
import { startRelay } from './relay.mjs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const OUT = path.resolve('test-output'); mkdirSync(OUT, { recursive: true });
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const END = process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End';
const eq = assert.deepEqual;

const opened = new Map();
// The windows cannot be seen, so none may be left behind, however this ends.
const running = new Set(), tidyUp = () => { for (const c of running) try { c.kill('SIGKILL'); } catch { /* already gone */ } };
process.on('exit', tidyUp); for (const k of ['SIGALRM', 'SIGTERM', 'SIGINT', 'SIGHUP']) process.on(k, () => { console.log(`stopped early by ${k}`); process.exit(1); });
async function launch(dir, relay, extra = []) {
  const app = await _electron.launch({ ...(process.env.APP && { executablePath: process.env.APP }), args: [...(process.env.APP ? [] : ['.']), `--data-dir=${dir}`, '--background', ...extra, ...(relay ? [`--relays=${relay}`] : [])], colorScheme: 'no-override' });
  running.add(app.process()); app.process().once('exit', () => running.delete(app.process()));
  const p = await app.firstWindow();
  const errors = [];
  p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  // The page behaves as if its window were in front, though it never is: someone may be using this computer.
  await (await app.context().newCDPSession(p)).send('Emulation.setFocusEmulationEnabled', { enabled: true });
  // If a test fails, this shows which keys and focus changes really reached the window.
  await p.evaluate(() => { const got = window.got = [], nm = e => e?.tagName === 'BUTTON' ? `[${(e.textContent || e.ariaLabel || '').slice(0, 16)}]` : e?.className?.toString().slice(0, 18) || e?.tagName || 'window', add = s => { got.push(Math.round(performance.now()) + ' ' + s); if (got.length > 400) got.shift(); };
    addEventListener('keydown', e => add(`key ${e.key}${e.isTrusted ? '' : ' (fake)'}`), true); addEventListener('beforeinput', e => add(`${e.inputType}:${e.data}`), true); addEventListener('mousedown', e => add('mouse ' + nm(e.target)), true);
    addEventListener('focusin', e => add('in ' + nm(e.target)), true); addEventListener('focusout', e => add('out ' + nm(e.target)), true); for (const k of ['blur', 'focus']) addEventListener(k, e => { if (e.target === window) add('window ' + k); }); });
  opened.set(dir, [...(opened.get(dir) ?? []), p]);
  p.setDefaultTimeout(8000);
  await p.waitForSelector('.home, .script');
  const t = {
    app, p, errors,
    type: s => p.keyboard.type(s), press: async (...k) => { for (const x of k) await p.keyboard.press(x); },
    lines: () => p.evaluate(() => [...document.querySelectorAll('.script > p')].map(e => { const c = e.cloneNode(true); c.querySelectorAll('.gap,.cursor').forEach(g => g.remove()); return [e.dataset.el, c.textContent]; })),
    on: () => p.evaluate(() => document.querySelector('.el.on')?.textContent),
    ghost: () => p.evaluate(() => document.querySelector('[data-ghost]')?.dataset.ghost ?? null),
    count: () => p.textContent('.count'),
    fresh: async () => { await p.click('header .primary, .welcome .primary'); await p.waitForSelector('.script'); },
    saved: () => p.waitForFunction(() => document.querySelector('.status').textContent === 'Saved'),
    /** Resolves once the window has had the command, not just once it was sent. */
    menu: async c => { const n = await p.evaluate(() => { if (window.menus === undefined) { window.menus = 0; window.api.onMenu(() => { window.menus++; }); } return window.menus; }); await app.evaluate(({ BrowserWindow }, c) => BrowserWindow.getAllWindows()[0].webContents.send('menu', c), c); await p.waitForFunction(n => window.menus > n, n); },
    saveTo: f => app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: f }); }, f),
    openFrom: f => app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, f),
    clip: s => app.evaluate(({ clipboard }, s) => clipboard.writeText(s), s),
    exported: async (cmd, f) => { rmSync(f, { force: true }); await p.evaluate(() => document.querySelector('.toast')?.remove()); await t.saveTo(f); await t.menu(cmd); await p.waitForSelector('.toast'); assert(existsSync(f), 'export file missing'); return readFileSync(f); },
    shot: n => p.screenshot({ path: path.join(OUT, n + '.png') }),
  };
  return t;
}
async function pdfText(bytes) {
  const pdf = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise, out = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const rows = new Map();
    for (const it of (await (await pdf.getPage(i)).getTextContent()).items) if (it.str.trim()) { const y = Math.round(it.transform[5]); rows.set(y, [...(rows.get(y) ?? []), [it.transform[4], it.str]]); }
    out.push([...rows].sort((a, b) => b[0] - a[0]).map(r => r[1].sort((a, b) => a[0] - b[0]).map(x => x[1]).join('')));
  }
  return out;
}
/** What the browser actually draws: every visual row with its page and line position. */
const drawn = p => p.evaluate(() => {
  const root = document.querySelector('.script'), top = root.getBoundingClientRect().top + 96, rows = [];
  const PAGE = 1056 + 28;
  const add = (r, text, cls) => { const y = r.top + r.height / 2 - top, page = Math.floor((y + 96) / PAGE); rows.push({ page, row: Math.floor((y - page * PAGE) / 16), text, cls }); };
  for (const el of root.children) {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let cur = null;
    for (let n; (n = walk.nextNode()); ) {
      const g = n.parentElement.closest('.gap');
      if (g) { if (n.parentElement.className === 'gap-text') { add(n.parentElement.getBoundingClientRect(), n.textContent, 'extra'); cur = null; } continue; }
      for (let i = 0; i < n.length; i++) {
        if (n.data[i] === '\n' || n.data[i] === ' ') { if (cur && n.data[i] === ' ') cur.text += ' '; continue; }
        const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1);
        const b = r.getBoundingClientRect();
        if (cur && Math.abs(b.top - cur.top) < 4) cur.text += n.data[i];
        else { cur = { top: b.top, text: n.data[i] }; rows.push(cur); const y = b.top + b.height / 2 - top; cur.page = Math.floor((y + 96) / PAGE); cur.row = Math.floor((y - cur.page * PAGE) / 16); cur.caps = getComputedStyle(el).textTransform === 'uppercase'; }
      }
    }
  }
  return rows.map(r => ({ page: r.page, row: r.row, text: (r.caps ? r.text.toUpperCase() : r.text).trim() })).sort((a, b) => a.page - b.page || a.row - b.row);
});

const until = async (f, what, ms = 15000) => { const t = Date.now(); let last; for (;;) { try { last = await f(); if (last) return; } catch (e) { last = e; } if (Date.now() - t > ms) throw new Error(`waited for ${what}; last: ${last}`); await new Promise(r => setTimeout(r, 60)); } };
const same = async (a, b, what) => { try { await until(async () => JSON.stringify(await a.lines()) === JSON.stringify(await b.lines()), what); } catch (e) { eq(await a.lines(), await b.lines(), what); throw e; } };
const link = t => t.p.textContent('.share-button');
const start = async (t, name) => { await t.menu('share'); await t.p.waitForSelector('.share'); await t.p.fill('.share [aria-label="Your name"]', name); await t.press('Enter'); await t.p.waitForSelector('.code'); const c = await t.p.textContent('.code'); await t.p.click('.share >> text=Done'); return c; };
const join = async (t, code, name) => { await t.p.click('text=Join a script'); await t.p.waitForSelector('dialog'); await t.p.fill('[aria-label=Code]', code); await t.p.fill('dialog [aria-label="Your name"]', name); await t.press('Enter'); };
const click = (t, n) => t.p.locator('.script > p').nth(n).click();
/** Ana with a short shared script, and Ben's empty copy of the app. */
async function two(dir, relay) {
  const [a, b] = await Promise.all(['a', 'b'].map(n => launch(path.join(dir, n), relay.url)));
  await a.fresh();
  for (const l of ['int. attic night', 'Dust hangs in the light.', 'ana: Did you hear that?', 'ben: No.']) { await a.type(l); await a.press('Enter'); }
  await a.press('Enter'); await a.type('Something moves.');
  return [a, b, await start(a, 'Ana')];
}
const finish = async (relay, ...ts) => { for (const t of ts) eq(t.errors.filter(e => !/ERR_|WebSocket/.test(e)), []); await Promise.all(ts.map(t => t.app.close())); relay.close(); };

const headings = t => t.p.locator('.scenes button').allTextContents();
const drag = async (t, from, to, below) => { await t.p.evaluate(() => Promise.allSettled([...document.querySelectorAll('.scenes li')].flatMap(e => e.getAnimations()).map(a => a.finished))); const li = t.p.locator('.scenes li'), b = await li.nth(to).boundingBox(); await li.nth(from).dragTo(li.nth(to), { targetPosition: { x: 40, y: below ? b.height - 3 : 3 } }); };
const addFriend = async (t, name, paste) => { const { p } = t; await p.click('.friends-button'); await p.click('dialog.friends >> text=Add a friend'); await p.waitForSelector('dialog'); if (await p.locator('dialog [aria-label="What should friends call you?"]').count()) { await p.fill('dialog input', name); await t.press('Enter'); } await p.waitForSelector('.add-friend'); const code = await p.textContent('.add-friend .code'); if (paste) await p.fill('[aria-label="Friend\'s code"]', paste); else await p.click('.add-friend >> text=Copy'); await p.click('.add-friend .primary'); await p.waitForSelector('dialog.friends'); return code; };
const pals = t => t.p.locator('.friend .friend-who').allTextContents();
const scenarios = {
  async hidden(dir) {
    let t = await launch(dir), { p } = t; const on = () => t.app.evaluate(({ BrowserWindow, Menu }) => { const find = m => m.items.flatMap(i => [i, ...(i.submenu ? find(i.submenu) : [])]); return [BrowserWindow.getAllWindows()[0].isContentProtected(), find(Menu.getApplicationMenu()).find(i => /Screenshots/.test(i.label)).checked]; });
    eq(await on(), [false, false]); await t.fresh(); await p.click('[aria-label=More]'); await p.click('.menu >> text=Hide from screenshots'); await until(async () => (await on()).every(Boolean), 'on'); assert.match(await p.textContent('.toast'), /not a guarantee/); await t.saved(); await t.app.close();
    t = await launch(dir); p = t.p; eq(await on(), [true, true]); await t.menu('hidden'); await until(async () => !(await on()).some(Boolean), 'off again'); eq(t.errors, []); await t.app.close();
  },

  async zoom(dir) {
    let t = await launch(dir), { p } = t; await t.fresh(); const now = () => p.textContent('.zoom-now');
    await t.type('int. cellar'); await t.press('Enter'); for (let i = 0; i < 9; i++) { await t.type('She counts the jars on the shelf — one more than there was yesterday, “surely”. '.repeat(7)); await t.press('Enter'); } await t.type('ana: Who did this?'); await t.press('Enter'); await p.waitForTimeout(450);
    // Every line and page break, every dot and the page itself, measured in page sizes rather than screen ones
    const look = () => p.evaluate(() => { const s = document.querySelector('.sheet'), b = s.getBoundingClientRect(), z = b.width / 816, at = r => [Math.round((r.left - b.left) / z), Math.round((r.top - b.top) / z)], out = []; for (const e of document.querySelectorAll('.script > p')) { const g = document.createRange(); g.selectNodeContents(e); out.push([...new Set([...g.getClientRects()].map(r => at(r)[1]))]); } return { rows: out, dots: [...document.querySelectorAll('.hint')].map(e => at(e.getBoundingClientRect())), count: document.querySelector('.count').textContent, tall: s.offsetHeight }; });
    const close = (a, b) => JSON.stringify(a.rows.map(r => r.length)) === JSON.stringify(b.rows.map(r => r.length)) && a.count === b.count && a.tall === b.tall && a.rows.flat().every((y, i) => Math.abs(y - b.rows.flat()[i]) <= 1) && a.dots.every((d, i) => Math.abs(d[0] - b.dots[i][0]) <= 1 && Math.abs(d[1] - b.dots[i][1]) <= 1);
    await click(t, 1); await t.press(END); await p.waitForTimeout(450); const plain = await look(); assert(plain.dots.length > 1 && !plain.count.startsWith('1 page')); eq(await now(), '100%');
    for (const [c, want] of [['zoom-in', '110%'], ['zoom-in', '125%'], ['zoom-in', '150%'], ['zoom-in', '175%'], ['zoom-in', '200%'], ['zoom-reset', '100%'], ['zoom-out', '90%'], ['zoom-out', '75%'], ['zoom-out', '50%'], ['zoom-out', '50%']]) { await t.menu(c); await until(async () => (await now()) === want, want); await click(t, 1); await t.press(END); await p.waitForTimeout(350); const x = await look(); if (!close(plain, x)) eq(x, plain, want); }
    // The whole page can be reached, and nothing extra, at any size
    await t.menu('zoom-reset'); await p.click('.zoom >> text=+'); await p.click('.zoom >> text=+'); await p.click('.zoom-now'); await p.click('.menu >> text=200%'); eq(await now(), '200%');
    eq(await p.evaluate(() => { const s = document.querySelector('.scroller'); s.scrollTop = 1e9; s.scrollLeft = 1e9; const a = s.getBoundingClientRect(), b = document.querySelector('.sheet').getBoundingClientRect(); return [b.bottom <= a.bottom && b.bottom > a.bottom - 130, b.right <= a.right]; }), [true, true]);
    // Typing, clicking and the name list still land in the right place
    await p.locator('.script > p').last().click(); await t.press(END); await t.type('ben: No.'); await t.press('Enter', 'Enter'); await t.type('int. cel'); await p.waitForSelector('.suggest:not([hidden])');
    eq(await p.evaluate(() => { const a = document.querySelector('.suggest').getBoundingClientRect(), b = [...document.querySelectorAll('.script > p')].at(-1).getBoundingClientRect(); return Math.abs(a.left - b.left) < 12 && a.top >= b.top && a.top - b.bottom < 20; }), true); await t.shot('zoom-200'); await t.press('Tab');
    // Pinching keeps the spot under the pointer still
    await t.menu('zoom-reset'); await p.waitForTimeout(100); const moved = await p.evaluate(() => { const s = document.querySelector('.scroller'), r = s.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + 200; s.scrollTop = 500; const spot = () => { const b = document.querySelector('.sheet').getBoundingClientRect(), z = b.width / 816; return (y - b.top) / z; }, was = spot(); for (let i = 0; i < 20; i++) s.dispatchEvent(new WheelEvent('wheel', { deltaY: -2, ctrlKey: true, clientX: x, clientY: y, cancelable: true, bubbles: true })); return [Math.abs(spot() - was), document.querySelector('.zoom-now').textContent]; }); assert(moved[0] < 4, `moved ${moved[0]}`); eq(moved[1], '149%');
    await t.menu('zoom-fit'); await p.waitForTimeout(500); eq(await p.evaluate(() => { const s = document.querySelector('.scroller'); return s.scrollWidth <= s.clientWidth; }), true); const kept = await now(); await t.shot('zoom-fit');
    await t.saved(); eq(t.errors, []); await t.app.close(); t = await launch(dir); p = t.p; await p.locator('.home button:has-text("Untitled"), .home li button, .card').first().click(); await p.waitForSelector('.script'); eq(await p.textContent('.zoom-now'), kept); await t.app.close();
  },

  async board(dir) {
    let t = await launch(dir), { p } = t; eq(await p.isDisabled('.tabs >> text=Board'), true); await t.fresh(); await t.type('int. harbor night'); await t.press('Enter'); await t.type('Fog.');
    const tab = n => p.click(`.tabs >> text=${n}`), cmd = async c => { await t.menu(c); await p.waitForTimeout(80); }, undo = () => cmd('undo'), boxes = () => p.evaluate(() => [...document.querySelectorAll('.board-item')].map(e => [e.className.includes('note') ? 'note' : 'picture', e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight]));
    const loaded = n => until(() => p.evaluate(n => { const i = [...document.querySelectorAll('.board-picture img')]; return i.length === n && i.every(x => x.complete && x.naturalWidth > 0); }, n), `${n} pictures showing`);
    await tab('Board'); eq(await p.isVisible('.board-empty'), true); await t.shot('board-empty');
    // A big photo, a small see-through PNG, and something that is not a picture
    const [wide, tall] = await p.evaluate(async () => { const make = async (w, h, a, b, type) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), f = g.createLinearGradient(0, 0, w, h); f.addColorStop(0, a); f.addColorStop(1, b); g.fillStyle = f; g.fillRect(0, 0, w, h); return c.toDataURL(type).split(',')[1]; }; return [await make(3200, 1800, '#1d3557', '#e9c46a', 'image/jpeg'), await make(300, 500, '#264653', '#e76f51', 'image/png')]; });
    const files = [{ name: 'harbor.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(wide, 'base64') }, { name: 'coat.png', mimeType: 'image/png', buffer: Buffer.from(tall, 'base64') }];
    await p.setInputFiles('.board input[type=file]', files); await loaded(2); eq(await p.isVisible('.board-empty'), false);
    const two = await boxes(); eq(two[0].slice(3), [280, 158]); assert(two[0][1] + two[0][3] <= two[1][1] || two[0][2] + two[0][4] <= two[1][2], 'they overlap');
    const shelf = () => { const s = path.join(dir, 'scripts'), id = readdirSync(s)[0]; return readdirSync(path.join(s, id, 'pictures')).map(f => readFileSync(path.join(s, id, 'pictures', f))); };
    assert(shelf().every(b => b.length < 1e6 && b.subarray(8, 12).toString() === 'WEBP')); eq(await p.evaluate(() => Math.max(...[...document.querySelectorAll('.board-picture img')].map(i => i.naturalWidth))), 1600);
    await p.setInputFiles('.board input[type=file]', [{ name: 'notes.pdf', mimeType: 'image/png', buffer: Buffer.from('not a picture') }]); await p.waitForSelector('.toast.bad'); assert.match(await p.textContent('.toast'), /not a picture/); eq((await boxes()).length, 2);
    // An iPhone photo, which only the system can open
    if (process.platform === 'darwin') { const j = path.join(dir, 'a.jpg'), q = path.join(dir, 'phone.heic'); writeFileSync(j, files[0].buffer); execFileSync('sips', ['-s', 'format', 'heic', j, '--out', q], { stdio: 'ignore' }); await p.setInputFiles('.board input[type=file]', q); await loaded(3); await undo(); eq(await boxes(), two); }
    // Drag, resize, undo. A picture keeps its shape.
    const pull = async (sel, dx, dy) => { const b = await p.locator(sel).boundingBox(); await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await p.mouse.down(); await p.mouse.move(b.x + b.width / 2 + dx / 2, b.y + b.height / 2 + dy / 2); await p.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy); await p.mouse.up(); };
    const first = '.board-item >> nth=0'; await pull(first, 120, 200); let b = (await boxes())[0]; eq(b.slice(1, 3), [two[0][1] + 120, two[0][2] + 200]); await pull(`${first} >> .board-grip`, 140, 79); b = (await boxes())[0]; eq(b.slice(3), [420, 237]);
    await undo(); eq((await boxes())[0].slice(3), [280, 158]); await undo(); eq(await boxes(), two); await cmd('redo'); eq((await boxes())[0].slice(1, 3), [two[0][1] + 120, two[0][2] + 200]);
    // Notes: typed, moved with the keyboard, edited again
    await p.click('.board .bar >> text=Add note'); await t.type('Cold blue light.'); await t.press('Escape'); await until(async () => (await boxes()).length === 3, 'note'); const n = (await boxes())[2]; await t.press('ArrowRight', 'Shift+ArrowDown'); eq((await boxes())[2].slice(1, 3), [n[1] + 10, n[2] + 50]);
    await p.dblclick('.board-note'); await t.type(' Wet stone.'); await t.press('Escape'); eq(await p.inputValue('.board-note textarea'), 'Cold blue light. Wet stone.'); await t.shot('board');
    // Remove with the key and with the button, and bring back
    await t.press('Backspace'); eq((await boxes()).length, 2); await undo(); eq((await boxes()).length, 3); eq(await p.inputValue('.board-note textarea'), 'Cold blue light. Wet stone.'); await p.locator('.board-note').focus(); await p.click('.board-note .board-remove'); eq((await boxes()).length, 2); await undo();
    // Paste a picture, and words
    await t.app.evaluate(({ clipboard, ClipboardItem }, s) => clipboard.write([new ClipboardItem({ 'image/png': new Blob([Buffer.from(s, 'base64')], { type: 'image/png' }) })]), tall); await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.paste()); await loaded(3);
    await t.clip('Salt on everything'); await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.paste()); await until(async () => (await boxes()).length === 5, 'pasted note');
    // Size, and seeing everything
    await cmd('zoom-out'); eq(await p.textContent('.board .zoom-now'), '75%'); await pull(first, 75, 0); await cmd('zoom-fit'); eq(await p.evaluate(() => { const s = document.querySelector('.board-scroller').getBoundingClientRect(); return [...document.querySelectorAll('.board-item')].every(e => { const r = e.getBoundingClientRect(); return r.left >= s.left - 1 && r.top >= s.top - 1 && r.right <= s.right + 1 && r.bottom <= s.bottom + 1; }); }), true);
    // The script underneath is untouched, undo there is its own, and nothing of the board is exported
    await tab('Script'); eq((await t.lines()).map(l => l[1]), ['INT. HARBOR - NIGHT', 'Fog.']); assert(!/Salt|Cold|RIFF/.test((await t.exported('export-fountain', path.join(dir, 'x.fountain'))).toString()));
    await tab('Learn'); await tab('Board'); const all = (await boxes()).sort(); await tab('Script'); await t.saved(); eq(t.errors, []); await t.app.close();
    t = await launch(dir); p = t.p; await p.locator('.card-open').first().click(); await p.waitForSelector('.script'); await t.menu('board'); await loaded(3); eq((await boxes()).sort(), all); eq(t.errors, []); await t.app.close();
  },

  async tags(dir) {
    let t = await launch(dir), { p } = t; await t.fresh(); for (const l of ['int. attic night', 'Dust.', 'ext. harbor day', 'Gulls.', 'int. attic day']) { await t.type(l); await t.press('Enter'); }
    const tab = n => p.click(`.tabs >> text=${n}`), list = () => p.evaluate(() => [...document.querySelectorAll('.scenes li')].map(e => e.querySelector('.scene-pics')?.title ?? '')), page = () => p.evaluate(() => { const at = [...document.querySelectorAll('.script > p')].map(e => Math.round(e.getBoundingClientRect().top)); return [...document.querySelectorAll('.scene-pic')].map(e => at.findIndex(y => Math.abs(y - e.getBoundingClientRect().top) <= 4)); });
    eq(await list(), ['', '', '']); await tab('Board'); const png = await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const g = c.getContext('2d'); g.fillStyle = '#2a6f97'; g.fillRect(0, 0, 400, 300); return c.toDataURL().split(',')[1]; }), file = n => ({ name: n, mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await p.setInputFiles('.board input[type=file]', [file('a.png'), file('b.png')]); await until(async () => await p.locator('.board-picture').count() === 2, 'two pictures');
    const tag = async (n, scene) => { await p.locator('.board-picture').nth(n).focus(); await p.locator('.board-picture').nth(n).locator('.board-tag').click(); await p.click(`.menu >> text=${scene}`); }, labels = () => p.evaluate(() => [...document.querySelectorAll('.board-picture')].map(e => (e.classList.contains('tagged') ? e.querySelector('.board-tag').textContent : '')));
    await tag(0, 'EXT. HARBOR'); await tag(1, 'EXT. HARBOR'); eq(await labels(), ['2  EXT. HARBOR - DAY', '2  EXT. HARBOR - DAY']); await tag(1, 'INT. ATTIC - DAY'); eq(await labels(), ['2  EXT. HARBOR - DAY', '3  INT. ATTIC - DAY']); await t.shot('tags-board');
    await t.menu('undo'); await until(async () => (await labels())[1].startsWith('2'), 'undone'); await tag(1, 'No scene'); eq(await labels(), ['2  EXT. HARBOR - DAY', '']); await t.menu('undo'); await until(async () => (await labels())[1] !== '', 'undone again');
    // In the script: beside the scene in the list, and beside its heading on the page, at any size
    await tab('Script'); eq(await list(), ['', '2 pictures on the Board', '']); await until(async () => String(await page()) === '2', 'icon by the heading'); await t.menu('zoom-in'); await p.waitForTimeout(200); eq(await page(), [2]); await t.shot('tags-script');
    await click(t, 1); await t.press(END); await t.type(' More dust, and a great deal of it, enough to fill a second line of the page.'); await p.waitForTimeout(250); eq(await page(), [2]);
    await drag(t, 1, 0, false); await until(async () => (await list())[0] !== '' && String(await page()) === '0', 'moved with its scene'); await t.menu('undo'); await until(async () => (await list())[1] !== '' && String(await page()) === '2', 'and back');
    await t.saved(); eq(t.errors, []); await t.app.close(); t = await launch(dir); p = t.p; await p.locator('.card-open').first().click(); await p.waitForSelector('.script'); eq(await list(), ['', '2 pictures on the Board', '']); await until(async () => String(await page()) === '2', 'after a restart'); eq(t.errors, []); await t.app.close();
  },

  async palette(dir) {
    let t = await launch(dir), { p } = t; const accent = () => p.evaluate(async () => { const e = document.querySelector('.primary'); getComputedStyle(e).backgroundColor; await Promise.allSettled(e.getAnimations().map(a => a.finished)); return getComputedStyle(e).backgroundColor; }), kept = () => p.evaluate(() => window.api.getSettings().then(s => s.accent)), open = async () => { await t.menu('colors'); await p.waitForSelector('dialog.colors'); };
    await t.app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'dark'; }); await p.waitForTimeout(150); const original = await accent(); eq(original, 'rgb(210, 226, 107)');
    await open(); eq(await p.inputValue('.hex'), '#d2e26b'); eq(await p.getAttribute('.chip >> nth=0', 'aria-pressed'), 'true'); await p.click('[aria-label=Coral]'); eq(await accent(), 'rgb(240, 138, 108)'); await t.shot('palette'); await p.click('dialog >> text=Cancel'); await until(async () => (await accent()) === original, 'cancelled', 1500); eq(await kept(), '');
    // The sliders, and an exact code
    await open(); await p.locator('[aria-label=Color]').focus(); await p.evaluate(() => { const e = document.querySelector('[aria-label=Color]'); e.value = 200; e.dispatchEvent(new Event('input')); }); const blue = await p.inputValue('.hex'); assert.match(blue, /^#[0-9a-f]{6}$/); assert.notEqual(await accent(), original); await t.press('ArrowRight', 'ArrowRight'); assert.notEqual(await p.inputValue('.hex'), blue); await p.evaluate(() => { const e = document.querySelector('[aria-label=Strength]'); e.value = 0; e.dispatchEvent(new Event('input')); }); const [r, g, b] = (await accent()).match(/\d+/g); eq([r, r], [g, b]); eq(await p.inputValue('[aria-label=Color]'), '202');
    await p.fill('.hex', 'zzz'); eq(await p.evaluate(() => document.querySelector('.hex').checkValidity()), false); await p.fill('.hex', '#F2C94C'); eq(await accent(), 'rgb(242, 201, 76)'); await p.click('dialog >> text=Save'); await until(async () => (await kept()) === '#f2c94c', 'saved');
    await p.evaluate(() => window.api.setSettings({ accent: 'url(evil)' })); eq(await kept(), ''); await p.evaluate(() => window.api.setSettings({ accent: '#000000' })); eq(t.errors, []); await t.app.close();
    // Remembered, and black is lightened enough to see
    t = await launch(dir); p = t.p; await t.app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'dark'; }); await until(async () => +(await accent()).match(/\d+/)[0] > 90, 'readable'); await t.fresh(); await p.click('[aria-label=More]'); await p.click('.menu >> text=Colors'); await p.click('[aria-label=Original]'); await p.click('dialog >> text=Save'); await until(async () => (await kept()) === '', 'back'); eq(t.errors, []); await t.app.close();
  },

  async cues(dir) {
    const t = await launch(dir), { p } = t; await t.fresh(); const pick = async w => { await p.click('.cue-button'); await p.click(`.menu button:has-text("${w}") >> nth=0`); };
    await t.type('int. attic night'); await t.press('Enter'); await t.type('music: a slow waltz'); await t.press('Enter'); await t.type('Dust.'); eq(await t.lines(), [['scene', 'INT. ATTIC - NIGHT'], ['action', 'MUSIC: a slow waltz'], ['action', 'Dust.']]);
    await pick('Sound'); await t.type('A floorboard.'); await t.press('Enter'); await t.type('ana: Hello?'); await t.press('Enter'); await click(t, 5); await t.press(END); await t.menu('cue-out'); await t.press('Enter'); await pick('Lights'); await t.type('They flicker.');
    eq((await t.lines()).slice(3, 8), [['action', 'SOUND: A floorboard.'], ['character', 'ANA'], ['dialogue', 'Hello?'], ['action', 'MUSIC FADES OUT.'], ['action', 'LIGHTS: They flicker.']]); await t.shot('cues');
    await t.menu('undo'); await t.menu('undo'); await until(async () => !JSON.stringify(await t.lines()).includes('LIGHTS'), 'undone'); await t.saved(); eq(t.errors, []); await t.app.close();
  },

  async motion(dir) {
    const t = await launch(dir), { p } = t; await t.fresh(); for (let i = 0; i < 14; i++) { await t.type(`int. room ${i} day`); await t.press('Enter'); await t.type('Something happens here, and then a little more of it happens.'); await t.press('Enter', 'Enter'); await click(t, i * 2 + 2).catch(() => {}); await t.press(`${MOD}+1`); }
    // The markers come to rest exactly on the chosen tab and line type
    const rest = (box, on) => until(() => p.evaluate(([box, on]) => { const b = document.querySelector(box), s = getComputedStyle(b, '::before'), r = b.querySelector(on), q = e => Math.round(parseFloat(e)); return Math.abs(q(s.left) - r.offsetLeft) <= 1 && Math.abs(q(s.top) - r.offsetTop) <= 1 && Math.abs(q(s.width) - r.offsetWidth) <= 1; }, [box, on]), `marker on ${on}`, 3000);
    await rest('.tabs', '[aria-selected=true]'); await p.click('.tabs >> text=Learn'); const midway = await p.evaluate(() => document.querySelector('.tabs').getAnimations({ subtree: true }).length); assert(midway > 0, 'nothing moved'); await rest('.tabs', '[aria-selected=true]'); await p.click('.tabs >> text=Script'); await click(t, 1); await rest('.els', '.el.on'); await click(t, 0); await rest('.els', '.el.on'); await t.shot('motion');
    // The toolbar keeps its height whatever the line is, so the page never jumps
    for (const w of [1240, 1120]) { await t.app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 860), w); await p.waitForTimeout(250); await click(t, 3); const tall = []; for (const n of [1, 2, 3, 4, 5, 6]) { await t.press(`${MOD}+${n}`); tall.push(await p.evaluate(() => { const b = document.querySelector('.write .bar'), r = b.getBoundingClientRect(); return `${Math.round(r.height)}${[...b.querySelectorAll('button, input, select')].every(e => !e.offsetParent || e.getBoundingClientRect().right <= r.right) ? '' : ' spills'}`; })); } eq(new Set(tall).size, 1, `${w}: ${tall}`); assert(!tall[0].includes('spills')); await t.press(`${MOD}+2`); } await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1240, 860)); await p.waitForTimeout(200);
    // Going to a scene glides, lands in the right place, and gives way to a key press
    const top = () => p.evaluate(() => document.querySelector('.scroller').scrollTop), at = n => p.evaluate(n => { const s = document.querySelector('.scroller').getBoundingClientRect(), i = document.querySelectorAll('.script > p[data-el=scene]')[n].getBoundingClientRect(); return Math.round(i.top - s.top); }, n); await p.waitForTimeout(300); const was = await top(); await p.locator('.scenes button').nth(10).click(); await until(async () => Math.abs(await at(10) - 60) <= 1, 'landed', 2000); assert(await top() > was + 200);
    await p.locator('.scenes button').nth(0).click(); await t.type('x'); await p.waitForTimeout(400); assert.match((await t.lines())[0][1], /x$/); // typing straight after is never lost
    // Nothing is left half-way, and typing costs no more than before
    for (let i = 0; i < 2; i++) { await p.click('.top >> text=Notes'); eq(await p.evaluate(async () => { const s = document.querySelector('.scroller'); for (let i = 0; i < 12; i++) { await new Promise(requestAnimationFrame); if (s.offsetHeight !== s.clientHeight) return 'a scroll bar flashed'; } return ''; }), ''); } await p.click('[aria-label="Show or hide scenes"]'); await p.click('[aria-label="Show or hide scenes"]'); await p.waitForTimeout(500); eq(await p.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').length), 0);
    // A computer set to reduce motion gets none
    await p.emulateMedia({ reducedMotion: 'reduce' }); await p.click('.tabs >> text=Learn'); eq(await p.evaluate(() => document.getAnimations().length), 0); await p.click('.tabs >> text=Script'); await p.locator('.scenes button').nth(10).click(); eq(await at(10), 60); eq(await p.evaluate(() => document.getAnimations().length), 0);
    await t.saved(); eq(t.errors, []); await t.app.close();
  },

  async refs(dir) {
    const t = await launch(dir), { p } = t; await t.fresh(); for (const l of ['int. attic night', 'Dust.', 'ext. harbor day', 'Gulls.']) { await t.type(l); await t.press('Enter'); }
    const tab = n => p.click(`.tabs >> text=${n}`), open = () => p.isVisible('.refs'), shown = n => until(() => p.evaluate(n => { const i = [...document.querySelectorAll('.refs img')]; return i.length === n && i.every(x => x.complete && x.naturalWidth > 0); }, n), `${n} pictures beside the page`);
    const pics = await p.evaluate(() => [['#1d3557', '#e9c46a', 800, 500], ['#264653', '#e76f51', 400, 600], ['#606c38', '#dda15e', 600, 600]].map(([a, b, w, h]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), f = g.createLinearGradient(0, 0, w, h); f.addColorStop(0, a); f.addColorStop(1, b); g.fillStyle = f; g.fillRect(0, 0, w, h); return c.toDataURL().split(',')[1]; }));
    await tab('Board'); await p.setInputFiles('.board input[type=file]', pics.map((b, i) => ({ name: `${i}.png`, mimeType: 'image/png', buffer: Buffer.from(b, 'base64') }))); await until(async () => await p.locator('.board-picture').count() === 3, 'three pictures'); await p.waitForTimeout(250);
    for (const [n, s] of [[0, 'EXT. HARBOR'], [1, 'EXT. HARBOR'], [2, 'INT. ATTIC']]) { await p.locator('.board-picture').nth(n).focus(); await p.locator('.board-picture').nth(n).locator('.board-tag').click(); await p.click(`.menu >> text=${s}`); } await tab('Script');
    // From the page: the right pictures, the cursor stays put, and typing carries on
    await click(t, 3); await t.press(END); const lines = await t.lines(); await p.locator('.scene-pic').nth(1).click(); await shown(2); eq(await p.textContent('.refs-scene'), '2  EXT. HARBOR - DAY'); eq(await p.textContent('.refs h2'), '2 pictures'); await t.type(' A horn.'); eq((await t.lines())[3][1], lines[3][1] + ' A horn.'); await p.waitForTimeout(350); eq(await p.evaluate(() => { const s = document.querySelector('.scroller'); return s.scrollWidth <= s.clientWidth; }), true); await t.shot('refs');
    // Bigger, and back; the same icon closes it; another scene's icon swaps it
    await p.locator('.ref-open').first().click(); await p.waitForSelector('dialog.viewer img'); await p.waitForTimeout(300); await t.shot('refs-big'); await t.press('Escape'); await until(async () => await p.locator('dialog').count() === 0, 'closed'); eq(await open(), true); await p.locator('.scene-pic').nth(0).click(); await shown(1); eq(await p.textContent('.refs-scene'), '1  INT. ATTIC - NIGHT'); await p.locator('.scene-pic').nth(0).click(); eq(await open(), false);
    // From the list of scenes, with the mouse and the keyboard, without going to the scene
    await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1440, 860)); await p.waitForTimeout(200); await p.locator('.scene-pics').nth(1).click(); await shown(2); eq(await headings(t), ['INT. ATTIC - NIGHT', 'EXT. HARBOR - DAY']); await p.locator('.scene-pics').nth(1).press('Enter'); eq(await open(), false); await p.locator('.scene-pics').nth(1).press('Enter'); await shown(2);
    // It stays with its scene through a move and a new name; Notes takes its place, and the other way round
    await drag(t, 1, 0, false); await until(async () => (await p.textContent('.refs-scene')) === '1  EXT. HARBOR - DAY', 'moved along'); await click(t, 0); await p.fill('.location', 'pier'); await until(async () => (await p.textContent('.refs-scene')) === '1  EXT. PIER - DAY', 'new name'); await p.click('.top >> text=Notes'); eq([await open(), await p.isVisible('.compose')], [false, true]); await p.locator('.scene-pics').nth(0).click(); eq([await open(), await p.isVisible('.compose')], [true, false]);
    // To the Board, straight to that picture. Untagging the last one closes the panel
    await shown(2); const id = await p.getAttribute('.ref >> nth=1', 'data-id'); await p.locator('.ref').nth(1).locator('text=Show on the Board').click(); eq(await p.getAttribute('.board-item.chosen', 'data-id'), id);
    for (const n of [0, 1]) { await p.locator('.board-picture').nth(n).focus(); await p.locator('.board-picture').nth(n).locator('.board-tag').click(); await p.click('.menu >> text=No scene'); } await tab('Script'); await until(async () => !(await open()), 'nothing left to show');
    await t.saved(); eq(t.errors, []); await t.app.close();
  },

  async comfort(dir) {
    let t = await launch(dir), { p } = t; await t.fresh(); for (let i = 0; i < 16; i++) { for (const l of [`int. room ${i} day`, `The cat sits by door ${i}. Another cat watches.`, 'ana: Good cat.']) { await t.type(l); await t.press('Enter'); } await t.press(`${MOD}+1`); }
    // Reopening goes back to the same spot, even if lines above it have changed since
    const caret = () => p.evaluate(() => { const s = getSelection(), e = s.anchorNode.parentElement.closest('.script > p') ?? s.anchorNode, r = e.getBoundingClientRect(), b = document.querySelector('.scroller').getBoundingClientRect(); return [e.textContent, s.anchorOffset, r.top > b.top && r.bottom < b.bottom]; });
    const back = async () => { await p.click('header.top button >> nth=0'); await p.waitForSelector('.home'); await p.locator('.card-open').first().click(); await p.waitForSelector('.script'); };
    await p.locator('.scenes button').nth(9).click(); await p.waitForTimeout(350); await t.press('ArrowDown', END); for (let i = 0; i < 4; i++) await t.press('ArrowLeft'); const was = await caret(); assert.match(was[0], /door 9/); await back(); eq(await caret(), was); await t.app.close(); t = await launch(dir); p = t.p; await p.locator('.card-open').first().click(); await p.waitForSelector('.script'); eq(await caret(), was);
    // Replace one, then all, then undo in one go
    const all = async () => (await t.lines()).map(l => l[1]).join('\n'), n = async w => (await all()).split(w).length - 1; eq(await n('cat'), 48); await click(t, 0); await t.menu('replace'); await p.fill('[aria-label="Find in script"]', 'cat'); await p.fill('[aria-label="Replace with"]', 'cats'); await p.click('.find >> text="Replace" >> nth=1'); eq([await n('cats'), await n('cat')], [1, 48]); await p.click('.find >> text="Replace" >> nth=1'); eq(await n('cats'), 2); assert((await t.lines())[1][1].startsWith('The cats sits by door 0. Another cats')); await t.shot('replace');
    await p.fill('[aria-label="Find in script"]', 'cats'); await p.fill('[aria-label="Replace with"]', 'dog'); await p.click('text=Replace all'); eq([await n('dog'), await n('cat')], [2, 46]); await p.fill('[aria-label="Find in script"]', 'CAT'); await p.fill('[aria-label="Replace with"]', ''); await p.click('text=Replace all'); eq(await n('cat'), 0); assert.match(await p.textContent('.toast'), /46 places/); await p.keyboard.press('Escape'); await t.menu('undo'); await until(async () => (await n('cat')) === 46, 'back in one step'); eq(await t.p.locator('.find:visible').count(), 0);
    // Focus mode: only the page, with the line being typed held still
    await click(t, 20); await t.press(END); await t.menu('focus'); await p.waitForTimeout(100); for (const s of ['.tabs', '.top', '.write > .bar', '.side', 'footer']) eq(await p.isVisible(s), false, s); const mid = () => p.evaluate(() => { const r = getSelection().getRangeAt(0).getBoundingClientRect(), b = document.querySelector('.scroller').getBoundingClientRect(); return Math.round((r.top + r.height / 2 - b.top) / b.height * 100); });
    const m0 = await mid(); assert(Math.abs(m0 - 45) <= 2, `at ${m0}%`); for (let i = 0; i < 6; i++) { await t.type('One more line of this, and then a little more so that it wraps around.'); await t.press('Enter'); await t.type('x'); assert(Math.abs(await mid() - 45) <= 2); } await t.shot('focus'); await t.press('Escape'); eq(await p.isVisible('.top'), true); await t.menu('focus'); await p.click('text=Leave focus mode'); eq(await p.isVisible('.top'), true); await t.menu('focus'); await until(async () => !(await p.isVisible('.top')), 'focus mode'); await t.menu('board'); await until(() => p.evaluate(() => !document.body.classList.contains('focus') && !document.querySelector('#board').hidden), 'the Board ends focus mode', 3000); await t.menu('board'); await until(async () => await p.isVisible('.top'), 'back');
    // A goal: off at first, then counted, met once, and remembered
    eq(await p.isVisible('.goal'), false); await t.menu('goal'); await p.selectOption('select[aria-label="Daily goal"]', '5'); await p.click('dialog >> text=Save'); await p.waitForSelector('.goal'); const today = async () => parseFloat(await p.textContent('.goal')), g0 = await today(); assert(g0 > 1 && g0 < 5, String(g0)); await t.type(' And more.'); await t.press('Enter'); for (let i = 0; i < 12; i++) { await t.type('Another line of action.'); await t.press('Enter'); } const g1 = await today(); assert(g1 > g0, `${g0} then ${g1}`); await t.shot('goal');
    await p.click('header.top button >> nth=0'); await p.waitForSelector('.home'); await p.evaluate(() => window.api.setSettings({ goal: 99, sort: 'rude', today: { day: 5 } })); eq(await p.evaluate(() => window.api.getSettings().then(s => [s.goal, s.sort, s.today.rows])), [0, 'edited', 0]); await p.evaluate(() => window.api.setSettings({ goal: .5 })); await p.locator('.card-open').first().click(); await p.waitForSelector('.script'); assert.match(await p.textContent('.goal'), /of 0.5 pages today/); await p.evaluate(() => document.querySelector('.toast')?.remove()); for (let i = 0; i < 16; i++) { await t.type('Another line of action.'); await t.press('Enter'); } await until(async () => /half a page today. Nice/.test(await p.textContent('.toast')), 'well done');
    // The list of shortcuts, from anywhere
    await t.menu('shortcuts'); await p.waitForSelector('dialog.shortcuts'); eq(await p.evaluate(() => { const d = document.querySelector('.shortcuts'); return d.scrollWidth <= d.clientWidth; }), true); await t.shot('shortcuts'); await t.press('Escape'); await until(async () => await p.locator('dialog').count() === 0, 'closed');
    // My scripts: nothing extra for one script, then search and order
    await p.click('header.top button >> nth=0'); await p.waitForSelector('.home'); eq(await p.locator('.home-tools').count(), 0); for (const name of ['Zebra', 'apple pie']) { await t.fresh(); await p.fill('.title', name); await t.press('Enter'); await t.type('int. a day'); await t.saved(); await p.click('header.top button >> nth=0'); await p.waitForSelector('.home'); }
    const titles = () => p.locator('.card-title').allTextContents(), sort = v => p.selectOption('[aria-label="Sort by"]', v); eq(await titles(), ['apple pie', 'Zebra', 'Untitled script']); await sort('title'); eq(await titles(), ['apple pie', 'Untitled script', 'Zebra']); await sort('long'); eq((await titles())[0], 'Untitled script'); await p.fill('.home-find', 'APP'); eq(await titles(), ['apple pie']); await t.shot('home-find'); await p.fill('.home-find', 'nope'); assert.match(await p.textContent('.no-match'), /No script called “nope”/); await p.fill('.home-find', 'zeb'); await t.press('Enter'); await p.waitForSelector('.script'); eq(await p.inputValue('.title'), 'Zebra');
    await t.saved(); eq(t.errors, []); await t.app.close();
  },

  async films(dir) {
    const t = await launch(dir), { p } = t; await t.app.evaluate(({ shell }) => { global.went = []; shell.openExternal = async u => { global.went.push(u); }; }); const went = () => t.app.evaluate(() => global.went.splice(0));
    await p.click('.tabs >> text=Read'); await p.waitForSelector('.recent li'); const films = () => p.locator('.recent .film-title').allTextContents(), many = (await films()).length; assert(many > 35); await p.waitForTimeout(350); await t.shot('read');
    await p.fill('[aria-label="Find a film"]', 'spiderman'); eq(await films(), ['Spider-Man: Brand New Day']); await p.click('.recent .film'); eq(await went(), ['https://deadline.com/2026/12/spider-man-brand-new-day-script-read-the-screenplay-1237259590/']);
    await p.fill('[aria-label="Find a film"]', 'Jaws & co'); eq(await films(), []); assert.match(await p.textContent('.film-search'), /Not in this list/); await t.press('Enter'); eq(await went(), ['https://deadline.com/results/?q=Jaws%20%26%20co%20screenplay']); await p.fill('[aria-label="Find a film"]', ''); await p.selectOption('[aria-label="Kind of film"]', 'Horror'); const horror = (await films()).length; assert(horror > 3 && horror < many); await p.click('text=BBC Writers'); eq(await went(), ['https://www.bbc.co.uk/writers/scripts']);
    assert.match(await p.evaluate(() => window.api.openScriptPage('https://evil.test/').then(() => 'opened', e => String(e))), /cannot be opened/); eq(await went(), []); // nothing else, whoever asks
    await p.click('.look-for button >> nth=0'); await p.waitForSelector('.lesson h1'); eq(await p.textContent('.lesson h1'), 'Write what we can see'); await t.menu('scripts'); eq(await p.isVisible('.recent'), true); await t.menu('scripts'); eq(await p.isVisible('.home'), true);
    for (const w of [760, 1000]) { await t.app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 600), w); await p.click('.tabs >> text=Read'); await p.waitForTimeout(200); eq(await p.evaluate(() => { const r = document.querySelector('#read'), a = document.querySelector('.tabs').getBoundingClientRect(), b = document.querySelector('.corner').getBoundingClientRect(); return [r.scrollWidth <= r.clientWidth, a.right <= b.left]; }), [true, true]); } eq(t.errors, []); await t.app.close();
  },

  async cards(dir) {
    let t = await launch(dir), { p } = t; await t.fresh(); for (const l of ['int. attic night', 'Dust.', 'ana: Hello?', 'ext. harbor day', 'Gulls.', 'int. diner evening', 'ben: Coffee.']) { await t.type(l); await t.press('Enter'); }
    const on = () => p.isVisible('.wall'), heads = () => p.locator('.card-head').evaluateAll(e => e.map(x => x.value)), about = () => p.locator('.card-about').evaluateAll(e => e.map(x => x.value)), toggle = () => p.click('.cards-toggle'), N = ['INT. ATTIC - NIGHT', 'EXT. HARBOR - DAY', 'INT. DINER - EVENING'], scene = async () => (await t.lines()).filter(l => l[0] === 'scene').map(l => l[1]);
    const settle = () => p.evaluate(() => Promise.allSettled(document.getAnimations().map(a => a.finished))), pull = async (from, to, after) => { await settle(); const c = p.locator('.scene-card'), f = await c.nth(from).boundingBox(), b = await c.nth(to).boundingBox(); await c.nth(from).dragTo(c.nth(to), { sourcePosition: { x: 8, y: f.height - 8 }, targetPosition: { x: after ? b.width - 12 : 12, y: 20 } }); };
    await toggle(); eq(await on(), true); eq(await heads(), N); eq([await p.isVisible('.stage'), await p.isVisible('.side'), await p.isVisible('.write > .bar')], [false, false, false]); eq(await p.locator('.card-who').allTextContents(), ['ANA', '', 'BEN']);
    // Written on a card: kept, undone with the rest, never on the page or in an export
    await p.locator('.card-about').nth(0).fill('Ana hears something.'); await p.locator('.card-about').nth(1).click(); await t.type('She finds the boat gone.'); await p.waitForTimeout(450); await t.type(' And then a letter.'); await t.press('Escape'); eq(await about(), ['Ana hears something.', 'She finds the boat gone. And then a letter.', '']); await t.shot('cards');
    assert(!/letter|hears/.test((await t.exported('export-fountain', path.join(dir, 'x.fountain'))).toString())); eq(await on(), true);
    // By mouse: the scene itself moves, with its card. Undo puts both back.
    const was = await t.lines(); await pull(1, 0, false); eq(await heads(), [N[1], N[0], N[2]]); eq((await about())[0], 'She finds the boat gone. And then a letter.'); eq(await scene(), [N[1], N[0], N[2]]); await t.menu('undo'); await until(async () => JSON.stringify(await heads()) === JSON.stringify(N), 'undone'); eq(await t.lines(), was); eq((await about())[1], 'She finds the boat gone. And then a letter.'); await pull(0, 2, true); eq(await heads(), [N[1], N[2], N[0]]); await t.menu('undo'); await until(async () => JSON.stringify(await heads()) === JSON.stringify(N), 'undone again');
    // By keyboard, then Enter opens that scene on the page
    await settle(); await p.locator('.scene-card').nth(2).focus(); await t.press('Alt+ArrowLeft'); eq(await heads(), [N[0], N[2], N[1]]); eq(await p.evaluate(() => [...document.querySelectorAll('.scene-card')].indexOf(document.activeElement)), 1); await t.press('Alt+ArrowRight'); eq(await heads(), N); await t.press('Enter'); eq(await on(), false); await t.type('!'); eq((await scene())[2], N[2] + '!'); await t.press('Backspace');
    // A new name, a color, a new scene at the end and in the middle
    await t.menu('cards'); await p.locator('.card-head').nth(1).fill('ext. pier night'); await t.press('Enter'); eq((await scene())[1], 'EXT. PIER - NIGHT'); eq(await p.evaluate(() => document.activeElement.className), 'card-about'); await p.locator('.card-dot').nth(1).click(); await p.click('.menu >> text=Green'); await until(async () => (await p.getAttribute('.scene-card >> nth=1', 'data-color')) === 'green', 'green', 2000);
    await p.click('.scene-add'); await t.type('int. cellar night'); await t.press('Enter'); await t.type('The end?'); await t.press('Escape'); eq((await scene()).at(-1), 'INT. CELLAR - NIGHT'); await p.locator('.scene-card').nth(0).locator('[aria-label="More for this scene"]').click(); await p.click('.menu >> text=Add a scene after this'); await t.type('int. stairs'); await t.press('Enter', 'Escape'); eq((await scene()).slice(0, 3), [N[0], 'INT. STAIRS', 'EXT. PIER - NIGHT']); eq((await t.lines())[2][0], 'character'); eq((await about()).at(-1), 'The end?');
    // Delete takes the whole scene, and undo brings back every word
    const full = await t.lines(), notes = await about(); await p.locator('.scene-card').nth(2).locator('[aria-label="More for this scene"]').click(); await p.click('.menu >> text=Delete scene'); eq((await heads()).length, 4); eq(JSON.stringify(await t.lines()).includes('Gulls'), false); await t.menu('undo'); await until(async () => (await heads()).length === 5, 'back'); eq(await t.lines(), full); eq(await about(), notes);
    const spot = await p.locator('.cards-toggle').boundingBox(); await p.click('.top >> text=Notes'); await p.fill('.compose textarea', 'Slower?'); await p.click('.compose >> text=Add note'); await p.click('.note-card .quote'); eq([await on(), await p.isVisible('.stage')], [false, true]); eq(await p.locator('.cards-toggle').boundingBox(), spot); await p.click('.top >> text=Notes'); await toggle();
    // Things about the page go back to the page; narrow windows still fit; all of it is there tomorrow
    await t.menu('find'); eq([await on(), await p.isVisible('.find')], [false, true]); await t.press('Escape'); await t.menu('cards'); for (const w of [760, 1240]) { await t.app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 860), w); await p.waitForTimeout(200); eq(await p.evaluate(() => { const w = document.querySelector('.wall'); return w.scrollWidth <= w.clientWidth; }), true); } await settle(); await t.shot('cards-more');
    const last = [await heads(), await about()]; await t.saved(); eq(t.errors, []); await t.app.close(); t = await launch(dir); p = t.p; await p.locator('.card-open').first().click(); await p.waitForSelector('.script'); eq(await on(), false); await toggle(); eq([await heads(), await about()], last); eq(t.errors, []); await t.app.close();
  },

  async starters(dir) {
    let t = await launch(dir), { p } = t; const asks = () => p.locator('.card-about').evaluateAll(e => e.map(x => x.placeholder)), parts = () => p.locator('.card-part').allTextContents(), settle = () => p.evaluate(() => Promise.allSettled(document.getAnimations().map(a => a.finished)));
    // Changing your mind makes nothing
    await p.click('text=Start from a story shape'); await p.waitForSelector('dialog.starters'); await settle(); eq(await p.evaluate(() => { const d = document.querySelector('.starters'); return d.scrollWidth <= d.clientWidth; }), true); await t.shot('starters'); await t.press('Escape'); await until(async () => await p.locator('dialog').count() === 0, 'closed'); eq(await p.evaluate(() => window.api.list().then(l => l.length)), 0);
    // Straight to the cards, ready to answer the first question
    await p.click('.home main >> text=/story shape/i'); await p.click('.starter[data-id=horror]'); await p.waitForSelector('.wall'); eq(await p.locator('.scene-card').count(), 6); eq((await parts())[1], 'The rule'); assert.match((await asks())[1], /been told not to do/); eq(await p.evaluate(() => [document.activeElement.className, document.activeElement.closest('.scene-card') === document.querySelector('.scene-card')]), ['card-about', true]); await settle(); await t.shot('starter-cards');
    await t.type('A night guard counts the paintings.'); await p.locator('.card-head').nth(0).click(); await t.type('int. gallery night'); await t.press('Enter', 'Escape'); eq((await t.lines()).length, 6); eq((await t.lines())[0], ['scene', 'INT. GALLERY - NIGHT']); eq((await parts())[0], 'Almost normal');
    // The page shows which part is which, and writing there works as usual
    await p.locator('.scene-card').nth(0).locator('text=Open').click(); eq((await headings(t)).slice(0, 3), ['INT. GALLERY - NIGHT', 'The rule', 'First sign']); await t.press('Enter'); await t.type('One is missing.'); eq((await t.lines()).slice(0, 2), [['scene', 'INT. GALLERY - NIGHT'], ['action', 'One is missing.']]); const pdf = (await t.exported('export-fountain', path.join(dir, 'x.fountain'))).toString(); assert(!/rule|counts the/i.test(pdf)); eq(t.errors, []);
    await t.saved(); await t.app.close(); t = await launch(dir); p = t.p; await p.locator('.card-open').first().click(); await p.waitForSelector('.script'); await p.click('.cards-toggle'); eq((await parts()).length, 6); eq(await p.locator('.card-about').first().inputValue(), 'A night guard counts the paintings.'); for (const w of [760]) { await t.app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 700), w); await p.click('header.top button >> nth=0'); await p.waitForSelector('.home'); eq(await p.evaluate(() => { const m = document.querySelector('.home header'); return m.scrollWidth <= m.clientWidth && [...m.children].every(c => c.getBoundingClientRect().height < 50); }), true); }
    await t.menu('start'); await p.click('.starter[data-id=blank]'); await p.waitForSelector('.wall'); eq(await parts(), Array(6).fill('')); eq(new Set(await asks()), new Set(['What happens here?'])); eq(t.errors, []); await t.app.close();
  },

  async versions(dir) {
    let t = await launch(dir), { p } = t; await t.fresh(); await p.fill('.title', 'The Attic'); await t.press('Enter'); await click(t, 0); for (const l of ['int. attic night', 'Dust hangs in the light.', 'ana: Did you hear that?', 'ext. harbor day', 'Gulls.', 'int. cellar night', 'Jars.']) { await t.type(l); await t.press('Enter'); }
    const open = async () => { await t.menu('versions'); await p.waitForSelector('.versions .row'); }, names = () => p.locator('.version-list >> nth=0').locator('.film-title').allTextContents(), shut = async () => { await p.click('.versions >> text="Done"'); await until(async () => await p.locator('dialog').count() === 0, 'closed'); }, text = async () => (await t.lines()).filter(l => l[1]);
    await open(); assert.match(await p.textContent('.none-yet'), /No versions yet/); await p.click('text=Save this draft'); eq(await p.locator('.version').count(), 0); await t.type('Before the new ending'); await t.press('Enter'); await until(async () => (await names())[0] === 'Before the new ending', 'saved'); await p.click('.version >> text=Compare'); assert.match(await p.textContent('.compare-sum'), /Nothing has changed/); await p.click('text=Back to versions'); await shut(); const then = await text();
    // Change a line, cut a scene, add one, then look
    await click(t, 1); await t.press(END); await t.type(' Cold air.'); await p.click('.cards-toggle'); await p.locator('.scene-card').nth(2).locator('[aria-label="More for this scene"]').click(); await p.click('.menu >> text=Delete scene'); await p.click('.scene-add'); await t.type('ext. road dawn'); await t.press('Enter', 'Escape'); await p.click('.cards-toggle'); const now = await text();
    await open(); await p.click('.version >> text=Compare'); eq(await p.textContent('.compare-sum'), '1 scene changed, 1 new, 1 cut.'); eq(await p.locator('.compare ins').first().textContent(), ' Cold air.'); assert((await p.locator('.compare del').allTextContents()).includes('Jars.')); eq(await p.locator('.compare h3').allTextContents(), ['INT. ATTIC - NIGHT', 'INT. CELLAR - NIGHTCut', 'EXT. ROAD - DAWNNew scene']); eq(await p.locator('.compare p', { hasText: 'INT. ATTIC' }).count(), 0); eq(await p.evaluate(() => { const c = document.querySelector('.compare'); return [c.scrollWidth <= c.clientWidth, c.textContent.includes('null')]; }), [true, false]); await p.waitForTimeout(250); await t.shot('versions-compare');
    // Go back: today's draft is kept first, and it all undoes in one go
    await p.click('text=Go back to this'); assert.match(await p.textContent('dialog >> nth=1'), /saved as a version first/); await p.click('dialog >> nth=1 >> text=Cancel'); eq(await text(), now); await p.click('text=Go back to this'); await p.click('dialog >> nth=1 >> text="Go back"'); await until(async () => await p.locator('dialog').count() === 0, 'gone back'); eq(await text(), then); await t.menu('undo'); await until(async () => JSON.stringify(await text()) === JSON.stringify(now), 'undone at once'); await t.menu('redo'); await until(async () => JSON.stringify(await text()) === JSON.stringify(then), 'redone');
    await open(); eq(await names(), ['Before going back to “Before the new ending”', 'Before the new ending']); await p.waitForTimeout(250); await t.shot('versions'); const more = n => p.locator('.version').nth(n).locator('[aria-label^="More for"]').click(); await more(0); await p.click('.menu >> text=Go back to this'); await p.click('dialog >> nth=1 >> text="Go back"'); await until(async () => await p.locator('dialog').count() === 0, 'and forward'); eq(await text(), now);
    // Rename, delete (asked first), open as its own script, and a quick save by shortcut
    await open(); eq((await names())[0], 'Before going back again'); await more(2); await p.click('.menu >> text=Rename'); await p.fill('dialog >> nth=1 >> input', 'Old ending'); await t.press('Enter'); await until(async () => (await names()).includes('Old ending'), 'renamed'); await t.app.evaluate(({ dialog, shell }) => { global.asked = []; dialog.showMessageBox = async (_w, o) => { global.asked.push(o.message); return { response: global.asked.length > 1 ? 0 : 1 }; }; shell.trashItem = async f => { require('node:fs').rmSync(f); }; }).catch(() => {});
    const n0 = (await names()).length; await more(0); await p.click('.menu >> text=Delete'); await p.waitForTimeout(200); eq((await names()).length, n0); await shut(); await t.menu('version'); await p.waitForSelector('dialog input'); await p.fill('dialog input', 'Quick one'); await t.press('Enter'); await until(async () => /Saved “Quick one”/.test(await p.textContent('.toast')), 'quick save'); await open(); eq((await names())[0], 'Quick one'); await p.locator('.version', { hasText: 'Old ending' }).locator('[aria-label^="More for"]').click(); await p.click('.menu >> text=Open as a separate script'); await until(async () => (await p.inputValue('.title').catch(() => '')) === 'The Attic (Old ending)', 'its own script'); eq(await text(), then);
    await t.saved(); eq(t.errors, []); await t.app.close(); t = await launch(dir); p = t.p; eq((await p.locator('.card-title').allTextContents()).sort(), ['The Attic', 'The Attic (Old ending)']); await p.click('.card-open:has-text("The Attic"):not(:has-text("Old"))'); await p.waitForSelector('.script'); await open(); assert((await names()).includes('Quick one')); eq(t.errors, []); await t.app.close();
  },

  async cast(dir) {
    const relay = await startRelay(), t = await launch(path.join(dir, 'a'), relay.url), { p } = t; await t.fresh(); const toggle = () => p.click('.cast-toggle'), on = () => p.isVisible('.cast'), names = () => p.locator('.cast-li > span:first-child').allTextContents(), box = l => p.locator('.cast-about textarea').nth(l === 'who' ? 0 : 1);
    await toggle(); eq(await p.isVisible('.cast-none'), true); await toggle(); eq(await on(), false); await click(t, 0);
    for (const l of ['int. attic night', 'Ana waits. Ben is late.', 'ana: Did you hear that?', 'ben (o.s.): No.', 'ana: Listen again.', 'ext. harbor day', 'Ben skims stones.', 'int. diner evening', 'ana: Coffee, please.']) { await t.type(l); await t.press('Enter'); }
    // Opens on whoever the cursor is with, and fills itself in
    await click(t, 5); await toggle(); eq(await names(), ['ANA', 'BEN']); eq(await p.textContent('.cast h1'), 'BEN'); eq(await p.textContent('.cast-sum'), '1 line · 1 word · in 2 scenes'); eq(await p.locator('.cast-scenes li').allTextContents(), ['1  INT. ATTIC - NIGHT1 line', '2  EXT. HARBOR - DAYnamed, no lines']); await p.click('.cast-list >> text=ANA'); eq(await p.locator('.speech').allTextContents(), ['Did you hear that?', 'Listen again.', 'Coffee, please.']); eq(await p.locator('.cast-facts h3').allTextContents(), ['1  INT. ATTIC - NIGHT', '3  INT. DINER - EVENING']);
    // What you write stays with that person, even if you switch quickly
    await box('who').fill('A lodger, 30s. Counts stairs.'); await p.click('.cast-list >> text=BEN'); eq(await box('who').inputValue(), ''); await box('want').fill('To be forgiven.'); await p.click('.cast-list >> text=ANA'); eq([await box('who').inputValue(), await box('want').inputValue()], ['A lodger, 30s. Counts stairs.', '']);
    const png = await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 500; c.height = 700; const g = c.getContext('2d'), f = g.createLinearGradient(0, 0, 500, 700); f.addColorStop(0, '#6d597a'); f.addColorStop(1, '#eaac8b'); g.fillStyle = f; g.fillRect(0, 0, 500, 700); return c.toDataURL().split(',')[1]; }), face = x => until(() => x.p.evaluate(() => { const i = document.querySelector('.cast-photo img'); return !!i && i.complete && i.naturalWidth > 0; }), 'a face', 20000);
    await p.setInputFiles('.cast input[type=file]', [{ name: 'ana.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }]); await face(t); eq(await p.locator('.cast-list img').count(), 1); await p.waitForTimeout(300); await t.shot('cast');
    // A line or a scene takes you to the page
    await p.locator('.speech').nth(1).click(); eq(await on(), false); await t.type('!'); assert((await t.lines()).some(l => l[1] === 'Listen again.!')); await t.press('Backspace'); await toggle(); await p.click('.cast-list >> text=ANA'); await p.locator('.cast-scenes button').nth(1).click(); eq(await on(), false); await t.type('!'); assert((await t.lines()).some(l => l[1] === 'INT. DINER - EVENING!')); await t.press('Backspace');
    // A new name takes the page with it, and one undo brings back both
    const more = async w => { await p.click('.cast-title [aria-label="More for this character"]'); await p.click(`.menu >> text=${w}`); }; await toggle(); await p.click('.cast-list >> text=ANA'); await more('Rename'); await p.fill('dialog [aria-label="New name"]', 'mara'); await p.check('dialog input[type=checkbox]'); await t.press('Enter'); await until(async () => (await p.textContent('.cast h1')) === 'MARA', 'renamed'); eq(await box('who').inputValue(), 'A lodger, 30s. Counts stairs.'); eq(await names(), ['MARA', 'BEN']); assert((await t.lines())[1][1].startsWith('Mara waits')); await t.menu('undo'); await until(async () => (await names())[0] === 'ANA', 'one undo'); await p.click('.cast-list >> text=ANA'); eq(await box('who').inputValue(), 'A lodger, 30s. Counts stairs.'); assert((await t.lines())[1][1].startsWith('Ana waits'));
    // Planning someone who has not spoken, who is then offered when writing; and taking them out again
    await p.click('.cast-add'); await p.fill('dialog input', 'the ferryman'); await t.press('Enter'); await until(async () => (await p.textContent('.cast h1')) === 'THE FERRYMAN', 'added'); eq(await p.evaluate(() => document.activeElement === document.querySelector('.cast-about textarea')), true); await t.type('Never smiles.'); await toggle(); await click(t, 2); assert((await p.locator('.who option').allTextContents()).includes('THE FERRYMAN')); await toggle(); await p.click('.cast-list >> text=THE FERRYMAN'); eq(await box('who').inputValue(), 'Never smiles.'); await more('Remove this page'); await until(async () => !(await names()).includes('THE FERRYMAN'), 'removed'); await t.menu('undo'); await until(async () => (await names()).includes('THE FERRYMAN'), 'and back');
    assert(!/lodger|forgiven|smiles/i.test((await t.exported('export-fountain', path.join(dir, 'x.fountain'))).toString())); for (const w of [760, 1240]) { await t.app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 860), w); await p.waitForTimeout(200); eq(await p.evaluate(() => { const e = document.querySelector('.cast-page'), h = document.querySelector('.top'); return [e.scrollWidth <= e.clientWidth, h.scrollWidth <= h.clientWidth]; }), [true, true]); }
    // Cards and characters take turns; a friend gets the page and the picture
    await p.click('.cards-toggle'); eq([await on(), await p.isVisible('.wall')], [false, true]); await toggle(); eq([await on(), await p.isVisible('.wall')], [true, false]); await toggle(); const code = await start(t, 'Ana'), b = await launch(path.join(dir, 'b'), relay.url); await join(b, code, 'Ben'); await b.p.waitForSelector('.script'); await b.p.click('.cast-toggle'); await b.p.click('.cast-list >> text=ANA'); await face(b); await b.p.locator('.cast-about textarea').nth(1).fill('The truth.'); await toggle(); await p.click('.cast-list >> text=ANA'); await until(async () => (await box('want').inputValue()) === 'The truth.', 'from Ben'); eq(await box('who').inputValue(), 'A lodger, 30s. Counts stairs.');
    // Flicking between pages while Ben writes never wipes his words
    for (const words of ['One.', 'One. Two.', 'One. Two. Three.']) { await b.p.locator('.cast-about textarea').nth(1).fill(words); for (let i = 0; i < 14; i++) { await p.click(`.cast-list >> text=${i % 2 ? 'ANA' : 'BEN'}`); await p.waitForTimeout(40); } } await until(async () => (await box('want').inputValue()) === 'One. Two. Three.' && (await b.p.locator('.cast-about textarea').nth(1).inputValue()) === 'One. Two. Three.', 'his words survive'); await b.p.locator('.cast-about textarea').nth(1).fill('The truth.'); await until(async () => (await box('want').inputValue()) === 'The truth.', 'again');
    await finish(relay, t, b); const c = await launch(path.join(dir, 'a')); await c.p.locator('.card-open').first().click(); await c.p.waitForSelector('.script'); await c.p.click('.cast-toggle'); await c.p.click('.cast-list >> text=ANA'); await face(c); eq(await c.p.locator('.cast-about textarea').nth(1).inputValue(), 'The truth.'); eq(c.errors, []); await c.app.close();
  },

  async drawer(dir) {
    let t = await launch(dir), { p } = t; const tabs = () => p.locator('.drawer .seg').allTextContents(), pile = async n => until(async () => (await tabs())[1] === (n ? `Cut pile (${n})` : 'Cut pile'), `${n} in the pile`), open = async () => { if (!(await p.isVisible('.drawer'))) await p.click('.drawer-toggle'); }, cutTab = async () => { await open(); await p.locator('.drawer .seg').nth(1).click(); }, cards = () => p.locator('.drawer-card .drawer-text').allTextContents(), text = async () => (await t.lines()).map(l => l[1]).filter(Boolean);
    // An idea from the first screen, before there is any script
    await t.menu('idea'); await t.type('A lighthouse that only works when nobody is looking'); await t.press('Enter'); await until(async () => await p.locator('dialog').count() === 0, 'saved'); await t.fresh();
    for (const l of ['int. attic night', 'Dust hangs in the light.', 'ana: Did you hear that?', 'ben: No.', 'ext. harbor day', 'Gulls. A ferry horn, far off.', 'ana: There. Again.', 'int. cellar night', 'Jars.']) { await t.type(l); await t.press('Enter'); } const full = await text();
    await open(); eq(await cards(), ['A lighthouse that only works when nobody is looking']); eq(await tabs(), ['Ideas (1)', 'Cut pile']); await p.fill('.drawer > textarea', 'Her name is Wren'); await p.locator('.drawer > textarea').press('Enter'); await until(async () => (await cards()).length === 2, 'second idea'); await p.waitForTimeout(250); await t.shot('drawer-ideas');
    // Small corrections are not kept; a deleted scene is, with what its card said. Undo empties the pile again
    await click(t, 1); await t.press(END); for (let i = 0; i < 10; i++) await t.press('Backspace'); eq((await tabs())[1], 'Cut pile'); await t.menu('undo'); await until(async () => JSON.stringify(await text()) === JSON.stringify(full), 'as it was'); await p.click('.cards-toggle'); await p.locator('.card-about').nth(1).fill('She sees the boat.'); await p.locator('.scene-card').nth(1).locator('[aria-label="More for this scene"]').click(); await p.click('.menu >> text=Delete scene'); await t.menu('undo'); await until(async () => await p.locator('.scene-card').count() === 3, 'undone'); await p.click('.cards-toggle'); await cutTab(); eq((await tabs())[1], 'Cut pile'); await t.menu('redo'); await pile(1); eq((await text()).includes('There. Again.'), false); eq(await p.locator('.drawer-card .film-title').allTextContents(), ['EXT. HARBOR - DAY']); await p.waitForTimeout(250); await t.shot('drawer-cuts');
    // Put back where the cursor is, with its card; one undo sends it to the pile again
    await click(t, 0); await t.press(END); await p.click('.drawer-card >> text=Put back'); await pile(0); eq((await text()).slice(0, 5), ['INT. ATTIC - NIGHT', 'EXT. HARBOR - DAY', 'Gulls. A ferry horn, far off.', 'ANA', 'There. Again.']); await p.click('.cards-toggle'); eq(await p.locator('.card-about').nth(1).inputValue(), 'She sees the boat.'); await p.click('.cards-toggle'); await t.menu('undo'); await cutTab(); await until(async () => !(await text()).includes('There. Again.'), 'out again'); await pile(1);
    // Selecting lines and deleting them; cutting and pasting elsewhere is a move, so it is not in the pile
    await click(t, 1); await t.press(process.platform === 'darwin' ? 'Meta+ArrowLeft' : 'Home'); for (let i = 0; i < 4; i++) await t.press('Shift+ArrowDown'); await t.press('Shift+Meta+ArrowRight'); await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.cut()); await pile(2); await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.paste()); await pile(1); await t.press(`${MOD}+a`); await until(() => p.evaluate(() => getSelection().toString().length > 40), 'all of it selected'); await t.press('Backspace'); await pile(2); eq(await text(), []); await t.menu('undo'); await pile(1);
    // Drag a piece onto the page, after the line it is dropped on
    const drop = async (card, line) => { const e = await p.evaluateHandle(() => new DataTransfer()); const at = await p.locator('.script > p').nth(line).boundingBox(); await p.locator('.drawer-card').nth(card).dispatchEvent('dragstart', { dataTransfer: e }); await p.locator('.script > p').nth(line).dispatchEvent('drop', { dataTransfer: e, clientX: at.x + 30, clientY: at.y + 8 }); }; await drop(0, 0); await pile(0); eq((await text()).slice(0, 2), ['INT. ATTIC - NIGHT', 'EXT. HARBOR - DAY']); await p.locator('.drawer .seg').nth(0).click(); await drop(0, 0); await until(async () => (await text())[1] === 'Her name is Wren', 'an idea on the page'); eq((await cards()).length, 2);
    // Edit and delete an idea; the drawer, Notes and the cards take turns; it all fits when narrow
    const more = async (n, w) => { await p.locator('.drawer-card').nth(n).locator('[aria-label=More]').click(); await p.click(`.menu >> text=${w}`); }; await more(0, 'Edit'); await p.fill('dialog textarea', 'Her name is Wren, or Robin'); await p.click('dialog >> text=Save'); await until(async () => (await cards())[0] === 'Her name is Wren, or Robin', 'edited'); await more(1, 'Delete'); await until(async () => (await cards()).length === 1, 'deleted'); await p.click('.top >> text=Notes'); eq([await p.isVisible('.drawer'), await p.isVisible('.compose')], [false, true]); await open(); eq([await p.isVisible('.drawer'), await p.isVisible('.compose')], [true, false]); await p.click('.cards-toggle'); eq(await p.isVisible('.drawer'), false); await p.click('.cards-toggle');
    await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(760, 700)); await p.waitForTimeout(200); eq(await p.evaluate(() => { const h = document.querySelector('.top'); return h.scrollWidth <= h.clientWidth; }), true); await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1240, 860)); await click(t, 2); await t.press(`${MOD}+a`, 'Backspace'); await cutTab(); await pile(1);
    // All of it is there next time: ideas in every script, cuts only in their own
    await t.saved(); eq(t.errors, []); await t.app.close(); t = await launch(dir); p = t.p; await p.locator('.card-open').first().click(); await p.waitForSelector('.script'); await pile(1); await cutTab(); await p.locator('.drawer-card >> text=Put back').click(); await pile(0); assert((await text()).includes('There. Again.')); await t.press(`${MOD}+a`, 'Backspace'); await pile(1); await p.click('header.top button >> nth=0'); await p.waitForSelector('.home'); await t.fresh(); await open(); await until(async () => (await cards())[0] === 'Her name is Wren, or Robin', 'ideas everywhere'); eq((await tabs())[1], 'Cut pile'); eq(t.errors, []); await t.app.close();
  },

  async review(dir) {
    let t = await launch(dir), { p } = t; await t.fresh(); const toggle = () => p.click('.review-toggle'), found = g => p.locator(`.review [data-group=${g}] .finding > p`).allTextContents(), done = () => until(async () => !/Reading/.test(await p.textContent('.review-status')) && /thing|Nothing/.test(await p.textContent('.review-status')), 'read it all', 40000), text = async () => (await t.lines()).map(l => l[1]).filter(Boolean), card = w => p.locator('.finding', { hasText: w }).first();
    await t.clip(['INT. CLINIC - DAY', '', 'MUSIC: A slow waltz.', '', 'DR SHAH (50s) walks accross teh room. Zarnik sit down.', '', 'DR SHAH', "Ain't nobody coming. Your late.", '', 'ZARNIK', "I dunno, man. I'm gonna wait for my grandad.", '', 'INT. ANA\'S FLAT - NIGHT', '', 'The colour of the sky. The color of the sea. She walked to the the window--', '', 'DOCTOR SHAH', 'It is a splinter.', '', "INT. ANA'S APARTMENT - NIGHT", '', 'Rain.'].join('\n')); await t.press(`${MOD}+v`); await until(async () => (await text()).length > 12, 'pasted');
    // The whole list, from the real checker
    await toggle(); await done(); const story = await found('consistency'), words = await found('words'); assert(story.some(x => /DR SHAH and DOCTOR SHAH|DOCTOR SHAH and DR SHAH/.test(x)) && story.some(x => /FLAT.*APARTMENT|APARTMENT.*FLAT/.test(x)) && story.some(x => /music starts/.test(x)), JSON.stringify(story)); const marks = await p.locator('.review [data-group=words] mark').allTextContents(); for (const w of ['teh', 'accross', 'sit', 'Your', 'walked', 'the the']) assert(marks.includes(w), `${w} not in ${JSON.stringify(marks)}`); for (const w of ['Zarnik', 'gonna', 'dunno', 'grandad', 'colour', 'color', "Ain't", '--']) assert(!marks.includes(w), `${w} is in ${JSON.stringify(marks)}`); await p.waitForTimeout(250); await t.shot('review');
    // Jump, fix, undo; fixes that reach through the whole script
    await card('“teh”').locator('.quote').click(); eq(await p.evaluate(() => getSelection().toString()), 'teh'); await card('“teh”').locator('.fix').first().click(); await until(async () => (await text())[2].includes('across') || (await text())[2].includes('accross the room'), 'fixed'); assert(!(await p.locator('.review mark').allTextContents()).includes('teh')); await t.menu('undo'); await until(async () => (await text())[2].includes('teh room'), 'undone'); await until(async () => (await p.locator('.review mark').allTextContents()).includes('teh'), 'and listed again');
    await p.locator('.finding', { hasText: 'spelled two ways' }).locator('.fix', { hasText: 'Make both DR SHAH' }).click(); await until(async () => !(await text()).includes('DOCTOR SHAH'), 'one doctor'); await p.locator('.finding', { hasText: 'same place' }).locator('.fix').first().click(); await until(async () => new Set((await text()).filter(x => x.includes("ANA'S"))).size === 1, 'one flat'); await t.menu('undo'); await until(async () => new Set((await text()).filter(x => x.includes("ANA'S"))).size === 2, 'one undo');
    // Ignoring, for one and for all, and changing your mind. Typing keeps the list fresh.
    await card('music starts').locator('text=Ignore').click(); await until(async () => !(await found('consistency')).some(x => /music starts/.test(x)), 'ignored'); await card('“accross”').locator('[aria-label=More]').click(); await p.click('.menu >> text=Ignore this word everywhere'); await until(async () => !(await p.locator('.review mark').allTextContents()).includes('accross'), 'word ignored'); assert.match(await p.textContent('.review > button'), /ignored \(2\)/); await click(t, 1); await t.press(END); await t.press('Enter'); await t.type('She sees a recieving dock.'); await until(async () => (await p.locator('.review mark').allTextContents()).includes('recieving'), 'found as you type', 15000);
    await t.saved(); eq(t.errors, []); await t.app.close(); t = await launch(dir); p = t.p; await p.locator('.card-open').first().click(); await p.waitForSelector('.script'); await t.menu('review'); await until(async () => /thing/.test(await p.textContent('.review-status')) && !/Reading/.test(await p.textContent('.review-status')), 'read again', 40000); const m2 = await p.locator('.review mark').allTextContents(); assert(!m2.includes('accross') && m2.includes('teh')); await p.click('.review > button'); await until(async () => (await p.locator('.review mark').allTextContents()).includes('accross'), 'shown again'); await p.click('.top >> text=Notes'); eq(await p.isVisible('.review'), false); await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(760, 700)); await p.waitForTimeout(200); eq(await p.evaluate(() => { const h = document.querySelector('.top'); return h.scrollWidth <= h.clientWidth; }), true); eq(t.errors, []); await t.app.close();
  },

  async storymap(dir) {
    const t = await launch(dir), { p } = t; await t.fresh(); await t.menu('map'); assert.match(await p.textContent('.map'), /couple of scenes/); await t.menu('map'); eq(await p.isVisible('.wall'), false); await click(t, 0);
    for (let i = 0; i < 7; i++) for (const l of [`int. room ${i} ${i % 2 ? 'night' : 'day'}`, 'Something happens here, slowly, and we watch all of it. '.repeat(1 + (i % 3) * 3), `${i % 2 ? 'ana' : 'ben'}: Something to say about it.`]) { await t.type(l); await t.press('Enter'); }
    await p.click('.cards-toggle'); await p.locator('.card-dot').nth(2).click(); await p.click('.menu >> text=Green'); await p.click('.wall-tabs >> text=Story map'); await until(async () => await p.locator('.map-scene').count() === 7, 'seven scenes'); eq(await p.locator('.map-person').count(), 2); eq(await p.locator('.map-person').nth(0).locator('.in').count() + await p.locator('.map-person').nth(1).locator('.in').count(), 7); eq(await p.getAttribute('.map-scene >> nth=2', 'data-color'), 'green'); const w = await p.locator('.map-scene').evaluateAll(e => e.map(x => x.offsetWidth)); assert(w[2] > w[0] * 1.6, String(w)); await p.waitForTimeout(250); await t.shot('storymap');
    await p.locator('.map-scene').nth(4).click(); eq(await p.isVisible('.wall'), false); await t.type('!'); assert((await t.lines()).some(l => l[1] === 'INT. ROOM 4 - DAY!')); await t.press('Backspace'); await t.menu('cards'); eq([await p.isVisible('.wall-grid'), await p.isVisible('.map-box')], [true, false]); await t.menu('map'); eq([await p.isVisible('.wall-grid'), await p.isVisible('.map-box')], [false, true]); await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(760, 700)); await p.waitForTimeout(200); eq(await p.evaluate(() => { const w = document.querySelector('.wall'); return w.scrollWidth <= w.clientWidth; }), true); await t.saved(); eq(t.errors, []); await t.app.close();
  },

  async atonce(dir) {
    const t = await launch(dir), { p } = t, rows = async () => { const m = new Map(); for (const r of await drawn(p)) { const k = r.page * 100 + r.row; m.set(k, (m.get(k) ?? '') + r.text.replace(/\s+/g, '')); } return [...m].sort((a, b) => a[0] - b[0]); };
    // By hand: type two speeches, press the button, and keep writing
    await t.fresh(); for (const l of ['int. car night', 'ana: Turn left here, please, before the bridge.', 'ben: I am turning.']) { await t.type(l); await t.press('Enter'); } await click(t, 3); await t.menu('dual'); const box = i => p.locator('.script > p').nth(i).boundingBox(), level = async (i, j) => { const [a, b] = [await box(i), await box(j)]; return Math.abs(a.y - b.y) < 1 && b.x > a.x + 150; };
    eq(await level(1, 3), true); eq(await p.getAttribute('.dual-button', 'aria-pressed'), 'true'); await click(t, 4); await t.press(END); await t.type(' Look, I am turning right now, all right?'); eq(await level(1, 3), true); await t.press('Enter'); await t.type('ana'); await t.press('Enter'); await t.type('Too late.'); await p.waitForTimeout(200); await t.shot('atonce');
    const [l, r, next] = [await box(2), await box(4), await box(5)]; assert(next.y >= Math.max(l.y + l.height, r.y + 16)); await click(t, 3); await p.click('.dual-button'); eq(await level(1, 3), false); await t.press(`${MOD}+z`); eq(await level(1, 3), true); await click(t, 0); await t.menu('dual'); assert.match(await p.textContent('.toast'), /two speeches/); await t.saved();
    // The screen and the PDF agree row by row, for a long script full of pairs
    let seed = 5; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32, W = 'the door opens and a well-known detective walks in slowly looking tired carrying two-way radios nobody is home'.split(' '), words = n => Array.from({ length: n }, () => W[Math.floor(rnd() * W.length)]).join(' '); let src = '';
    for (let i = 0; i < 30; i++) { src += `INT. ROOM ${i} - DAY\n\n!${words(5 + Math.floor(rnd() * 50))}\n\n`; for (let j = 0; j < 4; j++) src += `${['JAKE', 'MARY (V.O.)'][j % 2]}${j % 2 && rnd() < .7 ? ' ^' : ''}\n${rnd() < .3 ? '(quietly)\n' : ''}${words(1 + Math.floor(rnd() * 50))}\n\n`; }
    const f = path.join(dir, 'pairs.fountain'); writeFileSync(f, src); await t.openFrom(f); await t.menu('import'); await until(async () => (await t.lines()).length > 200, 'imported'); const pdf = await pdfText(await t.exported('export-pdf', path.join(OUT, 'pairs.pdf'))), screen = await rows(), pages = Number(/^\d+/.exec(await t.count())[0]), off = pdf.length - pages; assert(off === 0 || off === 1); assert(await p.locator('.script .dual-right').count() > 40);
    for (let n = 0; n < pages; n++) eq(screen.filter(x => Math.floor(x[0] / 100) === n).map(x => x[1]), pdf[n + off].slice(n ? 1 : 0).map(x => x.replace(/\s+/g, '')), `page ${n + 1}`); const back = readFileSync(await t.exported('export-fountain', path.join(OUT, 'pairs-back.fountain')).then(() => path.join(OUT, 'pairs-back.fountain')), 'utf8'); eq((back.match(/ \^$/gm) ?? []).length, (src.match(/ \^$/gm) ?? []).length); console.log(`  ${pages} pages agree`); eq(t.errors, []); await t.app.close();
  },

  async paper(dir) {
    const t = await launch(dir), { p } = t; await t.fresh(); await t.menu('print'); assert.match(await p.textContent('.toast'), /Write something/); await click(t, 0);
    let src = 'Title: Night Ferry\nAuthor: Me\n\n'; for (let i = 0; i < 25; i++) src += `INT. ROOM ${i} - DAY\n\nSomething *slow* and **heavy** happens, _here_ & there <b>. ${'The rain goes on. '.repeat(i % 9)}\n\nANA\nLook at that.\n\nBEN ^\nNo, you look, and keep on looking.\n\n`;
    const f = path.join(dir, 'x.fountain'); writeFileSync(f, src); await t.openFrom(f); await t.menu('import'); await until(async () => (await t.lines()).length > 100, 'imported'); const pdf = await pdfText(await t.exported('export-pdf', path.join(OUT, 'paper.pdf'))), flat = x => x.map(r => r.map(l => l.replace(/\s+/g, '')));
    // Printing. The system's own print window never opens here: what would have gone to it is caught and read instead.
    await t.app.evaluate(({ app }) => { globalThis.answer = [true, '']; app.on('web-contents-created', (_e, w) => { w.print = (o, done) => { globalThis.asked = o; w.printToPDF({ preferCSSPageSize: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } }).then(b => { globalThis.printed = b.toString('base64'); done(...globalThis.answer); }); }; }); });
    const printed = async () => { await p.evaluate(() => document.querySelector('.toast')?.remove()); await t.app.evaluate(() => { globalThis.printed = ''; }); await t.menu('print'); await until(() => t.app.evaluate(() => globalThis.printed), 'printed', 15000); return Buffer.from(await t.app.evaluate(() => globalThis.printed), 'base64'); };
    eq(flat(await pdfText(await printed())), flat(pdf)); await p.waitForSelector('.toast >> text=Sent to your printer'); eq(await t.app.evaluate(() => [globalThis.asked.silent, globalThis.asked.pageSize]), [false, 'Letter']); await t.app.evaluate(() => { globalThis.answer = [false, 'Print job canceled']; }); await printed(); await p.waitForTimeout(200); eq(await p.locator('.toast').count(), 0); await t.app.evaluate(() => { globalThis.answer = [false, 'Print job failed']; }); await printed(); await p.waitForSelector('.toast.bad'); eq(await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
    // A name on each copy: one file, then several in a folder that already has one of them
    const copies = async names => { await p.evaluate(() => document.querySelector('.toast')?.remove()); await t.menu('export-copies'); await p.fill('dialog textarea', names); await p.click('dialog .primary'); await p.waitForSelector('.toast'); }, one = path.join(dir, 'one.pdf'); await t.saveTo(one); await copies('Ana'); const mine = await pdfText(readFileSync(one)); eq(mine.length, pdf.length); assert(mine.every(pg => pg.at(-1).replace(/\s/g, '') === 'CopyforAna'));
    const folder = path.join(dir, 'copies'); mkdirSync(folder); writeFileSync(path.join(folder, 'Night Ferry (copy for Ana).pdf'), 'mine'); await t.openFrom(folder); await copies('Ana\nBen\nana\nDr. O/Neil'); eq(readdirSync(folder).sort(), ['Night Ferry (copy for Ana) 2.pdf', 'Night Ferry (copy for Ana).pdf', 'Night Ferry (copy for Ben).pdf', 'Night Ferry (copy for Dr. ONeil).pdf']); eq(readFileSync(path.join(folder, 'Night Ferry (copy for Ana).pdf'), 'utf8'), 'mine');
    // The Board on one sheet
    await t.menu('export-board'); await p.waitForSelector('.toast >> text=nothing on the Board'); await p.click('.tabs >> text=Board'); const pic = await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#2a9d8f'; g.fillRect(0, 0, 600, 400); return c.toDataURL('image/png').split(',')[1]; }); await p.setInputFiles('.board input[type=file]', [{ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(pic, 'base64') }]); await p.waitForSelector('.board-picture img[src]');
    await p.click('.board-tag'); await p.click('.menu button >> nth=1'); await p.click('.board .bar >> text=Add note'); await t.type('Cold light, always from the left. <b>'); await p.waitForTimeout(500); const sheet = await t.exported('export-board', path.join(OUT, 'board.pdf')), words = await pdfText(sheet); eq(words.length, 1); const all = words.flat().join(' ').replace(/\s+/g, ''); for (const w of ['NightFerry', 'Coldlight', '<b>', 'INT.ROOM1-DAY']) assert(all.includes(w), `${w} not in ${all}`); assert(sheet.includes('/Subtype /Image') || sheet.includes('/Subtype/Image'), 'no picture in it'); eq(t.errors, []); await t.app.close();
  },

  async suggest(dir) {
    const relay = await startRelay(), [a, b, code] = await two(dir, relay); await join(b, code, 'Ben'); await b.p.waitForSelector('.script'); await until(async () => (await link(a)).includes('Connected') && (await link(b)).includes('Connected'), 'both connected'); const was = await a.lines();
    // Ben suggests: one line reworded and one added. The script stays as it is for both.
    await click(b, 1); await b.menu('suggest'); await b.p.waitForSelector('.suggest-dialog'); eq(await b.p.inputValue('.suggest-row textarea'), was[1][1]); await b.p.fill('.suggest-row textarea', 'Dust hangs in the cold light.'); await b.p.click('[aria-label="Add a line after this one"]'); await b.type('A floorboard gives.'); await b.p.fill('[aria-label=Why]', 'Colder?'); await b.p.waitForTimeout(150); await b.shot('suggest-dialog'); await b.p.click('dialog .primary');
    await b.p.waitForSelector('.suggestion'); eq(await b.lines(), was); await a.p.waitForSelector('.pin >> text=±'); await a.p.click('.pin'); await until(async () => /From Ben/.test(await a.p.textContent('.note-card')), 'it arrives'); eq(await a.p.locator('.suggestion ins').allTextContents(), ['cold ', 'A floorboard gives.']); eq(await a.lines(), was); await a.p.waitForTimeout(300); await a.shot('suggest');
    // Ana accepts, changes her mind, and accepts again
    await a.p.click('.verdict >> text=Accept'); await same(a, b, 'accepted'); eq((await a.lines()).slice(1, 3).map(l => l[1]), ['Dust hangs in the cold light.', 'A floorboard gives.']); await until(async () => await b.p.locator('.pin').count() === 0, 'settled for both'); await a.press(`${MOD}+z`); await until(async () => JSON.stringify(await a.lines()) === JSON.stringify(was), 'undone'); await same(a, b, 'undone for both'); await a.p.waitForSelector('.verdict');
    // Meanwhile the line changes, and she is told
    await click(b, 1); await b.press(END); await b.type(' Still.'); await a.p.waitForSelector('.verdict >> text=changed here since'); await a.p.click('.verdict >> text=Decline'); await until(async () => await b.p.locator('.pin').count() === 0, 'declined'); await same(a, b, 'left alone'); assert((await a.lines())[1][1].endsWith('Still.')); await a.p.click('text=Show done'); await a.p.waitForSelector('.note-card.done >> text=Declined');
    // Nothing different means nothing to suggest
    await b.menu('suggest'); await b.p.click('dialog .primary'); await b.p.waitForSelector('.toast >> text=Nothing was different'); await finish(relay, a, b);
  },

  async betterVoices(dir) {
    // VOICE_KIT is a folder with the real files, laid out as they are online. Without it, only the refusals are checked.
    const kit = process.env.VOICE_KIT, asked = []; let mode = 'bad'; const server = createServer(async (q, r) => { asked.push(q.url); if (mode === 'bad') { r.end('this is not a voice'); return; } const f = path.join(kit, decodeURIComponent(q.url)); if (mode === 'slow') { const b = readFileSync(f); r.write(b.subarray(0, 4e6)); return; } createReadStream(f).pipe(r); }); await new Promise(r => server.listen(0, r)); const at = `--voice-feed=http://localhost:${server.address().port}`;
    let t = await launch(dir, undefined, [at]), { p } = t; await t.fresh(); for (const l of ['int. house night', 'Rain.', 'ana: Hello there, is anyone home?', 'ben: No, nobody at all.']) { await t.type(l); await t.press('Enter'); } await t.menu('voices'); await p.waitForSelector('.better >> text=28 better voices'); await p.waitForTimeout(200); await t.shot('better'); await p.click('.better >> text=Get them'); await p.waitForSelector('.toast.bad'); assert.match(await p.textContent('.toast'), /were not used/); eq(readdirSync(path.join(dir, 'voices')), []); eq(asked, ['/onnx/model_quantized.onnx']);
    eq(await p.evaluate(() => window.api.voiceSay('Hi', 'kokoro:af_heart', 1).then(() => 'spoke', e => /not on this computer/.test(e.message))), true); eq(await p.evaluate(() => window.api.writeAudio('/tmp/pagelamp-should-not-exist', new Uint8Array(3)).then(() => 'wrote', e => /Not allowed/.test(e.message))), true);
    if (!kit) console.log('  real voices SKIPPED (no VOICE_KIT)'); else {
      mode = 'slow'; await p.evaluate(() => document.querySelector('.toast')?.remove()); await p.click('.better >> text=Get them'); await p.waitForSelector('.better progress'); await until(() => p.evaluate(() => document.querySelector('.better progress').value > 0), 'progress'); await p.click('.better >> text=Stop'); await p.waitForSelector('.better >> text=Get them'); eq(readdirSync(path.join(dir, 'voices')), []);
      mode = 'good'; await p.click('.better >> text=Get them'); await p.waitForSelector('.better >> text=are on this computer', { timeout: 30000 }); eq(await p.locator('[aria-label="Voice for ANA"] optgroup').first().locator('option').count(), 28); await p.waitForTimeout(200); await t.shot('better-ready'); await p.click('dialog .primary');
      // Reading with them (the window is muted): every line, in order, and nobody else's voice
      await p.evaluate(() => { window.heard = []; const C = AudioContext.prototype.createBufferSource; AudioContext.prototype.createBufferSource = function () { const s = C.call(this); queueMicrotask(() => heard.push([s.buffer.duration, Math.max(...s.buffer.getChannelData(0).slice(0, 48000).map(Math.abs)), document.querySelector('.reading-bar .now').textContent])); return s; }; speechSynthesis.speak = () => { window.wrong = true; }; }); await click(t, 0); const t0 = Date.now(); await t.menu('read'); await until(() => p.evaluate(() => heard.length > 0), 'first words'); console.log(`  first words after ${Date.now() - t0} ms`); await until(async () => !(await p.isVisible('.reading-bar')), 'read to the end', 40000); const heard = await p.evaluate(() => heard); eq(heard.length, 6); assert(heard.every(h => h[0] > .25 && h[0] < 5 && h[1] > .05), JSON.stringify(heard)); eq(new Set(heard.map(h => h[2])).size, 3); eq(await p.evaluate(() => !!window.wrong), false);
      // Save as audio, then listen to the file
      const out = path.join(OUT, 'read.m4a'); rmSync(out, { force: true }); await t.saveTo(out); await t.menu('export-audio'); await p.click('dialog .primary'); await p.waitForSelector('.toast >> text=Saved read.m4a', { timeout: 40000 }); const sound = await p.evaluate(async b => { const a = await new AudioContext().decodeAudioData(Uint8Array.from(atob(b), c => c.charCodeAt(0)).buffer), d = a.getChannelData(0); let loud = 0; for (let i = 0; i < d.length; i += 97) if (Math.abs(d[i]) > .02) loud++; return [a.duration, loud / (d.length / 97)]; }, readFileSync(out).toString('base64')); const total = heard.reduce((n, h) => n + h[0], 0); console.log(`  ${sound[0].toFixed(1)} s file, ${Math.round(readFileSync(out).length / 1000)} KB`); assert(sound[0] > total && sound[0] < total + 5, `${sound[0]} against ${total}`); assert(sound[1] > .2);
      // Stopping a recording saves nothing. A damaged model is refused, and the voices can be removed.
      rmSync(out); await t.menu('export-audio'); await p.click('dialog .primary'); await p.click('.audio-bar >> text=Stop'); await p.waitForSelector('.toast >> text=Nothing was saved', { timeout: 20000 }); eq(existsSync(out), false); await t.saved(); eq(t.errors, []); await t.app.close(); const m = path.join(dir, 'voices', 'model.onnx'), b = readFileSync(m); b[5000] ^= 1; writeFileSync(m, b); t = await launch(dir, undefined, [at]); p = t.p; eq(await p.evaluate(() => window.api.voiceSay('Hi', 'kokoro:af_heart', 1).then(() => 'spoke', e => /damaged/.test(e.message))), true); eq(existsSync(m), false); eq(await p.evaluate(() => window.api.voiceRemove().then(() => window.api.voiceStatus()).then(s => s.ready)), false); eq(existsSync(path.join(dir, 'voices')), false);
    }
    await t.app.close(); server.closeAllConnections(); server.close();
  },

  async table(dir) {
    const relay = await startRelay(), [a, b, code] = await two(dir, relay), mute = t => t.p.evaluate(() => { window.said = []; speechSynthesis.speak = u => { said.push(u.text); setTimeout(() => u.onend?.(), 40); }; }), now = t => t.p.textContent('.reading-bar .now'), at = t => t.p.evaluate(() => document.querySelector('.reading')?.textContent); await mute(a); await mute(b);
    // Alone: voices read, and wait for me at my lines
    await click(a, 0); await a.menu('table'); await a.p.waitForSelector('dialog'); eq(await a.p.locator('dialog select').count(), 2); await a.p.waitForTimeout(150); await a.shot('table'); await a.p.click('dialog .primary'); await until(async () => /Your line, as ANA/.test(await now(a)), 'my line'); eq(await at(a), 'Did you hear that?'); await a.press('Space'); await until(async () => !(await a.p.isVisible('.reading-bar')), 'to the end'); eq(await a.p.evaluate(() => said), ['Interior.', 'Attic.', 'Night.', 'Dust hangs in the light.', 'No.', 'Something moves.']); const lines = await a.lines();
    // Together: Ben joins, the two apps stay on the same line, and each waits for the other
    await join(b, code, 'Ben'); await b.p.waitForSelector('.script'); await until(async () => (await link(a)).includes('Connected') && (await link(b)).includes('Connected'), 'both connected'); await a.p.evaluate(() => { said.length = 0; }); await click(a, 0); await a.menu('table'); await a.p.selectOption('[aria-label="Who reads BEN?"]', { label: 'Ben' }); await a.p.click('dialog .primary'); await b.p.waitForSelector('.table-invite >> text=You read BEN'); await b.p.waitForTimeout(150); await b.shot('table-invite'); await b.p.click('.table-invite >> text=Join');
    await until(async () => /Your line, as ANA/.test(await now(a)) && /Ana reads ANA/.test(await now(b)), 'both wait for Ana'); eq(await at(b), 'Did you hear that?'); eq(await b.p.isVisible('.reading-bar >> text=Next'), false); await a.p.click('.reading-bar >> text=Next'); await until(async () => /Your line, as BEN/.test(await now(b)) && /Ben reads BEN/.test(await now(a)), 'both wait for Ben'); await b.shot('table-mine'); await b.press('Space'); await until(async () => !(await a.p.isVisible('.reading-bar')) && !(await b.p.isVisible('.reading-bar')), 'over for both'); eq(await a.lines(), lines); eq(await b.lines(), lines); assert((await b.p.evaluate(() => said)).includes('Something moves.'));
    // Ana stops halfway; Ben is told
    await click(a, 2); await a.menu('table'); await a.p.click('dialog .primary'); await b.p.click('.table-invite >> text=Join'); await until(async () => /Ana reads ANA/.test(await now(b)), 'again'); await a.p.click('.reading-bar >> text=Stop'); await b.p.waitForSelector('.toast >> text=has ended'); eq(await b.p.isVisible('.reading-bar'), false); await finish(relay, a, b);
  },

  async shelf(dir) {
    let t = await launch(dir), { p } = t; await t.app.evaluate(({ shell }) => { global.went = []; shell.openExternal = async u => { global.went.push(u); }; }); await p.click('.tabs >> text=Read'); eq(await p.locator('.shelf .film').count(), 7); await p.waitForTimeout(350); await t.shot('shelf');
    const open = async n => { await p.click(`.shelf .film >> text="${n}"`); await p.waitForSelector('.shelf-text p'); }, top = () => p.evaluate(() => { const r = document.querySelector('#read').getBoundingClientRect().top + 60; return [...document.querySelectorAll('.shelf-text p')].find(e => e.getBoundingClientRect().bottom > r)?.textContent; });
    const t0 = Date.now(); await open('A Doll’s House'); console.log(`  139 pages open in ${Date.now() - t0} ms`); await p.waitForTimeout(150); await t.shot('shelf-reader'); eq(await p.evaluate(() => { const r = document.querySelector('#read'); return r.scrollWidth <= r.clientWidth; }), true); await p.selectOption('[aria-label="Go to scene"]', { index: 2 }); await until(async () => /LIVING ROOM - NIGHT/.test(await top()), 'third act'); await p.waitForTimeout(400);
    // It remembers the place, even after closing the app
    await t.press('Escape'); eq(await p.isVisible('.shelf-reader'), false); eq(await p.evaluate(() => document.activeElement.textContent.includes('Doll')), true); await open('A Doll’s House'); await until(async () => /LIVING ROOM - NIGHT/.test(await top()), 'same place'); await p.click('.tabs >> text=Script'); await p.click('.tabs >> text=Read'); eq(await p.isVisible('.shelf-reader'), true); eq(t.errors, []); await t.app.close(); t = await launch(dir); p = t.p; await t.app.evaluate(({ shell }) => { global.went = []; shell.openExternal = async u => { global.went.push(u); }; }); await p.click('.tabs >> text=Read'); await open('A Doll’s House'); await until(async () => /LIVING ROOM - NIGHT/.test(await top()), 'same place next time'); await p.click('.shelf-bar >> text=Back');
    // License and source open in the browser. A copy carries the credit all the way into a PDF.
    await open('Schroedinger’s Cat'); assert.match(await p.textContent('.shelf-reader main'), /A little strong language/); await p.click('.shelf-credit >> text=CC BY 3.0 US'); await p.click('.shelf-credit >> text=Where it comes from'); eq(await t.app.evaluate(() => global.went), ['https://creativecommons.org/licenses/by/3.0/us/', 'https://ideonexus.com/2004/09/06/creative-commons-screenplay-schroedinger%e2%80%99s-cat/']);
    await p.click('.shelf-bar >> text=Open a copy'); await p.waitForSelector('.script'); eq(await p.inputValue('.title'), 'Schroedinger’s Cat (my copy)'); eq((await t.lines())[0], ['scene', 'INT. NOTHINGNESS']); assert.match(await t.count(), /^95 pages/); const pdf = await pdfText(await t.exported('export-pdf', path.join(OUT, 'copy.pdf'))), cover = pdf[0].join(' ').replace(/\s+/g, ''); for (const w of ['RyanSomma', 'CCBY3.0US', 'Changedfromtheoriginal']) assert(cover.includes(w), cover); eq(pdf.length, 96);
    assert.match(await p.evaluate(() => window.api.shelfScript('../main').then(() => 'read', e => String(e))), /not on the shelf/); await p.click('.tabs >> text=Read'); await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(760, 600)); await p.waitForTimeout(200); eq(await p.evaluate(() => { const r = document.querySelector('#read'); return r.scrollWidth <= r.clientWidth; }), true); await t.shot('shelf-small'); eq(t.errors, []); await t.app.close();
  },

  async access(dir) {
    // Every screen, in dark and in light, through a scanner for accessibility problems
    const t = await launch(dir), { p } = t, axe = readFileSync('node_modules/axe-core/axe.min.js', 'utf8'), cdp = await t.app.context().newCDPSession(p), found = []; let screens = 0;
    const scan = async name => { for (const theme of ['dark', 'light']) { await p.evaluate(t => window.api.setSettings({ theme: t }), theme); await p.waitForTimeout(200); await p.evaluate(() => Promise.race([Promise.all(document.getAnimations().map(a => a.finished.catch(() => {}))), new Promise(r => setTimeout(r, 2000))])); await cdp.send('Runtime.evaluate', { expression: `window.axe || (() => { ${axe} })()` }); const v = await p.evaluate(() => window.axe.run(document, { resultTypes: ['violations'] }).then(r => r.violations.flatMap(x => x.nodes.map(n => `${x.id}: ${n.target.join(' ')}`)))); screens++; v.filter(x => x !== 'region: .menu').forEach(x => found.push(`${name}, ${theme}: ${x}`)); /* a pop-up menu belongs to its button, not to a part of the page */ } };
    // A new person: one big button, and everything reachable without a mouse
    eq(await p.textContent('.welcome h1'), 'Welcome to Pagelamp'); eq(await p.evaluate(() => document.activeElement.textContent), 'Write your first script'); await p.waitForTimeout(300); await t.shot('welcome'); await scan('welcome'); await t.menu('where'); await p.waitForSelector('.where'); await p.waitForTimeout(250); await t.shot('where'); await scan('where'); await t.press('Escape'); eq(await p.evaluate(() => document.activeElement.textContent), 'Write your first script');
    await p.click('.welcome >> text=See a finished scene'); await p.waitForSelector('.annotated'); await scan('example'); await p.click('.tabs >> text=Script'); await p.focus('.welcome .primary'); await t.press('Enter'); await p.waitForSelector('.script'); const said = () => p.evaluate(() => [...document.querySelectorAll('.stage [role=status].hidden-text')].map(e => e.textContent).join()); for (const l of ['int. kitchen night', 'Rain. Teh window rattles.', 'ana: Hello there?', 'ben: No.', 'int. garden day', 'Quiet.']) { await t.type(l); await t.press('Enter'); } await click(t, 3); await until(async () => await said() === 'Dialogue', 'says the kind of line'); await click(t, 1); await until(async () => await said() === 'Action', 'and when it changes');
    eq(await p.evaluate(() => [document.querySelectorAll('[role=main]:not([hidden] *), main:not([hidden] *)').length, document.querySelector('.script').getAttribute('role')]), [1, 'textbox']); await scan('script');
    for (const c of ['cards', 'map', 'cast', 'drawer', 'review']) { await t.menu(c); await p.waitForTimeout(c === 'review' ? 2500 : 300); await scan(c); await t.menu(c); await p.waitForTimeout(250); }
    for (const c of ['shortcuts', 'goal', 'colors', 'voices', 'table', 'titlepage', 'versions', 'suggest', 'share', 'join', 'friends', 'start', 'idea', 'export-copies', 'export-audio']) { await t.menu(c); await p.waitForSelector('dialog[open]'); await p.waitForTimeout(250); eq(await p.evaluate(() => !!document.activeElement.closest('dialog')), true, `${c} takes the keyboard`); await scan(c); while (await p.locator('dialog[open]').count()) { await t.press('Escape'); await p.waitForTimeout(120); } }
    await t.menu('replace'); await p.waitForTimeout(200); await scan('find'); await t.press('Escape'); await p.click('.top >> text=Notes'); await p.fill('.compose textarea', 'Louder'); await p.click('text=Add note'); await p.waitForTimeout(300); await scan('notes'); await p.click('.top [aria-label=More]'); await scan('menu'); await t.press('Escape');
    // Arrow keys along the tabs
    await p.focus('.tabs >> text=Script'); await t.press('ArrowRight'); await until(async () => await p.evaluate(() => document.activeElement.textContent) === 'Board', 'Board tab'); eq(await p.getAttribute('.tabs >> text=Board', 'aria-selected'), 'true'); await p.click('.board .bar >> text=Add note'); await t.type('Cold'); await scan('board'); await p.focus('.tabs >> text=Board'); await t.press('ArrowRight'); await p.waitForSelector('.shelf'); await scan('read'); await p.click('.shelf .film >> nth=0'); await p.waitForSelector('.shelf-text p'); await scan('shelf'); await p.focus('.tabs >> text=Read'); await t.press('End'); await p.waitForSelector('.lesson h1'); await scan('learn'); await p.click('.lessons >> text=Scene headings'); await scan('lesson'); await p.click('.lesson .row .primary'); await p.waitForSelector('.practice .script'); await scan('practice');
    // Messages are read out, and the page stays usable with the strongest contrast
    await p.click('.tabs >> text=Script'); await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-contrast', value: 'more' }] }); await p.waitForTimeout(200); await t.shot('contrast'); await scan('more contrast'); await cdp.send('Emulation.setEmulatedMedia', { features: [] }); await p.click('[aria-label="My scripts"]'); await p.waitForSelector('.cards'); await scan('home'); eq([...new Set(found)], []); console.log(`  ${screens} screens scanned`); eq(t.errors, []); await t.app.close();
  },

  async hostile(dir) {
    // Poisoned script files, opened in the real app. It may show junk as plain text, but must stay alive, run nothing and load nothing.
    const { outputFiles } = await build({ entryPoints: ['tests/poison.ts'], bundle: true, write: false, format: 'esm', platform: 'node' }), P = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')), t = await launch(dir), { p } = t, asked = [], spoke = []; p.on('request', r => { if (!/^(app|blob|data):/.test(r.url())) asked.push(r.url()); }); p.on('dialog', d => { spoke.push(d.message()); d.dismiss(); });
    for (let s = 0; s < 14; s++) {
      const d = P.poison(s); d.getMap('meta').set('title', `Poison ${s}`); d.getMap('meta').set('doc', `poison-${s}`); const f = path.join(dir, 'p.pagelamp'); writeFileSync(f, P.writeMergeFile({ doc: `poison-${s}`, state: P.save(d) })); await t.openFrom(f); await t.menu('import'); await until(async () => (await p.inputValue('.title').catch(() => '')) === `Poison ${s}`, `script ${s} opens`);
      for (const c of ['cards', 'map', 'cast', 'review']) { await t.menu(c); await p.waitForTimeout(60); await t.menu(c); } await p.click('.top >> text=Notes'); await p.waitForTimeout(80); await t.menu('board'); await p.waitForTimeout(60); await t.menu('board');
      const n = (await t.lines()).length; await click(t, n - 1); await t.press(END); await t.type(` alive ${s}`); await until(async () => (await t.lines()).some(l => l[1].includes(`alive ${s}`)), `script ${s} can still be written in`); await t.saved();
    }
    eq(await p.evaluate(() => [document.querySelectorAll('.script img, .script script, .script [onclick], .notes img, .wall img[src^=x]').length, typeof window.polluted]), [0, 'undefined']); eq(asked, []); eq(spoke, []); eq(t.errors.filter(e => !/ERR_|Failed to load/.test(e)), []); await t.app.close();
    // The same poison, arriving live from a co-writer while Ana types
    const relay = await startRelay(), [a, b, code] = await two(path.join(dir, 'live'), relay); await join(b, code, 'Ben'); await b.p.waitForSelector('.script'); await until(async () => (await link(a)).includes('Connected') && (await link(b)).includes('Connected'), 'both connected'); await a.saved();
    for (let s = 20; s < 26; s++) { const home = path.join(dir, 'live', 'b', 'scripts'), id = readdirSync(home)[0]; await b.saved(); const d = P.load(readFileSync(path.join(home, id, 'script.bin'))), name = d.getMap('meta').get('doc'); P.poison(s, d); d.getMap('meta').set('doc', name); const f = path.join(dir, `l${s}.pagelamp`); writeFileSync(f, P.writeMergeFile({ doc: name, state: P.save(d) })); await b.openFrom(f); await b.menu('import'); await until(async () => { const x = await b.p.evaluate(() => document.querySelector('.toast')?.textContent ?? ''); return /changes are in/.test(x); }, `poison ${s} sent`, 5000); await b.p.evaluate(() => document.querySelector('.toast')?.remove()); await click(a, (await a.lines()).length - 1); await a.press(END); await a.type(` still here ${s}`); await same(a, b, `in step after ${s}`); assert((await a.lines()).some(l => l[1].includes(`still here ${s}`))); }
    // And a rogue client, which joins with the code and sends raw junk, broken cursors included
    const c = await launch(path.join(dir, 'live', 'c'), relay.url), rogue = await build({ entryPoints: ['tests/rogue.ts'], bundle: true, write: false, format: 'iife', globalName: 'R', platform: 'browser' }); const how = c.p.evaluate(`(async () => { ${rogue.outputFiles[0].text}; return R.attack(${JSON.stringify(code)}, 12); })()`); for (let i = 0; i < 8; i++) { await click(a, (await a.lines()).length - 1); await a.press(END); await a.type(` ana ${i}`); await a.p.waitForTimeout(350); } eq(await how, 'done'); await a.p.waitForTimeout(600);
    await click(a, (await a.lines()).length - 1); await a.press(END); await a.type(' Ana has the last word.'); await until(async () => (await a.lines()).some(l => l[1].includes('Ana has the last word.')), 'Ana can still write'); await until(async () => (await b.lines()).some(l => l[1].includes('Ana has the last word.')), 'and Ben still sees it', 20000); await a.saved(); eq(await a.p.evaluate(() => [...document.querySelectorAll('.script img, .script script, .cursor img')].map(e => e.outerHTML).filter(x => x !== '<img class="ProseMirror-separator" alt="">')), []); /* the editor's own empty spacer is fine */ await a.app.close();
    const again = await launch(path.join(dir, 'live', 'a'), relay.url); await again.p.click('.card-open'); await again.p.waitForSelector('.script'); assert((await again.lines()).some(l => l[1].includes('Ana has the last word.')), 'it was saved'); await again.app.close(); await b.app.close(); await c.app.close(); relay.close();
  },

  async cardsboth(dir) {
    const relay = await startRelay(), [a, b, code] = await two(dir, relay); await a.press('Enter'); await a.type('ext. garden day'); await a.press('Enter'); await a.type('Bees.'); await join(b, code, 'Ben'); await b.p.waitForSelector('.script'); await same(a, b, 'joined'); const about = t => t.p.locator('.card-about').evaluateAll(e => e.map(x => x.value)), heads = t => t.p.locator('.card-head').evaluateAll(e => e.map(x => x.value));
    await a.p.click('.cards-toggle'); await b.p.click('.cards-toggle'); await a.p.locator('.card-about').nth(0).click(); await b.p.locator('.card-about').nth(1).click(); await Promise.all([a.type('Ana writes this one slowly.'), b.type('Ben writes this one.')]); await until(async () => (await about(a))[1] === 'Ben writes this one.' && (await about(b))[0] === 'Ana writes this one slowly.', 'both cards');
    // Ana moves a scene while Ben is writing on its card: his words land on the right one
    await b.type(' More'); await a.press('Escape'); await a.p.locator('.scene-card').nth(0).focus(); await a.press('Alt+ArrowRight'); await until(async () => (await heads(b))[0] === 'EXT. GARDEN - DAY', 'moved for Ben'); await b.press('Escape'); await until(async () => JSON.stringify(await about(a)) === JSON.stringify(await about(b)), 'same cards'); eq(await about(a), ['Ben writes this one. More', 'Ana writes this one slowly.']); await finish(relay, a, b);
  },

  async boards(dir) {
    const relay = await startRelay(), [a, b, code] = await two(dir, relay); const png = (t, c) => t.p.evaluate(c => { const x = document.createElement('canvas'); x.width = 900; x.height = 700; const g = x.getContext('2d'); for (let i = 0; i < 4000; i++) { g.fillStyle = `hsl(${c + Math.random() * 40} 60% ${Math.random() * 90}%)`; g.fillRect(Math.random() * 900, Math.random() * 700, 30, 30); } return x.toDataURL('image/png').split(',')[1]; }, c);
    const add = async (t, name, hue) => t.p.setInputFiles('.board input[type=file]', [{ name, mimeType: 'image/png', buffer: Buffer.from(await png(t, hue), 'base64') }]), tab = (t, n) => t.p.click(`.tabs >> text=${n}`);
    const showing = (t, n) => until(() => t.p.evaluate(n => { const i = [...document.querySelectorAll('.board-picture img')]; return i.length === n && i.every(x => x.complete && x.naturalWidth > 0); }, n), `${n} pictures`, 20000), look = t => t.p.evaluate(() => [...document.querySelectorAll('.board-item')].map(e => [e.dataset.id, e.offsetLeft, e.offsetTop, e.offsetWidth, e.querySelector('textarea')?.value ?? '']).sort());
    await tab(a, 'Board'); await add(a, 'one.png', 10); await showing(a, 1); // on the board before Ben ever joins
    await join(b, code, 'Ben'); await b.p.waitForSelector('.script'); await tab(b, 'Board'); await showing(b, 1); await add(b, 'two.png', 200); await showing(a, 2);
    await b.p.click('.board .bar >> text=Add note'); await b.type('From Ben'); await b.press('Escape'); await until(async () => JSON.stringify(await look(a)) === JSON.stringify(await look(b)) && (await look(a)).length === 3, 'same board');
    await a.p.locator('.board-picture').first().focus(); await a.press('ArrowDown', 'ArrowDown'); await until(async () => JSON.stringify(await look(a)) === JSON.stringify(await look(b)), 'moved for both'); await b.shot('board-shared');
    // By file instead, to someone who has neither
    await tab(a, 'Script'); const f = path.join(dir, 'x.pagelamp'); await a.exported('export-merge', f); const c = await launch(path.join(dir, 'c'), relay.url); await c.openFrom(f); await c.p.click('.home main >> text=Import'); await c.p.waitForSelector('.script'); await tab(c, 'Board'); await showing(c, 2);
    await finish(relay, a, b, c);
  },

  async friends(dir) {
    const relay = await startRelay(), dirs = ['a', 'b', 'c'].map(n => path.join(dir, n)); let [a, b, c] = await Promise.all(dirs.map(d => launch(d, relay.url)));
    const code = await addFriend(a, 'Ana'); eq(await pals(a), ['New friendWaiting for them to add your code']); await a.shot('friends-waiting');
    // Wrong kinds of code are explained, not accepted
    await b.p.click('text=Join a script'); await b.p.fill('[aria-label=Code]', code); assert.match(await b.p.evaluate(() => document.querySelector('[aria-label=Code]').validationMessage), /friend code/); await b.press('Escape');
    await addFriend(b, 'Ben', code); await until(async () => (await pals(a))[0] === 'BenOnline' && (await pals(b))[0] === 'AnaOnline', 'both online'); eq(await b.p.locator('.friend button >> text=Invite').count(), 0); // no script open yet
    // The code is used up: a third person gets nowhere, and is not told anything
    await addFriend(c, 'Cy', code); await c.p.waitForTimeout(1500); eq(await pals(a), ['BenOnline']);
    // Invite from a script that was never shared; Ben says yes
    await a.p.click('dialog.friends >> text=Done'); await a.fresh(); await a.type('int. attic night'); await a.press('Enter'); await a.type('Dust.'); await a.p.fill('.title', 'The Attic'); await a.press('Enter');
    await a.p.click('.friends-button'); await a.p.click('.friend >> text=Invite'); await until(() => a.p.evaluate(() => !!document.querySelector('.toast')?.matches(':popover-open')), 'the message shows'); await a.shot('friends-toast'); await b.p.waitForSelector('.invite'); assert.match(await b.p.textContent('.invite'), /The Attic.*Ana invited you/); await b.shot('friends-invite'); eq((await b.p.evaluate(() => window.api.list())).length, 0); // nothing happens until he accepts
    await b.p.click('.invite >> text=Join'); await b.p.waitForSelector('.script'); await a.p.click('dialog.friends >> text=Done'); await same(a, b, 'joined by invitation'); await until(async () => (await link(a)).includes('Connected with Ben'), 'connected'); await b.type(' From Ben.'); await same(a, b, 'writing together');
    const log = JSON.stringify(relay.log); for (const secret of [code, code.slice(7), 'Ana', 'Attic', 'ATTIC']) { const at = log.search(new RegExp(secret.length > 6 ? secret : `(?<![\\w+/=-])${secret}(?![\\w+/=-])`)); assert(at < 0, `the relay learned ${secret}: ${log.slice(Math.max(0, at - 30), at + 30)}`); } // three letters can turn up by chance inside scrambled text, but not as a word
    // Ben leaves; Ana sees it, and an invitation waits for him
    await b.app.close(); await a.p.click('.friends-button'); await until(async () => (await pals(a))[0] === 'BenOffline', 'offline'); await a.p.click('dialog.friends >> text=Done'); await a.menu('new'); await until(async () => (await a.p.inputValue('.title')) === 'Untitled script', 'new script'); await a.type('int. barn day'); await a.p.fill('.title', 'The Barn'); await a.press('Enter');
    await a.menu('share'); await a.p.waitForSelector('.share-friends'); await a.shot('share-friends'); await a.p.click('.share-friends >> text=Ben'); await a.p.waitForSelector('.share .code'); await a.p.click('.share >> text=Done'); await a.p.click('.friends-button'); await until(async () => (await pals(a))[0] === 'BenOffline · invitation waiting', 'queued'); await a.saved();
    b = await launch(dirs[1], relay.url); await until(async () => /1 invite/.test(await b.p.textContent('.friends-button')), 'delivered later'); await until(async () => (await pals(a))[0] === 'BenOnline', 'delivered once'); await b.p.click('.friends-button'); await b.p.click('.invite >> text=No thanks'); eq(await b.p.locator('.invite').count(), 0);
    // Appear offline, a name of my own for him, and removing
    await b.p.click('dialog.friends >> text=Appear offline'); await until(async () => (await pals(a))[0] === 'BenOffline', 'hidden'); await b.p.click('dialog.friends >> text=Appear offline'); await until(async () => (await pals(a))[0] === 'BenOnline', 'back');
    await a.p.click('.friend [aria-label^=Options]'); await a.p.click('.menu >> text=Change name'); await a.p.fill('dialog >> [aria-label="What do you call them?"]', 'Benny'); await a.press('Enter'); await until(async () => (await pals(a))[0] === 'BennyOnline', 'renamed'); await a.shot('friends');
    await a.p.click('.friend [aria-label^=Options]'); await a.p.click('.menu >> text=Remove'); await a.p.locator('dialog', { hasText: 'Remove Benny' }).locator('.primary').click(); await until(async () => (await pals(a)).length === 0, 'removed'); await until(async () => (await pals(b))[0] === 'AnaOffline', 'gone for Ben');
    await finish(relay, a, b, c);
  },

  async colors(dir) {
    const t = await launch(dir), { p } = t; await t.fresh(); for (const l of ['int. barn day', 'Hay.', 'ext. pond night', 'Frogs.', 'int. barn night', 'Dark.']) { await t.type(l); await t.press('Enter'); }
    const colors = () => p.locator('.script > p[data-el=scene]').evaluateAll(e => e.map(x => x.dataset.color ?? '')), dots = () => p.locator('.scenes li').evaluateAll(e => e.map(x => x.querySelector('.scene-dot')?.dataset.color ?? '')), pick = async s => { await p.click('.color-button'); await p.locator('.menu button', { hasText: s }).first().click(); };
    const before = await t.lines(), pages = await t.count(); await click(t, 0); await pick('Red'); eq(await colors(), ['red', '', '']); eq(await dots(), ['red', '', '']); await t.press(`${MOD}+z`); eq(await colors(), ['', '', '']); await t.press(`${MOD}+Shift+z`); eq(await colors(), ['red', '', '']);
    await t.press(END); await p.selectOption('[aria-label="Time of day"]', 'LATER'); eq((await colors())[0], 'red'); await p.selectOption('[aria-label="Time of day"]', 'DAY');
    await pick('by location'); const by = await colors(); assert(by[0] === by[2] && by[0] !== by[1] && by.every(Boolean)); await p.click('.scenes li:nth-child(1) button'); await t.shot('colors'); await drag(t, 1, 0, false); eq(await dots(), [by[1], by[0], by[0]]); await drag(t, 0, 1, true); eq(await dots(), by);
    eq(await t.lines(), before); eq(await t.count(), pages); const f = readFileSync; for (const [c, x] of [['export-fountain', 'fountain'], ['export-fdx', 'fdx']]) { const g = path.join(OUT, 'colors.' + x); assert(!/red|orange|color/i.test((await t.exported(c, g)).toString()), 'color leaked into ' + x); }
    await t.saved(); await p.click('[aria-label="My scripts"]'); await p.click('.card-open'); await p.waitForSelector('.script'); eq(await colors(), by); await click(t, 0); await pick('Clear all'); eq(await colors(), ['', '', '']);
    eq(t.errors, []); await t.app.close();
  },

  async moving(dir) {
    const relay = await startRelay(), [a, b, code] = await two(dir, relay); await a.press('Enter'); await a.type('ext. garden day'); await a.press('Enter'); await a.type('Bees.'); await a.press('Enter'); await a.type('int. cellar night'); await a.press('Enter'); await a.type('Jars.');
    await join(b, code, 'Ben'); await b.p.waitForSelector('.script'); await same(a, b, 'joined'); const N = ['INT. ATTIC - NIGHT', 'EXT. GARDEN - DAY', 'INT. CELLAR - NIGHT']; eq(await headings(a), N);
    // By mouse, with undo and redo, then by keyboard
    const was = await a.lines(); await drag(a, 2, 0, false); eq(await headings(a), [N[2], N[0], N[1]]); await same(a, b, 'dragged up'); await a.press(`${MOD}+z`); eq(await a.lines(), was); await a.press(`${MOD}+Shift+z`); eq(await headings(a), [N[2], N[0], N[1]]);
    await drag(a, 0, 2, true); eq(await headings(a), N); await same(a, b, 'dragged down'); await a.p.locator('.scenes button').nth(1).focus(); await a.press('Alt+ArrowUp'); eq(await headings(a), [N[1], N[0], N[2]]); await a.press('Alt+ArrowDown'); eq(await headings(a), N); await a.shot('scenes');
    // Ben is typing in a scene while Ana moves it: his cursor and words go with it
    await same(a, b, 'before'); await click(b, 8); await b.press(END); await b.type(' Many'); await drag(a, 1, 0, false); await until(async () => (await headings(b))[0] === N[1], 'moved on b'); await b.type(' bees.'); await same(a, b, 'typing through a move'); eq((await a.lines())[1], ['action', 'Bees. Many bees.']);
    // Apart: Ben writes in a scene that Ana moves meanwhile
    await b.p.context().setOffline(true); await until(async () => (await link(a)).includes('Waiting'), 'apart'); await click(b, 1); await b.press(END); await b.type(' And a wasp.'); await drag(a, 0, 2, true); eq(await headings(a), [N[0], N[2], N[1]]); await a.p.waitForTimeout(100); await b.p.context().setOffline(false); await same(a, b, 'back together');
    const l = await a.lines(); eq(l.at(-1), ['action', 'Bees. Many bees. And a wasp.']); eq(l.filter(x => x[0] === 'scene').length, 3);
    await finish(relay, a, b);
  },

  async reading(dir) {
    const t = await launch(dir), { p } = t; await t.fresh(); for (const l of ['int. house night', 'Rain.', 'ana: Hello there. Anyone?', 'ben: No.']) { await t.type(l); await t.press('Enter'); } await t.press('Enter'); await t.type('Silence.');
    // This computer's own voices work (played at zero volume)
    // NO_VOICE=1 skips only this, for when the computer's sound is busy or stuck
    if (process.env.NO_VOICE) console.log('  live voice check SKIPPED'); else { const real = await p.evaluate(async () => { for (let i = 0; i < 40 && !speechSynthesis.getVoices().length; i++) await new Promise(r => setTimeout(r, 50)); const v = speechSynthesis.getVoices().filter(v => v.localService), u = new SpeechSynthesisUtterance('Hi'); window.keep = u; u.volume = 0; u.voice = v[0]; const how = await Promise.race([new Promise(r => { u.onend = () => r('spoke'); u.onerror = e => r(e.error); speechSynthesis.speak(u); }), new Promise(r => setTimeout(() => r('silent'), 6000))]); return [v.length, how]; }); console.log(`  ${real[0]} voices on this computer, test voice: ${real[1]}`); assert(real[0] > 0); eq(real[1], 'spoke'); }
    await p.evaluate(() => { window.said = []; speechSynthesis.speak = u => { said.push([u.text, u.voice?.voiceURI]); window.last = u; if (!window.stuck) setTimeout(() => u.onend?.(), 60); }; });
    await click(t, 0); await t.menu('read'); await until(async () => (await p.evaluate(() => said.length)) >= 6 && !(await p.isVisible('.reading-bar')), 'read to the end'); const said = await p.evaluate(() => said);
    eq(said.map(x => x[0]), ['Interior.', 'House.', 'Night.', 'Rain.', 'Hello there.', 'Anyone?', 'No.', 'Silence.']); eq(new Set([said[0][1], said[4][1], said[6][1]]).size, 3); eq(said[4][1], said[5][1]); eq(said[0][1], said[7][1]); eq(await p.locator('.reading').count(), 0);
    // The computer's sound never answers: say so, and stop waiting
    await p.evaluate(() => { window.stuck = true; window.realTimeout = window.setTimeout; window.setTimeout = (f, n, ...x) => window.realTimeout(f, n > 7000 ? 300 : n, ...x); }); await click(t, 1); await t.menu('read'); await p.waitForSelector('.toast.bad'); assert.match(await p.textContent('.toast'), /not responding/); eq(await p.isVisible('.reading-bar'), false); await p.evaluate(() => { window.setTimeout = window.realTimeout; window.stuck = false; document.querySelector('.toast')?.remove(); });
    // Pause, resume, typing meanwhile, own choice of voice remembered
    await p.evaluate(() => { said.length = 0; window.stuck = true; }); await click(t, 3); await t.menu('read'); await until(async () => (await p.textContent('.reading')) === 'Hello there. Anyone?', 'marked'); await t.shot('reading'); await p.click('.reading-bar >> text=Pause'); await p.click('.reading-bar >> text=Resume'); eq(await p.evaluate(() => said.map(x => x[0])), ['Hello there.', 'Hello there.']);
    await p.click('.reading-bar >> text=Voices'); await p.waitForSelector('dialog'); await t.shot('voices'); const pick = await p.locator('[aria-label="Voice for BEN"] option').last().getAttribute('value'); await p.selectOption('[aria-label="Voice for BEN"]', pick); await p.click('dialog .primary'); await p.waitForSelector('dialog', { state: 'detached' }); await p.evaluate(() => { window.stuck = false; last.onend(); }); await until(async () => !(await p.isVisible('.reading-bar')), 'done'); eq((await p.evaluate(() => said)).find(x => x[0] === 'No.')[1], pick);
    await p.evaluate(() => { window.stuck = true; }); await click(t, 1); await t.menu('read'); await p.waitForSelector('.reading'); await p.click('[role=tab] >> text=Learn'); await p.click('[role=tab] >> text=Script'); eq(await p.isVisible('.reading-bar'), false); // stops when you leave
    await t.saved(); eq((await p.evaluate(() => window.api.list()))[0].voices.BEN, pick); eq(t.errors, []); await t.app.close();
  },

  async presets(dir) {
    // Opened by double-clicking a file, then every way out
    const f = path.join(dir, 'My Play.fountain'); writeFileSync(f, 'Title: My Play\nAuthor: Zelda Quill\nContact: z@quill.test\n\nINT. A - DAY\n\nHi.\n\nJO\nHello.\n\nEXT. B - NIGHT\n\nBye.\n');
    const t = await launch(path.join(dir, 'd'), null, [f]), { p } = t; await p.waitForSelector('.script'); eq(await p.inputValue('.title'), 'My Play');
    await click(t, 1); await p.click('.top >> text=Notes'); await p.fill('.compose textarea', 'Cut this?'); await p.click('text=Add note'); await p.waitForSelector('.pin');
    const save = async (label, more) => { const g = path.join(OUT, `preset-${label.replace(/\W+/g, '-')}.pdf`); rmSync(g, { force: true }); await t.app.evaluate(({ dialog }, g) => { dialog.showSaveDialog = async (_w, o) => { global.suggested = o.defaultPath; return { canceled: false, filePath: g }; }; }, g); await p.evaluate(() => document.querySelector('.toast')?.remove()); await p.click('.top >> text=Export'); if (label === 'PDF') { await t.shot('export-menu'); assert(await p.evaluate(() => [...document.querySelectorAll('.menu button')].every(b => b.scrollWidth <= b.clientWidth && b.scrollHeight <= b.clientHeight + 1)), 'menu text spills out'); } await p.locator('.menu button', { hasText: label }).first().click(); if (more) await more(); await p.waitForSelector('.toast'); const bytes = readFileSync(g); return [await pdfText(bytes), await t.app.evaluate(() => global.suggested), bytes.toString('latin1')]; };
    let [d, name] = await save('PDF'); eq(d[0].slice(0, 3), ['MY PLAY', 'written by', 'Zelda Quill']); const script = d[1]; assert(name.endsWith('My Play.pdf'));
    [d, name] = await save('PDF for actors', async () => { await p.waitForSelector('dialog select'); await p.selectOption('dialog select', 'JO'); await p.click('dialog .primary'); }); assert(name.endsWith('My Play (jo).pdf')); eq(d[1].filter(x => /INT|EXT/.test(x)).map(x => x.replace(/\s/g, '')), ['1INT.A-DAY1', '2EXT.B-NIGHT2']);
    let raw; [d, name, raw] = await save('PDF for a contest'); eq(d[0], ['MY PLAY']); eq(d[1], script); assert(!/zelda|quill/i.test(JSON.stringify(d) + raw + name));
    [d] = await save('PDF for me'); eq(d[1], script); assert(d[2].join(' ').includes('Cut this?') && d[2].some(x => x.startsWith('p. 1')), JSON.stringify(d[2]));
    // Another file while the app is already open
    const g = path.join(dir, 'Other.fountain'); writeFileSync(g, 'INT. Z - DAY\n\nZed.\n'); await t.saved(); await t.app.evaluate(({ app }, g) => app.emit('open-file', { preventDefault() {} }, g), g); await until(async () => (await p.inputValue('.title')) === 'Other', 'second file');
    eq(t.errors, []); await t.app.close();
  },

  async learn(dir) {
    let t = await launch(dir), { p } = t;
    // A long script, cursor and scroll somewhere in the middle
    const f = path.join(dir, 'x.fountain'); writeFileSync(f, Array.from({ length: 30 }, (_, i) => `INT. ROOM ${i} - DAY\n\nThing ${i} happens here.\n\nJAKE\nLine ${i}.\n`).join('\n')); await t.openFrom(f); await p.click('text=Import'); await p.waitForSelector('.script'); await t.saved();
    await p.click('.scenes li:nth-child(17) button'); await p.waitForTimeout(600); // it glides there
    const lines = () => p.evaluate(() => [...document.querySelectorAll('#app .script > p')].map(e => e.textContent)), where = () => p.evaluate(() => { const s = getSelection(), r = document.querySelector('#app .scroller'); return [r.scrollTop, s.anchorNode?.textContent, s.anchorOffset, document.activeElement.className.includes('script')]; });
    const before = await lines(), spot = await where(); assert(spot[0] > 1000 && spot[3]);
    const file = async () => { const d = (await p.evaluate(() => window.api.list()))[0]; return [d.updated, d.pages, d.title]; }; await until(async () => Date.now() - (await file())[0] > 1500, 'the save after importing'); const saved = await file();
    await p.click('[role=tab] >> text=Learn'); await p.waitForSelector('.lesson h1'); await t.shot('learn');
    await t.type('nothing should reach the script'); await p.click('[role=tab] >> text=Script'); eq(await where(), spot); eq(await lines(), before);
    // Practice: fix a broken heading, format only
    await p.click('[role=tab] >> text=Learn'); eq(await p.textContent('.progress'), '0 of 44 lessons done. Take them in any order.');
    await p.click('.lessons >> text=Scene headings'); await p.click('.lesson .row .primary'); await p.waitForSelector('.practice .script'); eq(await p.locator('.checks .ok').count(), 0);
    await t.type('int. moon base'); eq(await p.locator('.checks .ok').count(), 2); await t.type(' - night'); await until(async () => (await p.textContent('.verdict')).includes('looks right'), 'verdict'); await t.shot('practice');
    await t.press(`${MOD}+z`); await t.menu('undo'); eq(await lines(), before); // undo stays on the practice page
    await p.click('text=Start over'); eq(await p.locator('.checks .ok').count(), 0); eq(await file(), saved); await t.menu('export-merge').catch(() => {}); // a script command from the menu goes back to the script
    await until(async () => p.evaluate(() => document.querySelector('#learn').hidden), 'back on script'); eq(await lines(), before); eq((await p.evaluate(() => window.api.list())).length, 1);
    // Every lesson opens, fits, and its practice page works
    await p.click('[role=tab] >> text=Learn');
    const n = await p.locator('.lessons ul button').count(); eq(n, 49); // the guide, 44 lessons, 4 scenes
    for (const w of [760, 900, 1100, 1200, 1225, 1230, 1235, 1240, 1400]) { await t.app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setSize(w, 860), w); await until(() => p.evaluate(() => { const m = document.querySelector('.lesson'); return m.scrollWidth <= m.clientWidth && [...m.querySelectorAll('figure')].every(f => f.scrollWidth <= f.clientWidth + 1); }), `lessons to fit at ${w}`, 3000); } await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1240, 860));
    for (let i = 0; i < n; i++) { if (await p.locator('.practicing').count()) await p.click('text=Back to the lesson'); await p.locator('.lessons ul button').nth(i).click(); assert(await p.evaluate(() => { const m = document.querySelector('.lesson'); return m.scrollWidth <= m.clientWidth && [...m.querySelectorAll('figure')].every(f => f.scrollWidth <= f.clientWidth + 1); }), `lesson ${i} overflows`); if (i > 0 && i < 45) { await p.click('.lesson .row .primary'); await p.waitForSelector('.practice .script'); assert(await p.locator('.checks li').count() > 0); } }
    // The quick guide: from the script's menu, and on to a lesson
    if (await p.locator('.practicing').count()) await p.click('text=Back to the lesson'); await p.click('[role=tab] >> text=Script'); await p.click('[aria-label=More]'); await p.click('.menu >> text=When to use what'); await p.waitForSelector('.guide'); await t.shot('guide'); await p.click('.guide button >> text=Time jumps'); eq(await p.textContent('.lesson h1'), 'When to start a new scene');
    // Example scene, notes lined up and not overlapping, then a copy of my own
    await p.click('.lessons >> text=Lane Six'); await p.waitForTimeout(200); await t.shot('example');
    const tops = await p.evaluate(() => [...document.querySelectorAll('.margin li')].map(e => { const r = e.getBoundingClientRect(); return [r.top, r.bottom]; })); for (let i = 1; i < tops.length; i++) assert(tops[i][0] >= tops[i - 1][1], 'notes overlap');
    await p.click('text=Open a copy'); await until(async () => (await p.inputValue('.title')) === 'Lane Six (my copy)', 'copy'); await click(t, 1); await t.press(END); await t.type(' Mine now.'); await t.saved(); assert(await p.evaluate(() => document.querySelector('#learn').hidden));
    await p.click('[role=tab] >> text=Learn'); assert(!(await p.textContent('.sample-text')).includes('Mine now')); eq((await p.evaluate(() => window.api.list())).length, 2);
    // Progress survives a restart
    await p.click('.lessons >> text=Say less'); await p.click('text=Mark as done'); await p.waitForTimeout(150); await t.app.close(); eq(t.errors, []);
    t = await launch(dir); p = t.p; await p.click('[role=tab] >> text=Learn'); assert.match(await p.textContent('.progress'), /^2 of 44/); await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(760, 640)); await p.waitForTimeout(200); await t.shot('learn-narrow');
    for (let i = 0; i < 49; i++) { await p.locator('.lessons ul button').nth(i).click(); assert(await p.evaluate(() => { const m = document.querySelector('.lesson'); return m.scrollWidth <= m.clientWidth && [...m.querySelectorAll('figure')].every(f => f.scrollWidth <= f.clientWidth + 1); }), `lesson ${i} is cut off in a small window`); }
    eq(t.errors, []); await t.app.close();
  },

  async hints(dir) {
    let t = await launch(dir), { p } = t; await t.fresh();
    const dots = () => p.locator('.hint').evaluateAll(e => e.map(x => x.dataset.hint)), settle = () => p.waitForTimeout(450);
    await t.type('int. cellar'); await settle(); eq(await dots(), []); // never on the line being typed
    await t.press('Enter'); await settle(); eq(await dots(), ['no-time']);
    await t.type('She counts the jars on the shelf and there is one more than there was yesterday. '.repeat(4)); await t.press('Enter'); await settle(); eq(await dots(), ['no-time', 'long-action']);
    const was = await t.lines(); await p.click('[data-hint=no-time]'); await p.waitForSelector('.hint-card'); await t.shot('hint'); await p.keyboard.press('Escape'); await t.type('Still typing.'); eq((await t.lines()).slice(0, 2), was.slice(0, 2)); eq((await t.lines()).at(-1)[1], 'Still typing.');
    // Fixing it makes it go; dismissing keeps it gone, even after lines move and a restart
    await click(t, 0); await t.press(END); await p.selectOption('[aria-label="Time of day"]', 'NIGHT'); await click(t, 2); await settle(); eq(await dots(), ['long-action']);
    await p.click('[data-hint=long-action]'); await p.click('text=Dismiss'); await settle(); eq(await dots(), []);
    await click(t, 0); await t.press(END, 'Enter'); await t.type('A new line above.'); await t.press('Enter'); await t.type('ext. garden'); await t.press('Enter'); await settle(); eq(await dots(), ['no-time']); await t.saved();
    await t.app.close(); t = await launch(dir); p = t.p; await p.click('.card-open'); await p.waitForSelector('.script'); await p.waitForTimeout(500); eq(await p.locator('.hint').evaluateAll(e => e.map(x => x.dataset.hint)), ['no-time']);
    // From a hint, and from the toolbar, to the matching lesson
    await p.click('.hint'); await p.click('text=See the lesson'); await until(async () => (await p.textContent('.lesson h1')) === 'Headings with a piece missing', 'lesson from hint'); await p.click('[role=tab] >> text=Script');
    for (const [b, title] of [['[data-el-button=paren]', 'Parentheticals'], ['[data-el-button=transition]', 'Transitions'], ['[data-el-button=action]', 'Action lines']]) { await until(async () => { await p.mouse.move(600, 500); await p.hover(b); await p.waitForTimeout(450); return p.locator('.tip button').count(); }, 'explanation'); if (title === 'Parentheticals') await t.shot('tooltip'); await until(async () => { if (await p.evaluate(() => document.querySelector('#learn')?.hidden !== false)) { await p.mouse.move(600, 500); await p.hover(b); await p.waitForTimeout(450); await p.hover('.tip button', { timeout: 500 }); await p.waitForTimeout(400); await p.click('.tip button', { timeout: 500 }); } return (await p.textContent('.lesson h1')) === title; }, title); await p.click('[role=tab] >> text=Script'); }
    // One kind can be hidden on its own
    await p.locator('.script > p').last().click(); await p.keyboard.press(END); await p.keyboard.press('Enter'); await p.keyboard.type('Bo is sitting on a wall.'); await p.keyboard.press('Enter'); await p.waitForSelector('[data-hint=slow-verb]'); await p.click('[data-hint=slow-verb]'); await t.shot('hint-kind'); await p.click('text=Hide this kind'); await p.waitForTimeout(450); eq(await p.locator('.hint').evaluateAll(e => e.map(x => x.dataset.hint)), ['no-time']);
    // One switch
    await p.click('[aria-label=More]'); await p.click('.menu >> text=Show hints'); await p.waitForTimeout(450); eq(await p.locator('.hint').count(), 0); await t.app.close(); t = await launch(dir); p = t.p; await p.click('.card-open'); await p.waitForSelector('.script'); await p.waitForTimeout(500); eq(await p.locator('.hint').count(), 0);
    eq(t.errors, []); await t.app.close();
  },

  async public(dir) {
    const none = { url: undefined, close() {} }, [a, b, code] = await two(dir, none), t0 = Date.now(); await join(b, code, 'Ben'); await b.p.waitForSelector('.script', { timeout: 40000 }); console.log(`  joined over public relays in ${Date.now() - t0} ms`);
    await until(async () => (await link(a)).includes('Connected with Ben'), 'connected'); await click(b, 1); await b.press(END); await b.type(' Hello from Ben.'); await same(a, b, 'typing');
    await b.app.close(); const b2 = await launch(path.join(dir, 'b')), t1 = Date.now(); await b2.p.click('.card-open'); await b2.p.waitForSelector('.script'); await until(async () => (await link(b2)).includes('Connected with Ana'), 'reconnect', 40000); console.log(`  reconnected in ${Date.now() - t1} ms`);
    await finish(none, a, b2);
  },

  async live(dir) {
    const relay = await startRelay(), [a, b, code] = await two(dir, relay);
    await b.p.click('text=Join a script'); await b.p.waitForSelector('dialog'); await b.p.fill('[aria-label=Code]', code.slice(0, -2) + 'ZZ'); eq(await b.p.evaluate(() => document.querySelector('[aria-label=Code]').checkValidity()), false); await b.press('Escape');
    const t0 = Date.now(); await join(b, code, 'Ben'); await b.p.waitForSelector('.script'); console.log(`  joined in ${Date.now() - t0} ms`);
    eq(await b.lines(), await a.lines());
    await until(async () => (await link(a)).includes('Connected with Ben') && (await link(b)).includes('Connected with Ana'), 'both connected');
    assert(!JSON.stringify(relay.log).includes(code) && !JSON.stringify(relay.log).includes('ATTIC') && !JSON.stringify(relay.log).includes('Ana'), 'the relay learned something private');
    // Both typing at once, in different lines and then the same line
    await click(a, 1); await a.press(END); await click(b, 6); await b.press(END);
    await Promise.all([a.type(' A long slow creak from Ana.'), b.type(' A quick thud from Ben.')]); await same(a, b, 'different lines');
    eq((await a.lines())[1][1], 'Dust hangs in the light. A long slow creak from Ana.'); eq((await a.lines())[6][1], 'Something moves. A quick thud from Ben.');
    await click(b, 1); await b.press(process.platform === 'darwin' ? 'Meta+ArrowLeft' : 'Home'); await click(a, 1); await a.press(END);
    await Promise.all([a.type(' ANAWASHERE'), b.type('BENWASHERE ')]); await same(a, b, 'same line'); const l = (await a.lines())[1][1]; assert(l.startsWith('BENWASHERE ') && l.endsWith(' ANAWASHERE'), l);
    // Cursors, and no effect on layout
    await until(() => a.p.evaluate(() => document.querySelector('.cursor')?.textContent === 'Ben'), "Ben's cursor"); await a.shot('cowrite');
    const tops = t => t.p.evaluate(() => [...document.querySelectorAll('.script > p')].map(e => [e.offsetTop, e.offsetHeight])); eq(await tops(a), await tops(b));
    // Undo is only mine
    await a.press(`${MOD}+z`); await same(a, b, 'undo'); assert((await a.lines())[1][1].startsWith('BENWASHERE ')); assert(!(await a.lines())[1][1].includes('ANAWASHERE'));
    // Undoing a new line I made keeps what my partner wrote on it
    await a.press(END, 'Enter'); await same(a, b, 'new line'); await click(b, 2); await b.type('Ben writes here.'); await same(a, b, 'on it'); await a.press(`${MOD}+z`); await same(a, b, 'undo line'); assert(JSON.stringify(await a.lines()).includes('Ben writes here.'));
    // Title travels too, and plain typing converts for both
    const untouched = await b.lines(); await b.p.fill('.title', 'The Attic'); await b.press('Enter'); eq(await b.lines(), untouched); await until(async () => (await a.p.inputValue('.title')) === 'The Attic', 'title');
    // Notes
    await click(a, 1); await a.p.click('text=Notes'); await a.p.selectOption('.compose select', { label: 'For Ben' }); await a.p.fill('.compose textarea', 'Shorter?'); await a.p.click('text=Add note');
    await b.p.waitForSelector('.pin'); await b.p.click('.pin'); await until(async () => (await b.p.textContent('.note-card')).includes('From Ana, for you'), 'note'); assert.match(await b.p.textContent('.compose .quote'), /^On: \S/); await b.p.waitForTimeout(350); eq(await b.p.evaluate(() => { const s = document.querySelector('.scroller'), q = document.querySelector('.compose .quote').getBoundingClientRect(), n = document.querySelector('.notes'); return [s.scrollWidth <= s.clientWidth, q.height > 10, n.scrollTop]; }), [true, true, 0]); await b.shot('notes');
    // Ben answers. A reply he is still writing survives Ana's changes, and hers arrives.
    await b.p.click('.note-card >> text=Reply'); await b.type('Maybe half'); await click(a, 1); await a.press(END); await a.type(' More.'); await same(a, b, 'typing meanwhile'); await b.p.waitForTimeout(200); await b.type(' of it?'); eq(await b.p.inputValue('.reply-box'), 'Maybe half of it?'); await b.press('Enter');
    await until(async () => (await a.p.locator('.reply').count()) === 1, 'reply'); assert.match(await a.p.textContent('.toast'), /Ben replied to a note/); eq(await a.p.textContent('.reply p'), 'Maybe half of it?'); await a.p.click('.note-card >> text=Reply'); await a.type('Done that.'); await a.p.click('.answer >> text=Send'); await until(async () => (await b.p.locator('.reply p').allTextContents()).join() === 'Maybe half of it?,Done that.', 'thread'); await b.shot('replies');
    await a.p.locator('.reply').nth(1).hover(); await a.p.click('[aria-label="Delete my reply"]'); await until(async () => (await b.p.locator('.reply').count()) === 1, 'taken back'); eq(await a.p.locator('.reply-remove').count(), 0);
    await b.p.click('.note-card >> text=Done'); await until(async () => (await a.p.locator('.pin').count()) === 0, 'note done');
    eq(await a.p.locator('.changed').count(), 0); // live typing is not "what changed"
    // One closes; the other is told. Reopening reconnects on its own.
    await b.app.close(); await until(async () => (await link(a)).includes('Waiting'), 'waiting'); await click(a, 0); await a.press(END, 'Enter'); await a.type('While Ben was away.');
    const b2 = await launch(path.join(dir, 'b'), relay.url); await b2.p.click('.card-open'); await b2.p.waitForSelector('.script'); await same(a, b2, 'reconnect');
    await until(async () => (await b2.p.locator('.changed').allTextContents()).join('') === 'While Ben was away.', 'highlight'); assert.match(await b2.p.textContent('.changes'), /Ana changed 1 line/); assert.match(await b2.p.locator('.changed').first().getAttribute('title'), /Ana/); await b2.shot('changed');
    await b2.p.evaluate(() => { window.redraws = 0; new MutationObserver(m => { window.redraws += m.length; }).observe(document.querySelector('.stage'), { childList: true, subtree: true }); }); await b2.p.waitForTimeout(700); assert((await b2.p.evaluate(() => window.redraws)) < 4, 'the page redraws itself while idle');
    await click(a, 0); await a.press(END); await Promise.all([a.type(' and more and more and more'), b2.p.click('.changes [aria-label="Next change"]', { delay: 150 }).then(() => b2.p.click('text=Got it', { delay: 150 }))]); // at human speed, while Ana types
    await until(async () => (await b2.p.locator('.changed').count()) === 0, 'cleared');
    await finish(relay, a, b2);
  },

  async dropout(dir) {
    // The connection drops while both apps stay open, both keep writing, then it comes back.
    const relay = await startRelay(), [a, b, code] = await two(dir, relay); await join(b, code, 'Ben'); await b.p.waitForSelector('.script'); await until(async () => (await link(a)).includes('Connected'), 'connected');
    await b.p.context().setOffline(true); await until(async () => (await link(b)).includes('offline') && (await link(a)).includes('Waiting'), 'offline'); await b.shot('offline');
    await click(a, 1); await a.press(END); await a.type(' Ana alone.'); await click(b, 1); await b.press(process.platform === 'darwin' ? 'Meta+ArrowLeft' : 'Home'); await b.type('Ben alone. ');
    await click(b, 5); await b.p.keyboard.press(`${MOD}+2`); await click(a, 5); await a.press(END); await a.type(' Really?'); // he changes the line's type while she writes in it
    assert.notDeepEqual(await a.lines(), await b.lines());
    await b.p.context().setOffline(false); await same(a, b, 'back online'); const l = await a.lines(); eq(l[1][1], 'Ben alone. Dust hangs in the light. Ana alone.'); eq(l[5], ['action', 'No. Really?']); eq(l.length, 7);
    await until(async () => (await b.p.textContent('.changes')).includes('Ana changed'), 'changes');
    await finish(relay, a, b);
  },

  async apart(dir) {
    // Both edit with no connection at all, then merge: first through a file, then live.
    const relay = await startRelay(); let [a, b, code] = await two(dir, relay); await join(b, code, 'Ben'); await b.p.waitForSelector('.script'); await b.saved(); await until(async () => (await link(a)).includes('Connected'), 'connected');
    await Promise.all([a.app.close(), b.app.close()]);
    [a, b] = await Promise.all(['a', 'b'].map(n => launch(path.join(dir, n), 'ws://localhost:9'))); for (const t of [a, b]) { await t.p.click('.card-open'); await t.p.waitForSelector('.script'); }
    await click(a, 6); await a.press(END, 'Enter'); await a.type('Ana adds an ending.'); await click(b, 1); await b.press(END, 'Enter'); await b.type('Ben adds a beginning.'); await click(b, 3); await b.press('Backspace');
    const f1 = path.join(dir, 'from-a.pagelamp'), f2 = path.join(dir, 'from-b.pagelamp'); await a.exported('export-merge', f1); await b.exported('export-merge', f2);
    await b.openFrom(f1); await b.menu('import'); await until(async () => JSON.stringify(await b.lines()).includes('Ana adds an ending.'), 'merged into open script'); await until(async () => /Ana changed/.test(await b.p.textContent('.changes')), 'changes bar');
    const once = await b.lines(); await b.menu('import'); await b.p.waitForTimeout(400); eq(await b.lines(), once); // again: no duplicates
    await a.p.click('[aria-label="My scripts"]'); await a.p.waitForSelector('.home'); await a.openFrom(f2); await a.p.click('text=Import'); await a.p.waitForSelector('.script'); eq(await a.lines(), once); await until(async () => (await a.p.locator('.changed').allTextContents()).join('').includes('Ben adds a beginning.'), 'highlight after file');
    for (const t of [a, b]) { await t.p.click('[aria-label="My scripts"]'); await t.p.waitForSelector('.home'); eq(await t.p.locator('.card').count(), 1); }
    await Promise.all([a.app.close(), b.app.close()]);
    [a, b] = await Promise.all(['a', 'b'].map(n => launch(path.join(dir, n), relay.url))); for (const t of [a, b]) { await t.p.click('.card-open'); await t.p.waitForSelector('.script'); }
    await until(async () => (await link(a)).includes('Connected'), 'live again'); eq(await a.lines(), once); eq(await b.lines(), once);
    // Someone who only ever got the file, then uses the code: still one script
    const c = await launch(path.join(dir, 'c'), relay.url); await c.openFrom(f1); await c.p.click('text=Import'); await c.p.waitForSelector('.script'); await c.p.click('[aria-label="My scripts"]'); await c.p.waitForSelector('.home');
    await join(c, code, 'Cy'); await c.p.waitForSelector('.script'); await same(c, a, 'third copy'); await c.p.click('[aria-label="My scripts"]'); await c.p.waitForSelector('.home'); eq(await c.p.locator('.card').count(), 1);
    await finish(relay, a, b, c);
  },

  async waiting(dir) {
    // Joining while the other person is away: nothing to type into, and it survives a restart.
    const relay = await startRelay(); let [a, b, code] = await two(dir, relay); await a.saved(); await a.app.close();
    await join(b, code.toLowerCase().replaceAll('-', ' '), 'Ben'); await b.p.waitForSelector('.waiting'); await until(async () => (await b.p.textContent('.share-state')).includes('Waiting'), 'waiting'); await b.type('typing into nothing'); eq(await b.p.locator('.script').count(), 0); await b.shot('joining');
    await b.app.close(); b = await launch(path.join(dir, 'b'), relay.url); await b.p.click('.joining button'); await b.p.waitForSelector('.waiting');
    a = await launch(path.join(dir, 'a'), relay.url); await a.p.click('.card-open'); await a.p.waitForSelector('.script'); await b.p.waitForSelector('.script', { timeout: 15000 }); await same(a, b, 'arrived');
    await b.p.click('[aria-label="My scripts"]'); await b.p.waitForSelector('.home'); eq(await b.p.locator('.joining').count(), 0); await b.shot('home-shared'); await b.p.click('.card-open'); await b.p.waitForSelector('.script');
    // Both clear the whole script at once, then carry on
    await until(async () => (await link(a)).includes('Connected'), 'connected'); await Promise.all([a, b].map(async t => { await click(t, 0); await t.press(`${MOD}+a`, 'Backspace'); }));
    await b.p.waitForTimeout(500); await click(a, 0); await a.type('Fresh start.'); await same(a, b, 'after clearing'); await click(b, 0); await b.press(END); await b.type(' Yes.'); await same(a, b, 'still in step'); assert(JSON.stringify(await a.lines()).includes('Fresh start. Yes.'), JSON.stringify(await a.lines()));
    // Stop sharing
    await a.menu('share'); await a.p.waitForSelector('.share'); await a.p.waitForTimeout(300); await a.shot('share'); await a.p.click('text=Stop sharing'); await until(async () => (await link(a)) === 'Share', 'stopped'); await until(async () => (await link(b)).includes('Waiting'), 'b sees it');
    await finish(relay, a, b);
  },

  async wrapping(dir) {
    // Our line breaks against the browser's, on thousands of odd strings. If these differ, page counts drift.
    const t = await launch(dir), { p } = t;
    await t.fresh();
    const { outputFiles } = await build({ stdin: { contents: "export { wrap } from './src/shared/layout'", resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife', globalName: 'L' });
    const bad = await p.evaluate(`(() => { ${outputFiles[0].text}
      let seed = 11; const r = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
      const odd = Array.from("—–--''\\"“”‘’()[]{}!?,.;:/…|$%#&@+=*_~^<>é5"), abc = 'abcdefgXYZ', bad = {};
      const host = document.createElement('div'); host.className = 'script'; host.style.cssText = 'position:absolute;top:0;left:0;padding:0;min-height:0'; document.body.append(host);
      for (let n = 0; n < 5000; n++) {
        let s = ''; const w = 12 + Math.floor(r() * 24);
        while (s.length < 90) { const k = 1 + Math.floor(r() * 7); for (let i = 0; i < k; i++) s += abc[Math.floor(r() * 10)]; const x = r(); if (x < .5) s += odd[Math.floor(r() * odd.length)]; if (x < .08) s += odd[Math.floor(r() * odd.length)]; if (x > .35) s += ' '; }
        s = s.trim();
        const el = document.createElement('div'); el.style.width = w * 9.6 + 'px'; el.textContent = s; host.replaceChildren(el);
        const node = el.firstChild, rg = document.createRange(), starts = [0]; let y = null;
        for (let i = 0; i < s.length; i++) { if (s[i] === ' ') continue; rg.setStart(node, i); rg.setEnd(node, i + 1); const t = rg.getBoundingClientRect().top; if (y !== null && t > y + 4) starts.push(i); y = t; }
        const mine = L.wrap(s, w).map(x => x[0]).map(i => { while (s[i] === ' ') i++; return i; });
        const at = mine.findIndex((m, i) => m !== starts[i]);
        if (at >= 0 || mine.length !== starts.length) { const a = mine[at] ?? 1e9, b = starts[at] ?? 1e9, i = Math.max(a, b) > 1e8 ? Math.min(a, b) : Math.max(a, b), who = i === a ? 'ours   ' : 'browser'; const c = who + ' ' + s.slice(Math.max(0, i - 3), i).replace(/[a-zA-Z]/g, 'a') + '|' + s.slice(i, i + 3).replace(/[a-zA-Z]/g, 'a') + (i - (starts[at - 1] ?? 0) >= w ? ' full' : ''); bad[c] = (bad[c] || 0) + 1; }
      }
      host.remove(); return bad; })()`);
    if (Object.keys(bad).length) console.log(Object.entries(bad).sort((a, b) => b[1] - a[1]).slice(0, 60).map(x => x.join(' x')).join('\n'));
    eq(Object.keys(bad).length, 0, 'line breaks differ'); eq(t.errors, []); await t.app.close();
  },

  async typing(dir) {
    const t = await launch(dir), { p } = t;
    await t.fresh();
    // A brand new user, typing straight away.
    assert.match(await t.ghost(), /where are we/);
    await t.shot('new-script');
    await t.type('int. kitchen night'); eq(await t.on(), 'Scene');
    await t.press('Enter');
    eq(await t.lines(), [['scene', 'INT. KITCHEN - NIGHT'], ['action', '']]); assert.match(await t.ghost(), /what do we see/);
    await t.press(`${MOD}+z`);
    eq(await t.lines(), [['action', 'int. kitchen night']]);
    await t.press(`${MOD}+Shift+z`); eq((await t.lines())[0], ['scene', 'INT. KITCHEN - NIGHT']);
    await t.press(`${MOD}+z`); await t.press(END, 'Enter'); // declined: stays as typed
    eq(await t.lines(), [['action', 'int. kitchen night'], ['action', '']]);
    await t.press('Backspace', `${MOD}+a`, 'Backspace');
    await t.type('int. kitchen night'); await t.press('Enter'); eq((await t.lines())[0], ['scene', 'INT. KITCHEN - NIGHT']);
    await t.type('Jake walks in.'); await t.press('Enter');
    await t.type("jake: who's there?"); await t.press('Enter');
    eq((await t.lines()).slice(2), [['character', 'JAKE'], ['dialogue', "who's there?"], ['character', '']]);
    await t.press(`${MOD}+z`); eq((await t.lines()).slice(2), [['action', "jake: who's there?"]]);
    await t.press(`${MOD}+Shift+z`);
    eq((await t.lines()).slice(2), [['character', 'JAKE'], ['dialogue', "who's there?"], ['character', '']]);
    await p.click('.script > p:last-child');
    await t.type('mary: me'); await t.press('Enter');
    // Two people talking: the other one is offered, never inserted.
    assert.match(await t.ghost(), /^JAKE/); eq((await t.lines()).at(-1), ['character', '']);
    await t.shot('conversation');
    await t.press('Tab'); eq((await t.lines()).slice(-2), [['character', 'JAKE'], ['dialogue', '']]);
    await t.type('oh.'); await t.press('Enter'); assert.match(await t.ghost(), /^MARY/);
    await t.press('Enter'); eq((await t.lines()).at(-1), ['action', '']); // empty name becomes action
    // Tab cycles an empty line, never a written one
    await t.press('Tab'); eq(await t.on(), 'Character'); await t.press('Tab'); eq(await t.on(), 'Dialogue');
    await t.press('Tab'); eq((await t.lines()).at(-1), ['paren', '()']); await t.type('softly'); eq((await t.lines()).at(-1), ['paren', '(softly)']);
    await t.press('Tab'); eq((await t.lines()).at(-1), ['paren', '(softly)']);
    for (const [i, n] of ['Scene', 'Action', 'Character', 'Dialogue', 'Parenthetical', 'Transition'].entries()) { await t.press(`${MOD}+${i + 1}`); eq(await t.on(), n); }
    eq((await t.lines()).at(-1), ['transition', 'softly']);
    await t.press(`${MOD}+2`, 'Enter');
    // Autocomplete
    await t.press(`${MOD}+3`); await t.type('ja'); eq(await p.locator('.suggest li').first().textContent(), 'JAKETab');
    await t.press('Tab'); eq((await t.lines()).at(-1), ['character', 'JAKE']); await t.press('Enter'); eq(await t.on(), 'Dialogue');
    await t.press('Enter'); await t.type('ext. '); eq(await t.on(), 'Scene'); await t.type('kit'); eq(await p.locator('.suggest li').first().textContent(), 'KITCHENTab');
    await t.press('ArrowDown', 'Enter'); eq((await t.lines()).at(-1)[1], 'EXT. KITCHEN'); await t.type(' - n'); await t.press('Tab'); eq((await t.lines()).at(-1)[1], 'EXT. KITCHEN - NIGHT');
    // Enter in the middle, Shift+Enter, join
    await t.press('Enter'); await t.type('One two'); await t.press('ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'Enter'); eq((await t.lines()).slice(-2), [['action', 'One '], ['action', 'two']]);
    await t.press('Backspace'); eq((await t.lines()).at(-1), ['action', 'One two']);
    await t.press(END, 'Shift+Enter'); await t.type('three'); eq((await t.lines()).at(-1), ['action', 'One two\nthree']);
    // Plain typing off: nothing is converted
    await p.click('[aria-label=More]'); await p.click('.menu >> text=Plain typing'); await t.press('Enter'); await t.type('bob: hey'); await t.press('Enter'); eq((await t.lines()).at(-2), ['action', 'bob: hey']);
    await t.type('INT.'); eq(await t.on(), 'Scene');
    eq(t.errors, []); await t.app.close();
  },

  async toolbar(dir) {
    const t = await launch(dir), { p } = t;
    await t.fresh();
    const L = () => t.lines().then(l => l.map(x => x.join(': ')));
    // The whole scene from the pickers
    await p.click('[aria-label=INT]'); await t.type('diner'); eq(await L(), ['scene: INT. DINER']);
    await p.selectOption('[aria-label="Time of day"]', 'NIGHT'); eq(await L(), ['scene: INT. DINER - NIGHT']);
    await p.click('[aria-label="INT/EXT"]'); eq(await L(), ['scene: INT./EXT. DINER - NIGHT']);
    // ...and back again: typing in the script moves the pickers
    await t.press(END, 'Shift+Meta+ArrowLeft'.replace('Meta+ArrowLeft', process.platform === 'darwin' ? 'Meta+ArrowLeft' : 'Home')); await t.type('ext. pier - day'); eq(await p.inputValue('.location'), 'PIER'); eq(await p.inputValue('[aria-label="Time of day"]'), 'DAY'); eq(await p.textContent('.segs .on'), 'EXT');
    await t.press('Enter'); await t.type('Waves.'); await t.press('Enter', `${MOD}+3`);
    // Who's talking
    await p.selectOption('.who', '+'); await p.waitForSelector('dialog'); await t.type('ana'); await t.press('Enter'); await p.waitForSelector('dialog', { state: 'detached' }); await p.waitForTimeout(50);
    eq((await L()).slice(-2), ['character: ANA', 'dialogue: ']); await t.type('Hi.'); await t.press('Enter');
    await t.type('BEN'); await t.press('Enter'); await t.type('Hey.'); await t.press('Enter', 'Tab'); await t.type('Bye.');
    eq((await L()).slice(-6), ['character: ANA', 'dialogue: Hi.', 'character: BEN', 'dialogue: Hey.', 'character: ANA', 'dialogue: Bye.']);
    await p.selectOption('.who', 'BEN'); eq((await L()).filter(x => x.startsWith('character')), ['character: ANA', 'character: BEN', 'character: BEN']); // this line only
    await p.click('[aria-label="V.O."]'); eq((await L()).at(-2), 'character: BEN (V.O.)'); await p.click('[aria-label="O.S."]'); eq((await L()).at(-2), 'character: BEN (O.S.)');
    await t.shot('toolbar-dialogue');
    await p.click('[aria-label="O.S."]'); eq((await L()).at(-2), 'character: BEN');
    await p.click('text=Rename…'); await p.fill('[aria-label="New name"]', 'Benedict'); await t.press('Enter'); await p.waitForSelector('dialog', { state: 'detached' });
    eq((await L()).filter(x => x.startsWith('character')), ['character: ANA', 'character: BENEDICT', 'character: BENEDICT']);
    // Transition, styles
    await t.press(END, 'Enter', `${MOD}+6`); await p.click('[data-cut="SMASH CUT TO:"]'); eq((await L()).at(-1), 'transition: SMASH CUT TO:');
    await t.shot('toolbar-transition');
    await p.click('[data-cut="FADE IN:"]'); eq((await L()).at(-1), 'transition: FADE IN:'); assert(await p.evaluate(() => { const l = [...document.querySelectorAll('.script > p')], x = e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().left; }; return Math.abs(x(l.at(-1)) - x(l[0])) < 2; }), 'FADE IN is not at the left edge'); await p.click('[data-cut="SMASH CUT TO:"]'); await t.press('Enter'); eq(await t.on(), 'Scene'); await t.type('int. cave - night'); await t.press('Enter'); await t.type('a '); await t.press(`${MOD}+b`); await t.type('bold'); await t.press(`${MOD}+b`); await t.type(' move');
    eq(await p.locator('.script strong').allTextContents(), ['bold']);
    // Sidebar follows and jumps
    eq(await p.locator('.scenes button').allTextContents(), ['EXT. PIER - DAY', 'INT. CAVE - NIGHT']); eq(await p.textContent('.scenes .on'), 'INT. CAVE - NIGHT');
    await p.click('.scenes li:first-child button'); eq(await p.textContent('.scenes .on'), 'EXT. PIER - DAY'); await t.type('X'); eq((await L())[0], 'scene: EXT. PIER - DAYX'); await t.press('Backspace');
    // Find
    await t.menu('find'); await p.waitForSelector('.find:not([hidden])'); await t.type('benedict'); eq(await p.textContent('.find-count'), '1 of 2'); await t.press('Enter'); eq(await p.textContent('.find-count'), '2 of 2'); await t.shot('find'); await t.press('Escape');
    eq(await p.locator('.hit').count(), 0);
    // Tooltip, dark mode
    await p.hover('[data-el-button=paren]'); await p.waitForTimeout(500); await t.shot('tooltip');
    await p.click('[aria-label=More]'); await p.click('.menu >> text=Dark'); await p.waitForTimeout(300); await t.shot('dark');
    eq(await p.evaluate(() => getComputedStyle(document.querySelector('.sheet')).backgroundColor), 'rgb(38, 38, 40)');
    await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(760, 600)); await p.waitForTimeout(300); await t.shot('narrow');
    for (const s of ['.top', '.bar']) assert(await p.evaluate(s => { const e = document.querySelector(s); return e.scrollWidth <= e.clientWidth; }, s), s + ' overflows');
    eq(t.errors, []); await t.app.close();
  },

  async lifecycle(dir) {
    // Phase 1 is done when: write a 3 page scene, close, reopen with nothing lost, export a correct PDF.
    let t = await launch(dir), { p } = t;
    await p.screenshot({ path: path.join(OUT, 'home-empty.png') });
    await t.fresh();
    const t0 = Date.now();
    await t.type('int. lighthouse night'); await t.press('Enter');
    for (let i = 0; i < 9; i++) {
      await t.type(`Rain beats the glass ${i}. A well-known shape moves behind the lamp, slow and patient, and Jake holds his breath.`); await t.press('Enter');
      await t.type(`jake: I counted the steps on the way up, all ${i + 200} of them, and I am telling you that somebody else was counting along with me the whole time.`); await t.press('Enter');
      await t.type(`mary: Then stop counting.`); await t.press('Enter', 'Enter');
    }
    await t.type('The lamp goes out.');
    const wrote = await t.lines(), count = await t.count(); assert.match(count, /^3 pages · about [23] minutes$/);
    console.log(`  3 page scene typed in ${Date.now() - t0} ms`);
    await p.fill('.title', 'The Lamp');
    await t.app.close(); // straight away, before any autosave delay
    t = await launch(dir); p = t.p;
    eq(await p.textContent('.card-title'), 'The Lamp'); assert.match(await p.textContent('.card-info'), /^3 pages/); await t.shot('home');
    await p.click('.card-open'); await p.waitForSelector('.script');
    eq(await t.lines(), wrote); eq(await t.count(), count);
    const pdf = await pdfText(await t.exported('export-pdf', path.join(OUT, 'The Lamp.pdf')));
    eq(pdf.length, 3); eq(pdf[0][0], 'INT. LIGHTHOUSE - NIGHT'); eq(pdf[1][0], '2.'); eq(pdf[2][0], '3.');
    const screen = await drawn(p); await t.shot('three-pages');
    const flat = s => s.replace(/\s+/g, '');
    for (let n = 0; n < 3; n++) eq(screen.filter(r => r.page === n).map(r => flat(r.text)), pdf[n].slice(n ? 1 : 0).map(flat));
    // Title page, and count still honest
    await t.menu('titlepage'); await p.waitForSelector('dialog'); await p.fill('[name=author]', 'A. Writer'); await t.shot('titlepage'); await p.click('dialog .primary'); await p.waitForFunction(() => document.querySelector('.count').textContent.includes('title'));
    assert.match(await t.count(), /3 pages \+ title page/);
    const again = await pdfText(await t.exported('export-pdf', path.join(OUT, 'with-title.pdf'))); eq(again.length, 4); eq(again[0], ['THE LAMP', 'written by', 'A. Writer']);
    // Library
    await p.click('[aria-label="My scripts"]'); await p.waitForSelector('.home');
    const opt = async (n, label) => { await p.locator('.card-more').nth(n).click(); await p.click(`.menu >> text=${label}`); };
    await opt(0, 'Duplicate'); await p.waitForFunction(() => document.querySelectorAll('.card').length === 2);
    await opt(0, 'Rename'); await p.waitForSelector('dialog'); await p.fill('dialog input', 'Second'); await t.press('Enter'); await p.waitForFunction(() => [...document.querySelectorAll('.card-title')].some(e => e.textContent === 'Second'));
    await opt(0, 'Delete'); await p.waitForSelector('.trash-link'); eq(await p.locator('.card').count(), 1);
    await p.click('.trash-link'); await opt(0, 'Put back'); await p.waitForFunction(() => document.querySelectorAll('.card').length === 2);
    eq((await p.locator('.card-title').allTextContents()).sort(), ['Second', 'The Lamp']);
    await opt(1, 'Backups'); await p.waitForSelector('dialog select'); eq(await p.locator('dialog option').count(), 1); await t.press('Escape');
    // Locked down
    eq(await p.evaluate(() => [typeof require, typeof process, typeof module]), ['undefined', 'undefined', 'undefined']);
    eq(await t.app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences(); return [w.contextIsolation, w.nodeIntegration, w.sandbox]; }), [true, false, true]);
    eq(t.errors, []); await t.app.close();
  },

  async files(dir) {
    const t = await launch(dir), { p } = t;
    // A long, awkward script: the screen, the count and the PDF must all agree, row by row.
    const W = "the door opens and a well-known detective walks in slowly — looking tired, carrying two-way radios; nobody's home. Rain—hammers the (window) glass while something/enormous breathes 3-4 times: \"upstairs\" now? Yes! 50% of it $5 ... wait...what x--y no- 1,000 café-bar wow!—no huh?!yes [x] “curly—quotes” ‘tis– en–dash http://a.b/c?d=e&f=1 A/B end.—Then -5 a-1 #3 {k} +1 = | ~ ^ \u00e9l\u00e8ve it…is '—' (—) —(so) x-“y” ,odd ;odd !odd ) (a)b(c) a.b a:b".split(' ');
    let seed = 7; const r = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32, words = n => Array.from({ length: n }, () => W[Math.floor(r() * W.length)]).join(' ');
    let src = 'Title: Long One\nAuthor: Me\n\n';
    for (let i = 0; i < 40; i++) {
      src += `INT. ROOM ${i} - DAY\n\n!${words(5 + Math.floor(r() * 60))}\n\n`;
      for (let j = 0; j < 3; j++) src += `${['JAKE', 'MARY (V.O.)'][j % 2]}\n${r() < .3 ? '(quietly)\n' : ''}${words(1 + Math.floor(r() * 80))}\n\n`;
    }
    src += `!${'x'.repeat(130)} **bold** *it* _under_\n`;
    const f = path.join(dir, 'long.fountain'); writeFileSync(f, src);
    await t.openFrom(f); await p.click('text=Import'); await p.waitForSelector('.script');
    const pdf = await pdfText(await t.exported('export-pdf', path.join(OUT, 'long.pdf')));
    const pages = Number(/^\d+/.exec(await t.count())[0]); eq(pdf.length, pages + 1); console.log(`  ${pages} page script`);
    const screen = await drawn(p), flat = s => s.replace(/\s+/g, '');
    for (let n = 0; n < pages; n++) eq(screen.filter(r => r.page === n).map(r => flat(r.text)), pdf[n + 1].slice(n ? 1 : 0).map(flat), `page ${n + 1}`);
    assert(pdf.some(q => q.at(-1) === '(MORE)'), 'no split speech to check');
    await p.evaluate(() => { const g = [...document.querySelectorAll('.gap')].find(g => g.textContent.includes('MORE')); const s = document.querySelector('.scroller'); s.scrollTop += g.getBoundingClientRect().top - 250; }); await t.shot('page-break');
    // Speed in a long script
    await p.click('.scenes li:nth-child(20) button'); await t.press('Enter');
    const ms = await p.evaluate(async () => { const a = performance.now(); for (let i = 0; i < 40; i++) document.execCommand('insertText', false, 'a'); return (performance.now() - a) / 40; });
    console.log(`  ${ms.toFixed(1)} ms per keystroke`); assert(ms < 16, 'typing is slow');
    // Export and import both other formats without change
    const before = (await t.lines()).filter(l => l[1].trim());
    for (const [c, x] of [['export-fdx', 'fdx'], ['export-fountain', 'fountain']]) {
      const g = path.join(OUT, 'long.' + x); await t.exported(c, g); await t.openFrom(g); await t.menu('import');
      await p.waitForFunction(() => !document.querySelector('.script [data-ghost]') && document.querySelector('.status').textContent === 'Saved'); await p.waitForTimeout(300); eq(await t.lines(), before);
    }
    // Pasting
    await t.menu('new'); await p.waitForFunction(() => document.querySelectorAll('.script > p').length === 1);
    const pasted = [['scene', 'INT. HALL - DAY'], ['action', 'Jake runs.'], ['character', 'JAKE'], ['dialogue', 'Wait!']];
    await t.clip('INT. HALL - DAY\n\nJake runs.\n\nJAKE\nWait!'); await t.press(`${MOD}+v`); eq(await t.lines(), pasted);
    await t.press(`${MOD}+a`, `${MOD}+c`, 'ArrowRight', 'Enter', 'Enter', `${MOD}+v`); eq(await t.lines(), [...pasted, ...pasted]);
    await t.press(`${MOD}+z`); eq((await t.lines()).length, 5);
    // A bad file gives a plain message, not a crash
    const bad = path.join(dir, 'bad.fdx'); writeFileSync(bad, 'nope'); await t.openFrom(bad); await t.menu('import'); await p.waitForSelector('.toast.bad'); console.log('  bad file says:', await p.textContent('.toast'));
    eq(t.errors, []); await t.app.close();
  },
};

const want = process.argv.slice(2), names = want.length ? want : Object.keys(scenarios).filter(n => n !== 'public'); // 'public' needs the internet
const queue = [...names], results = [], run = async n => {
  const dir = mkdtempSync(path.join(tmpdir(), 'e2e-')); const t0 = Date.now();
  try { await Promise.race([scenarios[n](dir), new Promise((_, no) => setTimeout(() => no(new Error('timed out after 60s')), 60000).unref())]); console.log(`PASS ${n} (${((Date.now() - t0) / 1000).toFixed(1)}s)`); return true; }
  catch (e) { for (const [d, ps] of opened) if (d.startsWith(dir)) for (const q of ps) console.log('KEYS', n, await q.evaluate(() => got.join(' | ')).catch(() => 'closed')); console.log(`FAIL ${n}\n${(e.stack ?? e).toString().slice(0, 1800)}`); return false; }
  finally { try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a failed scenario may still have its app open */ } }
};
await Promise.all(Array.from({ length: +process.env.JOBS || 4 }, async () => { while (queue.length) results.push(await run(queue.shift())); })); // four at a time; JOBS=2 is kinder to a computer someone is using
process.exit(results.every(Boolean) ? 0 : 1);
