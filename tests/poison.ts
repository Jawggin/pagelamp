// Scripts full of junk, as a tampered app could send them.
import * as Y from 'yjs';
import { block } from '../src/shared/script';
import { newDoc } from '../src/shared/ydoc';
import { rng } from './util';
export { writeMergeFile } from '../src/shared/mergefile';
export { save } from '../src/shared/ydoc';
const MAPS = ['notes', 'people', 'clients', 'cards', 'cast', 'board', 'moves', 'moveinfo', 'meta', 'prompts'], KEYS = ['__proto__', 'constructor', 'toString', 'text', 'by', 'to', 'at', 'pin', 'was', 'quote', 'change', 'answer', 'say', 'kind', 'pic', 'x', 'w', 'scene', 'name', 'color', 'title', 'doc', 'names', 'reply:x', 'ANA\npic', 'ANA\nwho', '1:0', '999999:999999', 'a b'];
export function junk(r: () => number, deep = 0): any {
  const v: (() => any)[] = [() => null, () => true, () => -1, () => 1e308, () => 'x'.repeat(Math.floor(r() * 3000)), () => '<img src=x onerror=alert(1)>', () => '1:0', () => 'javascript:alert(1)', () => [1, null, { a: 1 }], () => ({ client: 1, clock: -5 }), () => ({ client: 'x', clock: null }), () => ({ client: 1 }), () => ({ name: 5, color: 'red;background:url(//evil)' }), () => ({ from: '1:0', text: 7, set: {} }), () => new Uint8Array([1, 2, 3]), () => '[{"line":"1:0","el":"scene","was":"x","text":"y"}]', () => '\u202e\u0000\uffff', () => 'f'.repeat(64)];
  if (deep < 2 && r() < .35) { const m = new Y.Map(); for (let i = 0; i < 6; i++) m.set(KEYS[Math.floor(r() * KEYS.length)], junk(r, deep + 1)); return m; } if (deep < 2 && r() < .05) return new Y.Text('t'); if (deep < 2 && r() < .05) { const a = new Y.Array(); a.insert(0, [1, 'x']); return a; } return v[Math.floor(r() * v.length)]();
}
export { load } from '../src/shared/ydoc';
export const poison = (seed: number, into?: Y.Doc) => {
  const r = rng(seed * 991), d = into ?? newDoc({ blocks: [block('scene', 'INT. A - DAY'), block('character', 'ANA'), block('dialogue', 'Hi.'), block('action', 'x')], titlePage: { title: 'T' } });
  d.transact(() => { for (const m of MAPS) for (let i = 0; i < 8; i++) d.getMap(m).set(r() < .5 ? KEYS[Math.floor(r() * KEYS.length)] : `k${i}`, junk(r));
    const f = d.getXmlFragment('script'); for (let i = 0; i < 6; i++) { const e = new Y.XmlElement(r() < .7 ? 'line' : 'script'); for (const k of ['el', 'color', 'dual', 'onclick']) if (r() < .6) e.setAttribute(k, (r() < .5 ? junk(r, 9) : 'dialogue') as any); if (r() < .6) e.insert(0, [new Y.XmlText(String(junk(r, 9)))]); if (r() < .2) e.insert(0, [new Y.XmlElement('img')]); f.insert(Math.floor(r() * f.length), [e]); } if (r() < .3) f.insert(0, [new Y.XmlText('loose')]); }); return d;
};
