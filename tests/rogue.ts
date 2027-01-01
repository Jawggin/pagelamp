// A tampered app: it joins with the code like anyone else, then sends whatever it likes, without cleaning any of it.
import { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { Link } from '../src/renderer/link';
import { junk, poison } from './poison';
import { rng } from './util';
export async function attack(code: string, rounds: number) {
  const doc = new Y.Doc(), awareness = new Awareness(doc), link = new Link(doc, awareness, code), r = rng(7), nap = (n: number) => new Promise(f => setTimeout(f, n)); awareness.setLocalStateField('user', { id: 'rogue', name: 'Rogue', color: 'red' });
  for (let i = 0; i < 200 && link.state !== 'connected'; i++) await nap(100); if (link.state !== 'connected') return 'never connected';
  for (let s = 0; s < rounds; s++) { const name = doc.getMap('meta').get('doc'); poison(50 + s, doc); doc.getMap('meta').set('doc', name); for (const k of ['cursor', 'table', 'next', 'user']) awareness.setLocalStateField(k, k === 'cursor' ? { anchor: junk(r, 9), head: junk(r, 9) } : junk(r, 9)); await nap(250); } (window as any).rogue = { doc, link }; return 'done';
}
