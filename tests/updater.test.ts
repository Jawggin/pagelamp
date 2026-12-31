import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { createServer, Server } from 'node:http';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { download, isNewer, pickUpdate } from '../src/main/updater';
const from = 'https://github.com/a/b/releases/download', sha = 'a'.repeat(64), o = { name: 'App', platform: 'win32', arch: 'x64', from };
const rel = (x = {}, a = {}) => ({ tag_name: 'v0.2.0', draft: false, prerelease: false, assets: [{ name: 'App-Setup.exe', size: 5, digest: 'sha256:' + sha, browser_download_url: `${from}/v0.2.0/App-Setup.exe`, ...a }, { name: 'App-mac-arm64.dmg', size: 5, digest: 'sha256:' + sha, browser_download_url: `${from}/v0.2.0/App-mac-arm64.dmg` }], ...x });
describe('finding updates', () => {
  it('compares versions as numbers', () => { expect(isNewer('0.1.10', '0.1.9')).toBe(true); expect(isNewer('0.1.9', '0.1.10')).toBe(false); expect(isNewer('1.0.0', '1.0.0')).toBe(false); });
  it('picks the right file for each computer', () => { expect(pickUpdate(rel(), '0.1.0', o)?.file?.name).toBe('App-Setup.exe'); expect(pickUpdate(rel(), '0.1.0', { ...o, platform: 'darwin', arch: 'arm64' })?.file?.name).toBe('App-mac-arm64.dmg'); expect(pickUpdate(rel(), '0.1.0', { ...o, platform: 'darwin' })).toMatchObject({ version: '0.2.0' }); expect(pickUpdate(rel(), '0.1.0', { ...o, platform: 'darwin' })?.file).toBeUndefined(); });
  it('ignores old, test, or odd answers', () => { for (const r of [rel({ tag_name: 'v0.1.0' }), rel({ prerelease: true }), rel({ draft: true }), rel({ tag_name: 'v9' }), rel({ tag_name: '../../x' }), {}, null]) expect(pickUpdate(r, '0.1.0', o)).toBeNull(); });
  it('never offers a file from elsewhere or without a fingerprint', () => { for (const a of [{ browser_download_url: 'https://evil.test/App-Setup.exe' }, { digest: null }, { digest: 'md5:1' }, { size: 9e9 }]) expect(pickUpdate(rel({}, a), '0.1.0', o)?.file).toBeUndefined(); });
});
describe('downloading', () => {
  let s: Server, base = '', dir = ''; const body = Buffer.from('hello update'), good = createHash('sha256').update(body).digest('hex');
  beforeAll(async () => { dir = await mkdtemp(path.join(tmpdir(), 'up-')); s = createServer((q, r) => { if (q.url === '/gone') { r.statusCode = 404; r.end(); } else r.end(body); }); await new Promise<void>(k => s.listen(0, '127.0.0.1', k)); base = `http://127.0.0.1:${(s.address() as any).port}`; });
  afterAll(async () => { s.close(); await rm(dir, { recursive: true, force: true }); });
  const f = (x = {}) => ({ name: 'f.bin', url: base + '/f', size: body.length, sha256: good, ...x });
  it('keeps a file that matches', async () => { const seen: number[] = []; expect(await readFile(await download(f(), dir, n => seen.push(n)))).toEqual(body); expect(seen.at(-1)).toBe(100); await rm(path.join(dir, 'f.bin')); });
  it('throws away anything that does not', async () => { for (const x of [{ sha256: sha }, { size: 3 }, { size: 99 }]) await expect(download(f(x), dir, () => {})).rejects.toThrow(/thrown away/); await expect(download(f({ url: base + '/gone' }), dir, () => {})).rejects.toThrow(/connection/); expect(await readdir(dir)).toEqual([]); });
});
