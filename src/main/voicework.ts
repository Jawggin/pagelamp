// Makes speech, in a process of its own: it is heavy work, and nothing that goes wrong here can touch the script.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { brotliDecompressSync } from 'node:zlib';
import { InferenceSession, Tensor } from 'onnxruntime-node';
import { type Accent, Pronouncer } from '../shared/pronounce';
import { MOST_SOUNDS, soundIds } from '../shared/voices';
const [, , models, dictionaries] = process.argv, port = (process as unknown as { parentPort: { on(e: 'message', f: (m: { data: Ask }) => void): void; postMessage(m: unknown): void } }).parentPort;
interface Ask { id: number; text: string; voice: string; speed: number }
let session: Promise<InferenceSession> | null = null; const speakers = new Map<Accent, Pronouncer>(), styles = new Map<string, Float32Array>();
const ready = () => (session ??= InferenceSession.create(path.join(models, 'model.onnx'), { intraOpNumThreads: 2, interOpNumThreads: 1, logSeverityLevel: 3 })); // two threads leave the rest of the computer free
function pronouncer(a: Accent) { let p = speakers.get(a); if (!p) { p = new Pronouncer(JSON.parse(brotliDecompressSync(readFileSync(path.join(dictionaries, `${a}.json.br`))).toString()), a); speakers.set(a, p); } return p; }
function style(v: string) { let s = styles.get(v); if (!s) { const f = path.join(models, `${v}.bin`); if (!/^[ab][fm]_[a-z]+$/.test(v) || !existsSync(f)) throw new Error('That voice is missing.'); const b = readFileSync(f); s = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); styles.set(v, s); } return s; }
async function speak({ text, voice, speed }: Ask): Promise<Int16Array> {
  const ids = soundIds(pronouncer(voice[0] === 'b' ? 'gb' : 'us').say(text)); if (!ids.length) return new Int16Array(0);
  const s = style(voice), n = Math.min(ids.length, MOST_SOUNDS), at = 256 * Math.min(n, s.length / 256 - 1), input = [0, ...ids, 0];
  const out = await (await ready()).run({ input_ids: new Tensor('int64', BigInt64Array.from(input.map(BigInt)), [1, input.length]), style: new Tensor('float32', s.slice(at, at + 256), [1, 256]), speed: new Tensor('float32', [speed], [1]) });
  const wave = Object.values(out)[0].data as Float32Array, quiet = (x: number) => Math.abs(x) < .004; let a = 0, b = wave.length; while (a < b && quiet(wave[a])) a++; while (b > a && quiet(wave[b - 1])) b--; // the model leaves silence at both ends; the reader decides the pauses
  a = Math.max(0, a - 480); b = Math.min(wave.length, b + 1200); const pcm = new Int16Array(b - a); for (let i = a; i < b; i++) pcm[i - a] = Math.round(Math.max(-1, Math.min(1, wave[i])) * 32767); return pcm;
}
let line: Promise<unknown> = Promise.resolve();
port.on('message', ({ data }) => { line = line.then(async () => { try { port.postMessage({ id: data.id, pcm: await speak(data) }); } catch (e) { port.postMessage({ id: data.id, error: e instanceof Error ? e.message : 'The voice stopped working.' }); } }); });
