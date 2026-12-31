import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { newCode, newFriendCode, readCode, readFriendCode, roomFor } from '../src/shared/code';
import { Book, accepts, answered, cleanBook, delivered, greet, invited, queue, readMessage } from '../src/shared/friends';
import { block } from '../src/shared/script';
import { toFountain } from '../src/shared/fountain';
import { toFdx } from '../src/shared/fdx';
import { load, newDoc, readBlocks, save } from '../src/shared/ydoc';
import { moveLines } from '../src/shared/moves';

const F = (x = {}) => ({ code: newFriendCode(), id: '', name: '', nick: '', added: 1, outbox: [], ...x }), book = (...friends: any[]): Book => ({ friends, invites: [], hidden: false });
describe('friend codes', () => {
  it('cannot be mixed up with script codes', () => { const f = newFriendCode(), s = newCode(); expect(readFriendCode(f)).toBe(f); expect(readFriendCode(f.toLowerCase().replaceAll('-', ' '))).toBe(f); expect(readCode(f)).toBeNull(); expect(readFriendCode(s)).toBeNull(); expect(readFriendCode(f.slice(0, -1))).toBeNull(); });
  it('meet somewhere different from any script', async () => { const s = newCode(); expect(await roomFor('FRIEND-' + s)).not.toBe(await roomFor(s)); });
});
describe('the friends list', () => {
  it('belongs to the first person who answers, and never to me', () => { const f = F(); expect(accepts(f, 'b', 'a')).toBe(true); expect(accepts(f, 'a', 'a')).toBe(false); const b = greet(book(f), f.code, 'b', 'Ben'); expect(b.friends[0]).toMatchObject({ id: 'b', name: 'Ben' }); expect(accepts(b.friends[0], 'c', 'a')).toBe(false); expect(greet(b, f.code, 'b', '').friends[0].name).toBe('Ben'); });
  it('two codes for one person become one, the same on both sides', () => {
    const x = newFriendCode(), y = newFriendCode(), one = [F({ code: x, id: 'b', nick: 'Benny' }), F({ code: y })], other = [F({ code: y }), F({ code: x, id: 'a' })];
    const p = greet(book(...one), y, 'b', 'Ben').friends, q = greet(book(...other), y, 'a', 'Ana').friends; expect(p.length).toBe(1); expect(q.length).toBe(1); expect(p[0].code).toBe(q[0].code); expect(p[0].nick).toBe('Benny');
  });
  it('keeps invitations until they arrive, once each', () => { const f = F(), s = newCode(); let b = queue(queue(book(f), f.code, { code: s, title: 'Old' }), f.code, { code: s, title: 'New' }); expect(b.friends[0].outbox).toEqual([{ code: s, title: 'New' }]); b = delivered(b, f.code, s); expect(b.friends[0].outbox).toEqual([]); const i = { code: s, title: 'T', from: 'Ana', at: 1 }; b = invited(invited(b, i), i); expect(b.invites.length).toBe(1); expect(answered(b, s).invites).toEqual([]); });
  it('survives a damaged file and hostile messages', () => {
    for (const x of [null, 3, [], { friends: 'x', invites: {} }, { friends: [null, { code: 'nope' }, 7] }]) expect(cleanBook(x)).toEqual({ friends: [], invites: [], hidden: false });
    const f = F({ id: 'b', name: 'n'.repeat(500), outbox: [{ code: newCode(), title: 'T' }] }); expect(cleanBook(JSON.parse(JSON.stringify(book(f, f)))).friends).toEqual([{ ...f, name: 'n'.repeat(40) }]);
    expect(cleanBook(book(...Array.from({ length: 60 }, () => F()))).friends.length).toBe(20);
    for (const m of [null, 'x', {}, { t: 'hello' }, { t: 'invite', code: 'bad' }, { t: 'invite', code: newFriendCode() }, { t: 'run', code: newCode() }]) expect(readMessage(m)).toBeNull();
    expect(readMessage({ t: 'hello', id: 'b', name: ' Be\u202en\n ' })).toEqual({ t: 'hello', id: 'b', name: 'Ben' });
  });
});
describe('scene colors', () => {
  const B = [{ ...block('scene', 'INT. A - DAY'), color: 'red' }, block('action', 'x'), { ...block('scene', 'INT. B - DAY'), color: 'blue' }, block('action', 'y')];
  it('are saved, moved and copied with the scene', () => { const d = load(save(newDoc({ blocks: B, titlePage: { title: 'T' } }))); expect(readBlocks(d)).toEqual(B); moveLines(d, 2, 2, 0); expect(readBlocks(d).map(b => b.color)).toEqual(['blue', undefined, 'red', undefined]); });
  it('never leave the app, and nonsense is ignored', () => { const s = { blocks: B, titlePage: { title: 'T' } }; expect(toFountain(s) + toFdx(s)).not.toMatch(/red|blue|color/i); const d = newDoc({ blocks: [{ ...B[0], color: 'url(x)' }, { ...B[1], color: 'red' }], titlePage: { title: 'T' } }); expect(readBlocks(d).map(b => b.color)).toEqual([undefined, undefined]); (d.getXmlFragment('script').get(0) as Y.XmlElement).setAttribute('color', '"><b>'); expect(readBlocks(d)[0].color).toBeUndefined(); });
});
