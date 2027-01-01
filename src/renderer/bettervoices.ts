// The optional download, and playing what comes back.
import { VOICES, VOICE_BYTES, VOICE_RATE } from '../shared/voices';
import type { VoiceInfo } from '../shared/speech';
import { api, attempt, h } from './ui';
let have = false, sound: AudioContext | null = null, showProgress: (n: number) => void = () => {}; api.onVoiceProgress(n => showProgress(n));
export const betterReady = async () => (have = (await api.voiceStatus().catch(() => null))?.ready ?? false);
export const betterList = (): VoiceInfo[] => (have ? VOICES.map(v => ({ voiceURI: v.uri, name: v.name, lang: v.lang, localService: true, better: true, about: v.about })) : []);
export const size = `${Math.round(VOICE_BYTES / 1e6)} MB`;
// Each line is made once; the next few are made while this one plays
const made = new Map<string, Promise<Int16Array>>();
export function clip(text: string, uri: string, rate: number): Promise<Int16Array> {
  const k = `${uri}|${rate}|${text}`; let p = made.get(k); if (!p) { p = api.voiceSay(text, uri, rate); p.catch(() => made.delete(k)); made.set(k, p); if (made.size > 60) made.delete(made.keys().next().value!); } return p;
}
/** Plays it, and returns a way to stop. */
export function play(pcm: Int16Array, done: () => void): () => void {
  if (!pcm.length) { const t = setTimeout(done, 50); return () => clearTimeout(t); } sound ??= new AudioContext(); if (sound.state === 'suspended') sound.resume();
  const b = sound.createBuffer(1, pcm.length, VOICE_RATE), d = b.getChannelData(0); for (let i = 0; i < pcm.length; i++) d[i] = pcm[i] / 32768;
  const s = sound.createBufferSource(); s.buffer = b; s.connect(sound.destination); s.onended = done; s.start(); return () => { s.onended = null; try { s.stop(); } catch { /* already over */ } };
}
/** The part of the Voices window about the download. */
export function betterBox(changed: () => void): HTMLElement {
  const box = h('div', { class: 'better' }), draw = async () => {
    const s = await api.voiceStatus(); have = s.ready;
    if (s.ready) { box.replaceChildren(h('span', {}, `The better voices are on this computer (${VOICES.length}, English).`), h('span', { class: 'fill' }), h('button', { type: 'button', class: 'quiet', onclick: async () => { await attempt(() => api.voiceRemove()); made.clear(); await betterReady(); await draw(); changed(); } }, 'Remove')); return; }
    const bar = h('progress', { max: 100, value: 0, 'aria-label': 'Download' }), start = async () => { box.replaceChildren(h('span', {}, 'Getting the voices…'), bar, h('button', { type: 'button', onclick: () => api.voiceStop() }, 'Stop')); showProgress = n => { bar.value = n; }; const ok = await attempt(() => api.voiceGet()); showProgress = () => {}; await draw(); if (ok) changed(); };
    if (s.getting) { box.replaceChildren(h('span', {}, 'Getting the voices…'), bar, h('button', { type: 'button', onclick: () => api.voiceStop() }, 'Stop')); showProgress = n => { bar.value = n; if (n >= 100) setTimeout(() => draw().then(changed), 800); }; return; }
    box.replaceChildren(h('div', {}, h('strong', {}, `${VOICES.length} better voices`), h('p', { class: 'soft' }, `They sound like people, and speak English. One ${size} download from Hugging Face, then they work without the internet. Your script never leaves this computer.`)), h('button', { type: 'button', onclick: start }, 'Get them'));
  }; draw(); return box;
}
