// Passes a board's pictures between co-writers. Each one is asked for by name, and the name is a fingerprint of the
// contents, so what arrives is either exactly the right picture or thrown away.
import { isPictureName, pictureName, pictureSize } from './board';
const ASK = 0, GIVE = 1, NONE = 2, AT_ONCE = 3, PATIENCE = 60000;
export interface Shelf {
  /** Pictures on the board whose files are not here. */
  missing(): Promise<string[]>;
  /** Only ever a picture on this script's board. */
  find(name: string): Promise<Uint8Array | null>;
  keep(name: string, bytes: Uint8Array): Promise<void>;
}
const pack = (kind: number, name: string, body = new Uint8Array() as Uint8Array) => { const m = new Uint8Array(33 + body.length); m[0] = kind; for (let i = 0; i < 32; i++) m[i + 1] = parseInt(name.slice(i * 2, i * 2 + 2), 16); m.set(body, 33); return m; };

export class PictureShare {
  private peers = new Set<string>();
  private asked = new Map<string, { peer: string; at: number }>();
  private without = new Map<string, Set<string>>(); // who has said they do not have it
  private timer = setInterval(() => { this.without.clear(); this.look(); }, 15000);
  private looking = false; private again = false; private closed = false;
  constructor(private shelf: Shelf, private send: (data: Uint8Array, to: string) => void, private now = Date.now) {}
  join(peer: string) { this.peers.add(peer); this.look(); }
  leave(peer: string) { this.peers.delete(peer); for (const [n, a] of this.asked) if (a.peer === peer) this.asked.delete(n); for (const s of this.without.values()) s.delete(peer); this.look(); }
  /** Ask for whatever is missing. Call it whenever the board changes. */
  async look(): Promise<void> {
    if (this.closed || !this.peers.size) return;
    if (this.looking) { this.again = true; return; }
    this.looking = true;
    try {
      const need = await this.shelf.missing();
      for (const [n, a] of this.asked) if (this.now() - a.at > PATIENCE || !need.includes(n)) this.asked.delete(n);
      for (const n of need) {
        if (this.closed || this.asked.size >= AT_ONCE) break;
        if (this.asked.has(n)) continue;
        const peer = [...this.peers].find(p => !this.without.get(n)?.has(p)); if (!peer) continue;
        this.asked.set(n, { peer, at: this.now() }); this.send(pack(ASK, n), peer);
      }
    } catch (e) { console.warn('Could not look for pictures', e); } finally { this.looking = false; }
    if (this.again) { this.again = false; await this.look(); }
  }
  async receive(data: Uint8Array, peer: string): Promise<void> {
    if (this.closed || data.length < 33) return;
    const name = [...data.subarray(1, 33)].map(x => x.toString(16).padStart(2, '0')).join(''), body = data.slice(33); if (!isPictureName(name)) return;
    try {
      if (data[0] === ASK) { const b = await this.shelf.find(name); if (!this.closed) this.send(b ? pack(GIVE, name, b) : pack(NONE, name), peer); return; }
      if (this.asked.get(name)?.peer !== peer) return; // never take what was not asked for
      if (data[0] === GIVE && pictureSize(body) && (await pictureName(body)) === name) await this.shelf.keep(name, body);
      else this.without.set(name, (this.without.get(name) ?? new Set()).add(peer));
      this.asked.delete(name);
    } catch (e) { this.asked.delete(name); console.warn('A picture did not arrive', e); return; }
    await this.look();
  }
  close() { this.closed = true; clearInterval(this.timer); this.peers.clear(); this.asked.clear(); }
}
