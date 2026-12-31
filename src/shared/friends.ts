// The friends list, and what friends say to each other. Each pair shares one private code, which is
// both the address where they meet and the key to it. Nothing here opens or changes a script.
import { readCode, readFriendCode } from './code';

/** `id` and `name` stay empty until the other person has answered for the first time. */
export interface Friend { code: string; id: string; name: string; nick: string; added: number; outbox: { code: string; title: string }[] }
export interface Invite { code: string; title: string; from: string; at: number }
export interface Book { friends: Friend[]; invites: Invite[]; hidden: boolean }
export type Message = { t: 'hello'; id: string; name: string } | { t: 'invite'; code: string; title: string } | { t: 'got'; code: string };
export const MAX = 20;

const str = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, n) : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
export const nameOf = (f: Friend) => f.nick || f.name || 'New friend';

/** Whatever is on disk, only well-formed entries come back. */
export function cleanBook(b: any): Book {
  const offers = (v: unknown) => list(v).flatMap(x => { const code = readCode(str(x?.code, 60)); return code ? [{ code, title: str(x.title, 200) || 'Untitled script' }] : []; });
  const seen = new Set<string>();
  return {
    friends: list(b?.friends).flatMap(f => { const code = readFriendCode(str(f?.code, 60)); if (!code || seen.has(code)) return []; seen.add(code); return [{ code, id: str(f.id, 60), name: str(f.name, 40), nick: str(f.nick, 40), added: num(f.added), outbox: offers(f.outbox).slice(-10) }]; }).slice(0, MAX),
    invites: list(b?.invites).flatMap(i => offers([i]).map(o => ({ ...o, from: str(i.from, 40) || 'A friend', at: num(i.at) }))).slice(-MAX),
    hidden: !!b?.hidden,
  };
}
export function readMessage(m: any): Message | null {
  if (m?.t === 'hello') { const id = str(m.id, 60); return id ? { t: 'hello', id, name: str(m.name, 40) } : null; }
  const code = m?.t === 'invite' || m?.t === 'got' ? readCode(str(m.code, 60)) : null;
  return !code ? null : m.t === 'got' ? { t: 'got', code } : { t: 'invite', code, title: str(m.title, 200) || 'Untitled script' };
}
/** Is this really the person this code belongs to? The first to answer claims it; nobody else can after that. */
export const accepts = (f: Friend, id: string, me: string) => id !== me && (!f.id || f.id === id);

export function greet(b: Book, code: string, id: string, name: string): Book {
  let friends = b.friends.map(f => (f.code === code ? { ...f, id, name: name || f.name } : f));
  // Added each other twice: both sides keep the same one.
  const twins = friends.filter(f => f.id === id).sort((x, y) => (x.code < y.code ? -1 : 1));
  if (twins.length > 1) { const keep = { ...twins[0], nick: twins.map(t => t.nick).find(Boolean) ?? '', outbox: twins.flatMap(t => t.outbox) }; friends = friends.filter(f => f.id !== id || f.code === keep.code).map(f => (f.code === keep.code ? keep : f)); }
  return { ...b, friends };
}
export const queue = (b: Book, code: string, offer: { code: string; title: string }): Book => ({ ...b, friends: b.friends.map(f => (f.code === code ? { ...f, outbox: [...f.outbox.filter(o => o.code !== offer.code), offer].slice(-10) } : f)) });
export const delivered = (b: Book, code: string, script: string): Book => ({ ...b, friends: b.friends.map(f => (f.code === code ? { ...f, outbox: f.outbox.filter(o => o.code !== script) } : f)) });
export const invited = (b: Book, i: Invite): Book => ({ ...b, invites: [...b.invites.filter(x => x.code !== i.code), i].slice(-MAX) });
export const answered = (b: Book, script: string): Book => ({ ...b, invites: b.invites.filter(i => i.code !== script) });
