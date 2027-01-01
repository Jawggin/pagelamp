// A window nobody sees, holding pages on their way to the printer or into a PDF. It runs no scripts and can reach nothing but the app's own fonts and the pictures it was given.
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { BrowserWindow, type WebContentsPrintOptions } from 'electron';
const sheets = new Map<string, string>(), pictures = new Map<string, Uint8Array>();
const SAFE = "default-src 'none'; style-src 'unsafe-inline'; img-src app:; font-src app:";
export async function servePaper(u: URL, renderer: string): Promise<Response> {
  const [, kind, name = ''] = u.pathname.split('/'), none = new Response('Not found', { status: 404 });
  if (kind === 'sheet') { const s = sheets.get(name); return s === undefined ? none : new Response(s, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': SAFE } }); }
  if (kind === 'picture') { const b = pictures.get(name); return b ? new Response(b as BodyInit, { headers: { 'content-type': 'image/webp' } }) : none; }
  if (kind === 'fonts' && /^CourierPrime-\w+\.ttf$/.test(name)) return new Response(await fs.readFile(path.join(renderer, 'fonts', name)) as unknown as BodyInit, { headers: { 'content-type': 'font/ttf' } });
  return none;
}
async function withPaper<T>(html: string, pics: Map<string, Uint8Array>, f: (w: BrowserWindow) => Promise<T>): Promise<T> {
  const id = randomUUID(); sheets.set(id, html); pics.forEach((b, n) => pictures.set(n, b));
  const w = new BrowserWindow({ show: false, width: 900, height: 1100, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false } });
  try { await w.loadURL(`app://paper/sheet/${id}`); return await f(w); } finally { sheets.delete(id); pics.forEach((_, n) => pictures.delete(n)); if (!w.isDestroyed()) w.destroy(); }
}
/** Opens the system's print window. False if it was closed without printing. */
export const printPaper = (html: string, options: WebContentsPrintOptions = {}) => withPaper(html, new Map(), w => new Promise<boolean>((done, fail) => {
  w.webContents.print({ silent: false, printBackground: false, pageSize: 'Letter', margins: { marginType: 'none' }, ...options }, (ok, why) => (ok || /cancel/i.test(why) ? done(ok) : fail(new Error(/no.*printer|invalid.*printer/i.test(why) ? 'No printer was found. Add one in your computer’s settings, or export a PDF.' : 'That could not be printed. You can export a PDF and print that instead.'))));
}));
export const paperToPdf = (sheet: { html: string; width: number; height: number }, pics: Map<string, Uint8Array>) => withPaper(sheet.html, pics, async w => new Uint8Array(await w.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, margins: { top: 0, bottom: 0, left: 0, right: 0 }, pageSize: { width: sheet.width / 96, height: sheet.height / 96 } })));
