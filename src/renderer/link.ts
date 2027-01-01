// The live connection between two writers. Public relays only introduce the two computers;
// the script itself then travels directly between them, encrypted.
import { getRelaySockets, joinRoom, type Room } from 'trystero';
import type * as Y from 'yjs';
import type { Awareness } from 'y-protocols/awareness';
import { roomFor } from '../shared/code';
import { Sync } from '../shared/sync';
import { PictureShare, type Shelf } from '../shared/pictures';
import { api } from './ui';

export type LinkState = 'connecting' | 'waiting' | 'syncing' | 'connected' | 'offline';
export class Link {
  state: LinkState = 'connecting';
  /** We found the other person, but the network would not let the two computers talk. */
  blocked = false;
  onChange: () => void = () => {};
  private sync: Sync | null = null;
  private room: Room | null = null;
  private pictures: PictureShare | null = null;
  /** Where the board's pictures are, once the script is open. Until then there are none to give or want. */
  shelf: Shelf | null = null;
  /** The board changed, so there may be pictures to ask for. */
  look() { this.pictures?.look(); }
  private work: Promise<void> = Promise.resolve();
  private closed = false;
  private began = Date.now();
  private poll = window.setInterval(() => this.update(), 1000);
  constructor(readonly doc: Y.Doc, readonly awareness: Awareness, readonly code: string) {
    addEventListener('online', this.up); addEventListener('offline', this.down);
    if (navigator.onLine) this.up(); else this.update();
  }
  private up = () => { this.work = this.work.then(() => this.open()).catch(e => console.warn('Could not start sharing', e)); };
  private down = () => { this.work = this.work.then(() => this.drop()).catch(() => {}); };
  private async open() {
    if (this.room || this.closed) return;
    this.began = Date.now();
    const name = await roomFor(this.code); if (this.closed) return;
    const urls = api.app.relays;
    const room = joinRoom({ appId: api.app.id, password: this.code, identity: 'none', relayConfig: { warnOnRelayFailure: false, ...(urls && { urls, redundancy: urls.length }) } }, name);
    const wire = room.makeAction<Uint8Array>('sync');
    const sync = new Sync(this.doc, this.awareness, (d, to) => { wire.send(d, to ? { target: to } : undefined).catch(() => {}); }, () => this.update());
    const post = room.makeAction<Uint8Array>('pic');
    const pictures = new PictureShare({ missing: async () => (await this.shelf?.missing()) ?? [], find: async n => (await this.shelf?.find(n)) ?? null, keep: async (n, b) => { await this.shelf?.keep(n, b); } }, (d, to) => { post.send(d, { target: to }).catch(() => {}); });
    post.onMessage((d, { peerId }) => { pictures.receive(new Uint8Array(d), peerId); });
    this.room = room; this.sync = sync; this.pictures = pictures;
    room.onError(e => { if (e.code === 'peer-connect-failed') { this.blocked = true; this.update(); } });
    room.onPeerJoin(({ peerId }) => { this.blocked = false; sync.join(peerId); pictures.join(peerId); });
    room.onPeerLeave(({ peerId }) => { sync.leave(peerId); pictures.leave(peerId); });
    wire.onMessage((d, { peerId }) => sync.receive(new Uint8Array(d), peerId));
    this.update();
  }
  private async drop() { const r = this.room; this.sync?.close(); this.sync = null; this.pictures?.close(); this.pictures = null; this.room = null; this.update(); await r?.leave(); }
  private last = '';
  private update() {
    const relays = Object.values(getRelaySockets()).some(s => s.readyState === WebSocket.OPEN);
    this.state = this.sync?.count ? (this.sync.synced ? 'connected' : 'syncing') : !navigator.onLine ? 'offline' : relays ? 'waiting' : Date.now() - this.began < 8000 ? 'connecting' : 'offline';
    const now = [this.state, this.blocked, this.partners.join()].join();
    if (now !== this.last) { this.last = now; this.onChange(); }
  }
  /** Names of the other people here right now. */
  get partners(): string[] {
    const out = new Set<string>();
    if (this.sync?.count) this.awareness.getStates().forEach((s, id) => { if (id !== this.doc.clientID && s.user) out.add(String(s.user.name || 'Your co-writer').slice(0, 40)); });
    return [...out];
  }
  get words(): string {
    if (this.blocked && this.state === 'waiting') return "The network is blocking the connection";
    return { connecting: 'Connecting…', waiting: 'Waiting for your co-writer', syncing: 'Catching up…', offline: "You're offline", connected: `Connected with ${this.partners.join(' and ') || 'your co-writer'}` }[this.state];
  }
  async close() {
    if (this.closed) return;
    this.closed = true; clearInterval(this.poll); this.onChange = () => {};
    removeEventListener('online', this.up); removeEventListener('offline', this.down);
    await this.work; await this.drop();
  }
}
