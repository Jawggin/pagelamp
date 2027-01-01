// A table read: who plays whom, and which line we are on. It travels with the cursors, and is never saved.
export const ME = 'me';
export interface Table { id: string; by: string; cast: Record<string, string>; /** The line being read, by name, and how many steps in we are. */ line: string; n: number }
export interface Next { id: string; n: number }
const text = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');
/** What a co-writer's app says about a table read, or null if it makes no sense. */
export function readTable(v: any): Table | null {
  if (!v || typeof v !== 'object' || !/^[\w-]{8,40}$/.test(text(v.id, 41)) || !/^\d{1,16}:\d{1,16}$/.test(text(v.line, 40)) || !Number.isSafeInteger(v.n) || v.n < 0) return null;
  const cast: Record<string, string> = Object.create(null); if (v.cast && typeof v.cast === 'object') for (const [k, p] of Object.entries(v.cast).slice(0, 200)) if (typeof p === 'string') cast[k.slice(0, 80)] = p.slice(0, 60); return { id: v.id, by: text(v.by, 60), cast, line: v.line, n: v.n };
}
export const readNext = (v: any): Next | null => (v && typeof v.id === 'string' && Number.isSafeInteger(v.n) ? { id: v.id.slice(0, 40), n: v.n } : null);
export const partsOf = (t: Table, person: string) => Object.entries(t.cast).filter(([, p]) => p === person).map(([name]) => name).sort();
