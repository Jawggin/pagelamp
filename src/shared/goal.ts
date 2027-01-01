// A daily goal, counted in the lines of a page. Only what you write today counts, in any script.
import { ROWS } from './layout';
export interface Today { day: string; rows: number }
export const GOALS = [0, .5, 1, 2, 3, 5];
/** Add what was just written. Cutting takes some back, but never below nothing: cutting yesterday's page is not a debt. */
export const wrote = (t: Today, day: string, rows: number): Today => ({ day, rows: Math.max(0, (t.day === day ? t.rows : 0) + rows) });
export const pagesToday = (t: Today, day: string) => (t.day === day ? t.rows / ROWS : 0);
export const sayPages = (n: number) => (n === .5 ? 'half a page' : `${Math.round(n * 10) / 10} page${n === 1 ? '' : 's'}`);
export const readGoal = (g: unknown) => (GOALS.includes(g as number) ? (g as number) : 0);
export const readToday = (t: any): Today => (typeof t?.day === 'string' && t.rows >= 0 && Number.isFinite(t.rows) ? { day: t.day.slice(0, 10), rows: t.rows } : { day: '', rows: 0 });
