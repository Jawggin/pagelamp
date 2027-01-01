// What a co-writer's app says about itself: their name, their cursor, a table read. Rebuilt from scratch, so only well-formed parts get in.
import { FRAGMENT } from './ydoc';
import { readNext, readTable } from './table';
const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : ''), int = (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 0;
const id = (v: any) => (v && typeof v === 'object' && int(v.client) && int(v.clock) ? { client: v.client, clock: v.clock } : null);
function spot(v: any) { if (!v || typeof v !== 'object') return null; const type = id(v.type), item = id(v.item), tname = v.tname === FRAGMENT ? FRAGMENT : null; return type || item || tname ? { type, tname, item, assoc: Number.isSafeInteger(v.assoc) ? Math.sign(v.assoc) : 0 } : null; }
export function cleanPresence(s: any): Record<string, unknown> | null {
  if (!s || typeof s !== 'object') return null; const anchor = spot(s.cursor?.anchor), head = spot(s.cursor?.head), table = readTable(s.table), next = readNext(s.next);
  return { ...(s.user && typeof s.user === 'object' && { user: { id: str(s.user.id, 60), name: str(s.user.name, 40), color: /^#[0-9a-f]{6}$/i.test(s.user.color) ? s.user.color : '#0f766e' } }), ...(anchor && head && { cursor: { anchor, head } }), ...(table && { table }), ...(next && { next }) };
}
