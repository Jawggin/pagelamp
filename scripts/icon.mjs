// Draws assets/build/icon.png from icon.svg. Run after changing the icon: npx electron scripts/icon.mjs
import { app, BrowserWindow } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
app.dock?.hide();
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 1024, height: 1024, show: false, frame: false, transparent: true, webPreferences: { offscreen: true } });
  await w.loadURL('data:text/html,' + encodeURIComponent(`<body style="margin:0">${readFileSync('assets/build/icon.svg', 'utf8').replace('<svg ', '<svg width="1024" height="1024" ')}`));
  await new Promise(r => setTimeout(r, 400));
  writeFileSync('assets/build/icon.png', (await w.webContents.capturePage()).resize({ width: 1024, height: 1024 }).toPNG()); app.quit();
});
