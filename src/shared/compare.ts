// What is different between two drafts, line by line and then word by word.
import { type Block, textOf } from './script';

export type Op = { kind: 'same'; a: number; b: number } | { kind: 'change'; a: number; b: number } | { kind: 'cut'; a: number } | { kind: 'add'; b: number };
const key = (b: Block) => `${b.el}|${textOf(b).trim()}`, marked = (b: Block) => key(b) + (b.dual ? '^' : '') + JSON.stringify(b.runs.map(r => [r.t.length, !!r.b, !!r.i, !!r.u]));

/** The longest run of things both lists share, in order, as pairs of positions. */
export function shared(a: string[], b: string[]): [number, number][] {
  let lo = 0, ea = a.length, eb = b.length; const head: [number, number][] = [], tail: [number, number][] = [];
  while (lo < ea && lo < eb && a[lo] === b[lo]) { head.push([lo, lo]); lo++; } while (ea > lo && eb > lo && a[ea - 1] === b[eb - 1]) tail.unshift([--ea, --eb]);
  const n = ea - lo, m = eb - lo, mid: [number, number][] = []; if (!n || !m) return [...head, ...tail];
  if (n * m > 4e7) return [...head, ...tail]; // two long scripts with nothing in common
  const w = m + 1, t = new Uint16Array((n + 1) * w); for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i * w + j] = a[lo + i] === b[lo + j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
  for (let i = 0, j = 0; i < n && j < m;) if (a[lo + i] === b[lo + j]) mid.push([lo + i++, lo + j++]); else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) i++; else j++;
  return [...head, ...mid, ...tail];
}
const words = (s: string) => s.match(/\s+|[\p{L}\p{N}'’]+|[^\s\p{L}\p{N}]/gu) ?? [];
/** How alike two lines are, from 0 to 1. */
function alike(a: Block, b: Block) { if (a.el !== b.el) return 0; const x = words(textOf(a).toLowerCase()).filter(w => w.trim()), y = words(textOf(b).toLowerCase()).filter(w => w.trim()); return x.length + y.length ? 2 * shared(x, y).length / (x.length + y.length) : 1; }

export function compare(a: Block[], b: Block[]): Op[] {
  const out: Op[] = []; let i = 0, j = 0;
  const gap = (ea: number, eb: number) => { // between two lines that match: pair up lines that were only reworded
    while (i < ea || j < eb) {
      if (i < ea && j < eb) { let best = -1; for (let k = j; k < Math.min(eb, j + 8); k++) if (alike(a[i], b[k]) >= .5) { best = k; break; } if (best >= 0) { while (j < best) out.push({ kind: 'add', b: j++ }); out.push({ kind: 'change', a: i++, b: j++ }); continue; } }
      if (i < ea) out.push({ kind: 'cut', a: i++ }); else out.push({ kind: 'add', b: j++ });
    }
  };
  for (const [x, y] of shared(a.map(key), b.map(key))) { gap(x, y); out.push(marked(a[x]) === marked(b[y]) ? { kind: 'same', a: x, b: y } : { kind: 'change', a: x, b: y }); i = x + 1; j = y + 1; }
  gap(a.length, b.length); return out;
}
export interface Word { text: string; kind: 'same' | 'cut' | 'add' }
export function compareWords(a: string, b: string): Word[] {
  const x = words(a), y = words(b), out: Word[] = [], put = (text: string, kind: Word['kind']) => { const l = out.at(-1); if (l?.kind === kind) l.text += text; else out.push({ text, kind }); }; let i = 0, j = 0;
  for (const [p, q] of [...shared(x, y), [x.length, y.length]]) { while (i < p) put(x[i++], 'cut'); while (j < q) put(y[j++], 'add'); if (p < x.length) put(x[i++], 'same'); j = q + 1; }
  return out;
}

export interface SceneChange { title: string; kind: 'changed' | 'new' | 'cut' | 'moved'; ops: Op[] }
const sceneOf = (b: Block[]) => { let n = -1; return b.map(x => (x.el === 'scene' ? ++n : n)); };
/** The same changes gathered by scene, leaving out scenes that are just as they were. A scene that only changed place says so once. */
export function byScene(a: Block[], b: Block[], every = compare(a, b)): SceneChange[] {
  const empty = (x: Block) => !textOf(x).trim(), ops = every.filter(o => !(o.kind === 'cut' && empty(a[o.a])) && !(o.kind === 'add' && empty(b[o.b]))); // an empty line more or less is not a change
  const sa = sceneOf(a), sb = sceneOf(b), whole = (x: Block[], s: number[]) => { const m = new Map<number, string>(); x.forEach((l, i) => m.set(s[i], (m.get(s[i]) ?? '') + key(l) + '\n')); return m; }, wa = whole(a, sa), wb = whole(b, sb);
  const inA = new Set(wa.values()), inB = new Set(wb.values()), groups: { key: string; at: number; side: 'a' | 'b'; ops: Op[] }[] = [];
  for (const o of ops) { const side = 'b' in o ? 'b' : 'a', at = side === 'b' ? sb[(o as { b: number }).b] : sa[(o as { a: number }).a], k = side + at, last = groups.at(-1); if (last && (last.key === k || (side === 'a' && last.ops.some(p => 'a' in p && sa[p.a] === at)))) last.ops.push(o); else { const had = side === 'b' && groups.find(g => g.key === k); if (had) had.ops.push(o); else groups.push({ key: k, at, side, ops: [o] }); } }
  return groups.flatMap(({ at, side, ops }): SceneChange[] => {
    if (ops.every(o => o.kind === 'same')) return []; const lines = side === 'b' ? b : a, s = side === 'b' ? sb : sa, head = lines.findIndex((l, i) => s[i] === at && l.el === 'scene'), title = head >= 0 ? textOf(lines[head]).trim() : '';
    const text = (side === 'b' ? wb : wa).get(at)!; if (ops.every(o => o.kind === 'add') && inA.has(text) && text.trim()) return [{ title, kind: 'moved' as const, ops: [] }]; if (ops.every(o => o.kind === 'cut') && inB.has(text) && text.trim()) return [];
    return [{ title, kind: ops.every(o => o.kind === 'add') ? 'new' as const : ops.every(o => o.kind === 'cut') ? 'cut' as const : 'changed' as const, ops }];
  });
}
