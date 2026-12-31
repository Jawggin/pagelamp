// Finds a newer version on GitHub, downloads it, proves it is the published file, and swaps it in.
import { createHash } from 'node:crypto';
import { createWriteStream, promises as fs } from 'node:fs';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';

const run = promisify(execFile);
export interface Update { version: string; page: string; file?: { name: string; url: string; size: number; sha256: string } }
const parts = (v: string) => v.replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0);
export function isNewer(a: string, b: string) { const x = parts(a), y = parts(b); for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0); return false; }

/** Reads GitHub's answer. Anything unexpected means "no update", or an update without a file to install. */
export function pickUpdate(r: any, now: string, o: { name: string; platform: string; arch: string; from: string }): Update | null {
  const version = String(r?.tag_name ?? '').replace(/^v/, '');
  if (!/^\d+\.\d+\.\d+$/.test(version) || r.draft || r.prerelease || !isNewer(version, now)) return null;
  const want = o.platform === 'darwin' ? `${o.name}-mac-${o.arch}.dmg` : o.platform === 'win32' ? `${o.name}-Setup.exe` : '';
  const a = Array.isArray(r.assets) ? r.assets.find((x: any) => x?.name === want) : undefined, sha256 = /^sha256:([0-9a-f]{64})$/.exec(String(a?.digest ?? ''))?.[1], url = String(a?.browser_download_url ?? '');
  const ok = sha256 && url === `${o.from}/v${version}/${want}` && a.size > 0 && a.size < 600e6;
  return { version, page: '', ...(ok && { file: { name: want, url, size: a.size, sha256: sha256! } }) };
}

export async function download(f: NonNullable<Update['file']>, dir: string, progress: (n: number) => void): Promise<string> {
  const to = path.join(dir, f.name), hash = createHash('sha256'), res = await fetch(f.url, { signal: AbortSignal.timeout(20 * 60e3) });
  if (!res.ok || !res.body) throw new Error('The update could not be downloaded. Check your connection and try again.');
  const out = createWriteStream(to, { mode: 0o600 }); let got = 0;
  try {
    for await (const c of res.body as any as AsyncIterable<Uint8Array>) {
      got += c.length; if (got > f.size) throw new Error('bad size');
      hash.update(c); if (!out.write(c)) await new Promise(r => out.once('drain', r)); progress(Math.floor(got / f.size * 100));
    }
    await new Promise<void>((ok, no) => out.end((e?: Error | null) => (e ? no(e) : ok())));
    if (got !== f.size || hash.digest('hex') !== f.sha256) throw new Error('bad file');
    return to;
  } catch (e) {
    out.destroy(); await fs.rm(to, { force: true });
    throw new Error(/^bad/.test((e as Error).message) ? 'The download did not match the published file, so it was thrown away. Nothing was changed.' : 'The update could not be downloaded. Check your connection and try again.');
  }
}

/** Mac: take the app out of the disk image and check it before anything is replaced. */
export async function unpackMac(dmg: string, dir: string, name: string, id: string, version: string): Promise<string> {
  const vol = path.join(dir, 'volume'), app = path.join(dir, 'new', `${name}.app`);
  await fs.mkdir(vol, { recursive: true }); await fs.mkdir(path.dirname(app), { recursive: true });
  await run('/usr/bin/hdiutil', ['attach', dmg, '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', vol]);
  try { await run('/usr/bin/ditto', [path.join(vol, `${name}.app`), app]); } finally { await run('/usr/bin/hdiutil', ['detach', vol, '-force']).catch(() => {}); }
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);
  const read = async (k: string) => (await run('/usr/libexec/PlistBuddy', ['-c', `Print :${k}`, path.join(app, 'Contents', 'Info.plist')])).stdout.trim();
  if ((await read('CFBundleIdentifier')) !== id || (await read('CFBundleShortVersionString')) !== version) throw new Error('The download was not the app it should be. Nothing was changed.');
  return app;
}
// Waits for the app to close, swaps it, and opens it again. If the swap fails, the old one goes back.
const SWAP = `pid=$1; new=$2; app=$3; dir=$4; shift 4
i=0; while kill -0 "$pid" 2>/dev/null; do i=$((i+1)); [ $i -gt 240 ] && exit 1; sleep 0.5; done
if mv "$app" "$dir/old.app"; then
  if ! ditto "$new" "$app"; then rm -rf "$app"; mv "$dir/old.app" "$app"; fi
fi
open -n "$app" --args "$@"
rm -rf "$dir"`;
export function swapMac(newApp: string, app: string, dir: string, args: string[]) { spawn('/bin/sh', ['-c', SWAP, 'update', String(process.pid), newApp, app, dir, ...args], { detached: true, stdio: 'ignore' }).unref(); }
/** Windows: the setup file knows it is updating, skips its questions, and reopens the app. */
export const startWindows = (exe: string) => new Promise<void>((ok, no) => { const c = spawn(exe, ['--updated'], { detached: true, stdio: 'ignore' }); c.once('error', no); c.once('spawn', () => { c.unref(); ok(); }); });
