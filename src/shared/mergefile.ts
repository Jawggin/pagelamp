// The file two writers can pass back and forth. It holds the document with its history, so it
// merges into the copy you already have instead of making a second one.
import * as Y from 'yjs';
const MAGIC = 'COWRITE1\n';
/** Pictures go after the document, where versions from before boards do not look. */
export interface MergeFile { doc: string; state: Uint8Array; pictures?: Uint8Array[] }
export function writeMergeFile(f: MergeFile): Uint8Array {
  const pics = f.pictures ?? [], parts = [f.state, ...pics];
  const head = new TextEncoder().encode(MAGIC + JSON.stringify({ doc: f.doc, ...(pics.length && { size: f.state.length, pictures: pics.map(p => p.length) }) }) + '\n'), out = new Uint8Array(parts.reduce((n, p) => n + p.length, head.length));
  out.set(head); let at = head.length; for (const p of parts) { out.set(p, at); at += p.length; } return out;
}
export const isMergeFile = (b: Uint8Array) => new TextDecoder().decode(b.slice(0, MAGIC.length)) === MAGIC;
export function readMergeFile(b: Uint8Array): MergeFile {
  const end = b.indexOf(10, MAGIC.length);
  try {
    if (!isMergeFile(b) || end < 0) throw 0;
    const { doc, size, pictures: sizes } = JSON.parse(new TextDecoder().decode(b.slice(MAGIC.length, end))); let at = end + 1;
    const take = (n: unknown) => { if (!Number.isInteger(n) || (n as number) < 1 || at + (n as number) > b.length) throw 0; return b.slice(at, at += n as number); };
    const state = size === undefined ? b.slice(at) : take(size), pictures = size === undefined || !Array.isArray(sizes) ? [] : sizes.map(take);
    if (typeof doc !== 'string' || !doc) throw 0;
    Y.applyUpdate(new Y.Doc(), state);
    return { doc, state, pictures };
  } catch { throw new Error('This script file is damaged. Ask for it to be sent again.'); }
}
