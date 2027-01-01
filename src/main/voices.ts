// Fetches the better voices when asked to, checks every byte, and keeps the process that speaks.
import { createHash } from 'node:crypto';
import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { type UtilityProcess, utilityProcess } from 'electron';
import { VOICE_BYTES, VOICE_FILES, VOICE_HOME, betterVoice, isBetter } from '../shared/voices';
const IDLE = 90000, WAITING = 400;
type Waiting = { done: (p: Int16Array) => void; fail: (e: Error) => void };
export class Voices {
  private child: UtilityProcess | null = null; private waiting = new Map<number, Waiting>(); private next = 0; private idle?: NodeJS.Timeout; private getting: AbortController | null = null; private complete: boolean | null = null;
  constructor(private dir: string, private code: string, private home = VOICE_HOME) {}
  private file = (n: string) => path.join(this.dir, n);
  async ready(): Promise<boolean> { return (this.complete ??= (await Promise.all(VOICE_FILES.map(f => fs.stat(this.file(f.name)).then(s => s.size === f.size, () => false)))).every(Boolean)); }
  async status() { return { ready: await this.ready(), getting: !!this.getting, bytes: VOICE_BYTES }; }
  /** Downloads what is missing. Stopping and starting again carries on with the next file. */
  async get(progress: (percent: number) => void): Promise<boolean> {
    if (this.getting) return false; const stop = (this.getting = new AbortController()); let had = 0, said = -1; const tell = (n: number) => { const p = Math.floor((had + n) / VOICE_BYTES * 100); if (p !== said) { said = p; progress(p); } };
    try {
      await fs.mkdir(this.dir, { recursive: true }); const room = await fs.statfs(this.dir); if (room.bavail * room.bsize < VOICE_BYTES * 1.5) throw new Error('There is not enough free space on this computer for the voices.');
      for (const f of VOICE_FILES) {
        const to = this.file(f.name), part = `${to}.part`; if ((await fs.stat(to).catch(() => null))?.size === f.size) { had += f.size; tell(0); continue; }
        const r = await fetch(`${this.home}/${f.from}`, { signal: stop.signal }).catch(() => null); if (stop.signal.aborted) return false; if (!r?.ok || !r.body) throw new Error('The voices could not be downloaded. Check that you are online and try again.');
        const hash = createHash('sha256'), out = await fs.open(part, 'w'); let n = 0;
        try { for await (const b of r.body as unknown as AsyncIterable<Uint8Array>) { n += b.length; if (n > f.size) break; hash.update(b); await out.write(b); tell(n); } } catch (e) { if (!stop.signal.aborted) throw new Error('The download was interrupted. Try again, and it carries on from there.'); } finally { await out.close(); }
        if (stop.signal.aborted) { await fs.rm(part, { force: true }); return false; } if (n !== f.size || hash.digest('hex') !== f.sha) { await fs.rm(part, { force: true }); throw new Error('The voices did not arrive as they should, so they were not used. Try again later.'); }
        await fs.rename(part, to); had += f.size; tell(0);
      }
      this.complete = true; return true;
    } finally { this.getting = null; }
  }
  stop() { this.getting?.abort(); }
  async remove() { this.stop(); this.quit(); this.complete = null; for (const f of VOICE_FILES) { await fs.rm(this.file(f.name), { force: true }); await fs.rm(this.file(f.name) + '.part', { force: true }); } await fs.rmdir(this.dir).catch(() => {}); }
  async say(text: string, uri: string, speed: number): Promise<Int16Array> {
    if (typeof text !== 'string' || !isBetter(uri) || !betterVoice(uri)) throw new Error('That voice is missing.'); if (!(await this.ready())) throw new Error('The better voices are not on this computer yet.'); if (this.waiting.size >= WAITING) throw new Error('Too much to say at once.');
    const c = (this.child ??= await this.start()), id = ++this.next; clearTimeout(this.idle);
    return new Promise((done, fail) => { this.waiting.set(id, { done, fail }); c.postMessage({ id, text: text.slice(0, 1000), voice: uri.slice(7), speed: Math.min(2, Math.max(.5, Number(speed) || 1)) }); });
  }
  private async start(): Promise<UtilityProcess> {
    await this.check(); const c = utilityProcess.fork(path.join(this.code, 'voicework.cjs'), [this.dir, path.join(this.code, 'voices')], { serviceName: 'Voices', stdio: 'ignore', env: { PATH: process.env.PATH ?? '' } });
    c.on('message', (m: { id: number; pcm?: Int16Array; error?: string }) => { const w = this.waiting.get(m.id); this.waiting.delete(m.id); if (m.pcm) w?.done(m.pcm); else w?.fail(new Error(m.error ?? 'The voice stopped working.')); if (!this.waiting.size) { clearTimeout(this.idle); this.idle = setTimeout(() => this.quit(), IDLE); } });
    c.on('exit', () => { if (this.child !== c) return; this.child = null; this.fail('The voice stopped working. Try again, or pick one of the computer’s own voices.'); }); return c;
  }
  private checked = false;
  /** Once each time the app runs, before the model is opened: is it still the file that was downloaded? */
  private async check() {
    if (this.checked) return; const m = VOICE_FILES[0], h = createHash('sha256'); for await (const b of createReadStream(this.file(m.name))) h.update(b as Buffer);
    if (h.digest('hex') !== m.sha) { await fs.rm(this.file(m.name), { force: true }); this.complete = null; throw new Error('The voices are damaged. Download them again.'); } this.checked = true;
  }
  private fail(why: string) { const all = [...this.waiting.values()]; this.waiting.clear(); all.forEach(w => w.fail(new Error(why))); }
  quit() { clearTimeout(this.idle); const c = this.child; this.child = null; c?.kill(); this.fail('Stopped.'); }
}
