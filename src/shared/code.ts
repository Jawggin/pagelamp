// Share codes: 24 random letters and digits (120 bits) plus one that catches typing mistakes.
const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // no I, L, O, U
const check = (s: string) => { let n = 0; for (const c of s) n = (n * 32 + ABC.indexOf(c) + 1) % 31; return ABC[n]; };
export function newCode(): string {
  const s = Array.from(crypto.getRandomValues(new Uint8Array(24)), b => ABC[b & 31]).join('');
  return pretty(s + check(s));
}
const pretty = (s: string) => s.match(/.{5}/g)!.join('-');
/** Forgives spaces, case, and look-alike letters. Null if it cannot be a real code. */
export function readCode(typed: string): string | null {
  const s = typed.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return s.length === 25 && [...s].every(c => ABC.includes(c)) && check(s.slice(0, 24)) === s[24] ? pretty(s) : null;
}
// Friend codes look different on purpose, so the two kinds cannot be mixed up.
export const newFriendCode = () => 'FRIEND-' + newCode();
export function readFriendCode(typed: string): string | null {
  const m = /^\s*friend[\s-]*(.+)$/is.exec(typed), c = m && readCode(m[1]); return c ? 'FRIEND-' + c : null;
}
/** The name of the meeting place. Relays see this, and it cannot be turned back into the code. */
export async function roomFor(code: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('room:' + code));
  return Array.from(new Uint8Array(h).slice(0, 20), b => b.toString(16).padStart(2, '0')).join('');
}
