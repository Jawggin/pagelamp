// Asks Chromium where it may break a line between any two characters, and saves the answer
// for src/shared/layout.ts. Rerun after a major Electron upgrade: node scripts/line-breaks.mjs
import { _electron } from 'playwright-core';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const dir = mkdtempSync(path.join(tmpdir(), 'lb-'));
const app = await _electron.launch({ args: ['.', `--data-dir=${dir}`] });
const p = await app.firstWindow(); await p.waitForSelector('.home');
const out = await p.evaluate(() => {
  const punct = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i)).filter(c => !/[A-Za-z0-9]/.test(c)).join('') + '–—…“”‘’«»¿¡';
  const chars = 'a0é' + punct;
  const host = document.createElement('div'); host.style.cssText = "position:absolute;width:1px;white-space:pre-wrap;font:16px/16px 'Courier Prime'"; document.body.append(host);
  const rg = document.createRange();
  const breaks = (pre, x, y, post) => { host.textContent = pre + x + y + post; const n = host.firstChild, i = pre.length; const top = k => { rg.setStart(n, k); rg.setEnd(n, k + 1); return rg.getBoundingClientRect().top; }; return top(i + 1) > top(i) + 4; };
  const table = c => Array.from(chars, x => Array.from(chars, y => (breaks(c[0], x, y, c[1]) ? '1' : '0')).join(''));
  const main = table(['a', 'a']), diff = {};
  for (const c of [['0', '0'], [',', 'a'], ['(', 'a'], ['-', 'a'], ['', 'a'], ['a', ' '], ['a', ','], ['"', 'a'], ['—', 'a'], ['?', 'a'], ['a', '"'], ['a', '0'], ['0', 'a']]) {
    const t = table(c), d = [];
    t.forEach((r, i) => Array.from(r, (v, j) => v !== main[i][j] && d.push(chars[i] + chars[j] + v)));
    diff[c.join('_')] = d;
  }
  return { chars, main, diff };
});
await app.close(); rmSync(dir, { recursive: true, force: true });
for (const [k, d] of Object.entries(out.diff)) console.log(k, d.length, d.slice(0, 40).join(' '));
writeFileSync('src/shared/breaks.json', JSON.stringify({ chars: out.chars, rows: out.main }, null, 1));
