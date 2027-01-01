// Takes the website's pictures from the real app, with nobody seeing a window: node scripts/site-pictures.mjs
import { execFileSync } from 'node:child_process'; import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import path from 'node:path'; import { _electron } from 'playwright-core';
const STORY = `Title: The Last Ferry

INT. FERRY OFFICE - NIGHT

Rain on a tin roof. MAUDE (60s), in a captain's coat two sizes too big, switches off the last light. The phone rings. She lets it.

MAUDE
We're closed.

It keeps ringing. She picks up.

MAUDE
We are closed.

INT. ISLAND PHONE BOX - NIGHT

OSCAR (19) grips the receiver with both hands. Behind him, the island is dark from end to end.

OSCAR
Is this the ferry?

MAUDE (V.O.)
It was.

OSCAR
There are eleven of us. The power's gone, and so is the bridge.

EXT. HARBOR - NIGHT

Maude stands over a small blue boat. She kicks it, gently, the way you would wake a dog.

MAUDE
You heard him.

EXT. OPEN WATER - NIGHT

Waves taller than the boat. Maude steers with her knee and pours tea with her hands.

INT. ISLAND CHURCH - NIGHT

Ten people wait by candlelight. Oscar counts them again. IRIS (80s) pats the seat beside her.

IRIS
Sit down before you fall down.

OSCAR
She said she'd come.

IRIS ^
They always say that.

EXT. ISLAND JETTY - DAWN

A horn, far off and out of tune. Oscar runs. One small blue boat comes out of the mist.

MAUDE
Right. Who gets seasick?

INT. FERRY OFFICE - MORNING

Twelve wet coats on six hooks. The phone rings. Everyone looks at Maude.

MAUDE
We're open.
`;
const ABOUT = ['She has retired. The phone has not.', 'A voice on the island, and no way home.', 'She could still go back to bed.', 'Nobody is coming to help her, either.', 'They start to lose hope.', 'She came.', 'The ferry is running again.'];
const dir = mkdtempSync(path.join(tmpdir(), 'site-')), app = await _electron.launch({ args: ['.', `--data-dir=${dir}`, '--background'], colorScheme: 'no-override' }); process.on('exit', () => { app.process().kill('SIGKILL'); rmSync(dir, { recursive: true, force: true }); });
const p = await app.firstWindow(); p.setDefaultTimeout(8000); await (await app.context().newCDPSession(p)).send('Emulation.setFocusEmulationEnabled', { enabled: true });
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1240, 800)); await p.waitForSelector('.home'); await p.evaluate(() => window.api.setSettings({ theme: 'dark', hints: false }));
const menu = async c => { await app.evaluate(({ BrowserWindow }, c) => BrowserWindow.getAllWindows()[0].webContents.send('menu', c), c); await p.waitForTimeout(500); };
const shot = async (n, height = 800) => { await p.mouse.move(5, 795); await p.evaluate(() => document.querySelectorAll('.toast').forEach(t => t.remove())); await p.waitForTimeout(400); const f = path.join(dir, `${n}.png`); await p.screenshot({ path: f, clip: { x: 0, y: 0, width: 1240, height } }); execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '82', '--resampleWidth', '1800', f, '--out', `site/pictures/${n}.jpg`], { stdio: 'ignore' }); };
const f = path.join(dir, 'The Last Ferry.fountain'); writeFileSync(f, STORY); await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, f); await menu('import'); await p.waitForSelector('.script'); await p.waitForTimeout(900);
await p.locator('.script > p').nth(3).click(); await p.evaluate(() => { document.querySelector('.scroller').scrollTop = 60; }); await shot('write');
await menu('cards'); const boxes = p.locator('.wall-grid textarea'); for (let i = 0; i < ABOUT.length; i++) { await boxes.nth(i).fill(ABOUT[i]); } for (const [i, c] of [[3, 'Blue'], [4, 'Green'], [5, 'Blue']]) { await p.locator('.card-dot').nth(i).click(); const it = p.locator(`.menu >> text=${c}`); if (await it.count()) await it.first().click(); else await p.keyboard.press('Escape'); } await p.evaluate(() => document.activeElement.blur()); await shot('cards', 560);
await menu('map'); await shot('map', 430); await menu('map'); await p.click('.tabs >> text=Learn'); await p.waitForSelector('.lesson h1'); await p.click('.lessons >> text=Scene headings'); await p.waitForTimeout(400); await shot('learn'); process.exit();
