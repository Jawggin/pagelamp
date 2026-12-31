// Drives the real app. Each scenario gets its own copy with its own data folder.
//   npm run e2e            all scenarios
//   npm run e2e -- typing  just one
import { _electron } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const OUT = path.resolve('test-output'); mkdirSync(OUT, { recursive: true });
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const END = process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End';
const eq = assert.deepEqual;

async function launch(dir) {
  const app = await _electron.launch({ args: ['.', `--data-dir=${dir}`], colorScheme: 'no-override' });
  const p = await app.firstWindow();
  const errors = [];
  p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  p.setDefaultTimeout(8000);
  await p.waitForSelector('.home');
  const t = {
    app, p, errors,
    type: s => p.keyboard.type(s), press: async (...k) => { for (const x of k) await p.keyboard.press(x); },
    lines: () => p.evaluate(() => [...document.querySelectorAll('.script > p')].map(e => { const c = e.cloneNode(true); c.querySelectorAll('.gap').forEach(g => g.remove()); return [e.dataset.el, c.textContent]; })),
    on: () => p.evaluate(() => document.querySelector('.el.on')?.textContent),
    ghost: () => p.evaluate(() => document.querySelector('[data-ghost]')?.dataset.ghost ?? null),
    count: () => p.textContent('.count'),
    fresh: async () => { await p.click('header .primary'); await p.waitForSelector('.script'); },
    saved: () => p.waitForFunction(() => document.querySelector('.status').textContent === 'Saved'),
    menu: c => app.evaluate(({ BrowserWindow }, c) => BrowserWindow.getAllWindows()[0].webContents.send('menu', c), c),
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
    for (const it of (await (await pdf.getPage(i)).getTextContent()).items) if (it.str.trim()) { const y = Math.round(it.transform[5]); rows.set(y, (rows.get(y) ?? '') + it.str); }
    out.push([...rows].sort((a, b) => b[0] - a[0]).map(r => r[1]));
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

const scenarios = {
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
    await p.click('.switch'); await t.press('Enter'); await t.type('bob: hey'); await t.press('Enter'); eq((await t.lines()).at(-2), ['action', 'bob: hey']);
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
    await t.press('Enter'); eq(await t.on(), 'Scene'); await t.type('int. cave - night'); await t.press('Enter'); await t.type('a '); await t.press(`${MOD}+b`); await t.type('bold'); await t.press(`${MOD}+b`); await t.type(' move');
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
    eq(await p.evaluate(() => getComputedStyle(document.querySelector('.sheet')).backgroundColor), 'rgb(44, 44, 47)');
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

const want = process.argv.slice(2), names = want.length ? want : Object.keys(scenarios);
const results = await Promise.all(names.map(async n => {
  const dir = mkdtempSync(path.join(tmpdir(), 'e2e-')); const t0 = Date.now();
  try { await Promise.race([scenarios[n](dir), new Promise((_, no) => setTimeout(() => no(new Error('timed out after 60s')), 60000).unref())]); console.log(`PASS ${n} (${((Date.now() - t0) / 1000).toFixed(1)}s)`); return true; }
  catch (e) { console.log(`FAIL ${n}\n${(e.stack ?? e).toString().slice(0, 1800)}`); return false; }
  finally { rmSync(dir, { recursive: true, force: true }); }
}));
process.exit(results.every(Boolean) ? 0 : 1);
