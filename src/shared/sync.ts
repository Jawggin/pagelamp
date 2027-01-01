// Keeps two Yjs documents equal over any connection that can carry bytes.
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, modifyAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import { cleanPresence } from './presence';

const ASK = 0, ANSWER = 1, UPDATE = 2, PRESENCE = 3;
export type Send = (data: Uint8Array, to?: string) => void;
/** Marks changes that arrived in one go after being apart, as opposed to live typing. */
export const CATCH_UP = { name: 'catch-up' };
/** The same, but from a file, so a connected partner still needs to hear about it. */
export const MERGED = { name: 'merged' };
const LIVE = { name: 'live' };

export class Sync {
  private peers = new Map<string, { synced: boolean; clients: Set<number> }>();
  private timer: ReturnType<typeof setInterval>;
  constructor(private doc: Y.Doc, private awareness: Awareness, private send: Send, private changed: () => void = () => {}) {
    doc.on('update', this.onUpdate);
    awareness.on('update', this.onPresence);
    // Now and then, check nothing was missed.
    this.timer = setInterval(() => { if (this.peers.size) this.post(ASK, Y.encodeStateVector(doc)); }, 15000);
  }
  get synced() { return [...this.peers.values()].some(p => p.synced); }
  get count() { return this.peers.size; }

  private post(kind: number, body: Uint8Array, to?: string) {
    const m = new Uint8Array(body.length + 1); m[0] = kind; m.set(body, 1); this.send(m, to);
  }
  private onUpdate = (u: Uint8Array, origin: unknown) => { if (origin !== LIVE && origin !== CATCH_UP && this.peers.size) this.post(UPDATE, u); };
  private onPresence = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
    if (origin !== LIVE && this.peers.size) this.post(PRESENCE, encodeAwarenessUpdate(this.awareness, [...added, ...updated, ...removed]));
  };
  join(peer: string) {
    this.peers.set(peer, { synced: false, clients: new Set() });
    this.post(ASK, Y.encodeStateVector(this.doc), peer);
    if (this.awareness.getLocalState()) this.post(PRESENCE, encodeAwarenessUpdate(this.awareness, [this.doc.clientID]), peer);
    this.changed();
  }
  leave(peer: string) {
    const p = this.peers.get(peer); if (!p) return;
    this.peers.delete(peer);
    removeAwarenessStates(this.awareness, [...p.clients], LIVE);
    this.changed();
  }
  receive(data: Uint8Array, peer: string) {
    if (!this.peers.has(peer)) this.join(peer); // their first words can beat the hello
    const p = this.peers.get(peer)!, body = data.slice(1);
    try {
      if (data[0] === ASK) this.post(ANSWER, Y.encodeStateAsUpdate(this.doc, body), peer);
      else if (data[0] === ANSWER) { Y.applyUpdate(this.doc, body, p.synced ? LIVE : CATCH_UP); if (!p.synced) { p.synced = true; this.changed(); } }
      else if (data[0] === UPDATE) Y.applyUpdate(this.doc, body, p.synced ? LIVE : CATCH_UP);
      else if (data[0] === PRESENCE) {
        const before = new Set(this.awareness.getStates().keys());
        applyAwarenessUpdate(this.awareness, modifyAwarenessUpdate(body, cleanPresence), LIVE);
        for (const id of this.awareness.getStates().keys()) if (!before.has(id) && id !== this.doc.clientID) p.clients.add(id);
        this.changed();
      }
    } catch (e) { console.warn('Ignored a message that could not be read', e); }
  }
  close() {
    clearInterval(this.timer);
    this.doc.off('update', this.onUpdate); this.awareness.off('update', this.onPresence);
    for (const p of [...this.peers.keys()]) this.leave(p);
  }
}
