// Draws the app icon and the installer artwork into assets/build. Run after changing the name or icon:
//   npx electron scripts/art.mjs
import { app, BrowserWindow } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
const { name } = JSON.parse(readFileSync('app.config.json', 'utf8')), svg = readFileSync('assets/build/icon.svg', 'utf8');
const icon = px => svg.replace('<svg ', `<svg width="${px}" height="${px}" `), font = "-apple-system, 'Segoe UI', sans-serif", out = f => `assets/build/${f}`;
app.dock?.hide();
app.on('window-all-closed', () => {}); // keep going between pictures
/** Windows setup only reads plain 24-bit BMP pictures. */
function bmp(img, w, h) {
  const px = img.toBitmap(), row = Math.ceil(w * 3 / 4) * 4, b = Buffer.alloc(54 + row * h);
  b.write('BM'); b.writeUInt32LE(b.length, 2); b.writeUInt32LE(54, 10); b.writeUInt32LE(40, 14); b.writeInt32LE(w, 18); b.writeInt32LE(h, 22); b.writeUInt16LE(1, 26); b.writeUInt16LE(24, 28); b.writeUInt32LE(row * h, 34);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.copy(b, 54 + (h - 1 - y) * row + x * 3, (y * w + x) * 4, (y * w + x) * 4 + 3);
  return b;
}
async function draw(w, h, html) {
  const win = new BrowserWindow({ width: w, height: h, useContentSize: true, show: false, frame: false, transparent: true, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<body style="margin:0;overflow:hidden;width:${w}px;height:${h}px;font-family:${font}">${html}</body>`));
  await new Promise(r => setTimeout(r, 400));
  const i = await win.webContents.capturePage(); win.destroy(); return i;
}
const dmg = k => `<div style="zoom:${k};width:640px;height:420px;background:#f6f3ec;position:relative;color:#22355a">
  <div style="position:absolute;top:34px;width:100%;text-align:center;font-size:22px;font-weight:600">Drag ${name} onto Applications</div>
  <svg style="position:absolute;left:270px;top:160px" width="100" height="40" fill="none" stroke="#d9a21b" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 20h84M74 6l16 14-16 14"/></svg>
  <div style="position:absolute;top:272px;width:100%;text-align:center;font-size:13px;color:#5d6475">First time opening it? Your Mac will show a warning. This file explains what to do:</div></div>`;
app.whenReady().then(async () => {
  writeFileSync(out('icon.png'), (await draw(1024, 1024, icon(1024))).resize({ width: 1024, height: 1024 }).toPNG());
  for (const [k, f] of [[1, 'background.png'], [2, 'background@2x.png']]) writeFileSync(out(f), (await draw(640 * k, 420 * k, dmg(k))).resize({ width: 640 * k, height: 420 * k }).toPNG());
  const side = `<div style="width:164px;height:314px;background:linear-gradient(#22355a,#16233d);color:#fff;text-align:center"><div style="padding-top:58px">${icon(112)}</div><div style="font-size:21px;font-weight:600;margin-top:10px">${name}</div><div style="font-size:11px;color:#c9d3e8;margin-top:6px">Screenwriting, made simple</div></div>`;
  writeFileSync(out('installerSidebar.bmp'), bmp((await draw(164, 314, side)).resize({ width: 164, height: 314, quality: 'best' }), 164, 314));
  writeFileSync(out('installerHeader.bmp'), bmp((await draw(150, 57, `<div style="width:150px;height:57px;background:#fff;text-align:right"><div style="padding:4px 6px 0 0">${icon(49)}</div></div>`)).resize({ width: 150, height: 57, quality: 'best' }), 150, 57));
  app.quit();
});
