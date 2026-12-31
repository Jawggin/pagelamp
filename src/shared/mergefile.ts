// The file two writers can pass back and forth. It holds the document with its history, so it
// merges into the copy you already have instead of making a second one.
import * as Y from 'yjs';
const MAGIC = 'COWRITE1\n';
export interface MergeFile { doc: string; state: Uint8Array }
export function writeMergeFile(f: MergeFile): Uint8Array {
  const head = new TextEncoder().encode(MAGIC + JSON.stringify({ doc: f.doc }) + '\n'), out = new Uint8Array(head.length + f.state.length);
  out.set(head); out.set(f.state, head.length); return out;
}
export const isMergeFile = (b: Uint8Array) => new TextDecoder().decode(b.slice(0, MAGIC.length)) === MAGIC;
export function readMergeFile(b: Uint8Array): MergeFile {
  const end = b.indexOf(10, MAGIC.length);
  try {
    if (!isMergeFile(b) || end < 0) throw 0;
    const { doc } = JSON.parse(new TextDecoder().decode(b.slice(MAGIC.length, end))), state = b.slice(end + 1);
    if (typeof doc !== 'string' || !doc) throw 0;
    Y.applyUpdate(new Y.Doc(), state);
    return { doc, state };
  } catch { throw new Error('This script file is damaged. Ask for it to be sent again.'); }
}
