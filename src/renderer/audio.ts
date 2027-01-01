// Save as audio: the whole read, made on this computer and written to one file.
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { Block } from '../shared/script';
import { type Voice, NARRATOR, pieces, sayLine } from '../shared/speech';
import { VOICE_RATE } from '../shared/voices';
import { api } from './ui';
const AAC = { codec: 'mp4a.40.2', sampleRate: VOICE_RATE * 2, numberOfChannels: 1, bitrate: 96000 };
export const audioKind = async (): Promise<'m4a' | 'wav'> => ((await globalThis.AudioEncoder?.isConfigSupported(AAC).catch(() => null))?.supported ? 'm4a' : 'wav');
export interface Saying { uri: string; text: string; pause: number }
/** Everything that will be said, with a breath between people and a longer one between scenes. */
export function sayings(blocks: Block[], cast: Map<string, Voice>, names: boolean): Saying[] {
  return blocks.flatMap((b, i) => { const s = sayLine(blocks, i, names); if (!s) return []; const uri = (cast.get(s.who) ?? cast.get(NARRATOR))?.uri ?? ''; return pieces(s.text).map((text, n) => ({ uri, text, pause: n ? .12 : b.el === 'scene' ? .9 : .35 })); });
}
/** Null if it was stopped. */
export async function makeAudio(all: Saying[], kind: 'm4a' | 'wav', progress: (done: number) => void, stopped: () => boolean): Promise<Uint8Array | null> {
  const wave: Int16Array[] = []; let trouble: unknown = null, at = 0; const target = new ArrayBufferTarget(), mux = kind === 'm4a' ? new Muxer({ target, audio: { codec: 'aac', numberOfChannels: 1, sampleRate: AAC.sampleRate }, fastStart: 'in-memory' }) : null;
  const enc = mux && new AudioEncoder({ output: (c, m) => mux.addAudioChunk(c, m), error: e => { trouble = e; } }); enc?.configure(AAC);
  const put = (pcm: Int16Array) => {
    if (!enc) { wave.push(pcm); return; } const d = new Float32Array(pcm.length * 2); for (let i = 0; i < pcm.length; i++) { const a = pcm[i] / 32768, b = (pcm[i + 1] ?? pcm[i]) / 32768; d[i * 2] = a; d[i * 2 + 1] = (a + b) / 2; } // twice as many samples, because every computer can write that
    for (let i = 0; i < d.length; i += AAC.sampleRate) { const part = d.slice(i, i + AAC.sampleRate), a = new AudioData({ format: 'f32-planar', sampleRate: AAC.sampleRate, numberOfChannels: 1, numberOfFrames: part.length, timestamp: Math.round(at / AAC.sampleRate * 1e6), data: part }); enc.encode(a); a.close(); at += part.length; }
  };
  try {
    for (let i = 0, ahead: Promise<Int16Array> | null = null; i < all.length; i++) {
      if (stopped()) return null; const make = (s: Saying) => api.voiceSay(s.text, s.uri, 1), now: Promise<Int16Array> = ahead ?? make(all[i]); ahead = all[i + 1] ? make(all[i + 1]) : null; ahead?.catch(() => {});
      const pcm = await now; if (trouble) throw trouble; if (i) put(new Int16Array(Math.round(all[i].pause * VOICE_RATE))); if (pcm.length) put(pcm); progress((i + 1) / all.length);
    }
    if (enc && mux) { await enc.flush(); if (trouble) throw trouble; mux.finalize(); return new Uint8Array(target.buffer); }
    const n = wave.reduce((t, p) => t + p.length, 0), out = new DataView(new ArrayBuffer(44 + n * 2)), word = (o: number, s: string) => [...s].forEach((c, k) => out.setUint8(o + k, c.charCodeAt(0))); word(0, 'RIFF'); out.setUint32(4, 36 + n * 2, true); word(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true); out.setUint32(24, VOICE_RATE, true); out.setUint32(28, VOICE_RATE * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); word(36, 'data'); out.setUint32(40, n * 2, true); let o = 44; for (const p of wave) for (const x of p) { out.setInt16(o, x, true); o += 2; } return new Uint8Array(out.buffer);
  } finally { if (enc && enc.state !== 'closed') enc.close(); }
}
