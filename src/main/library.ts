// Scripts on disk: one folder each, holding the document, a small info file and daily backups.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import * as Y from 'yjs';
import type { Opened, Place, ScriptInfo } from '../shared/api';
import type { Script } from '../shared/script';
import { layout } from '../shared/layout';
import { followMoves } from '../shared/moves';
import { copyBoard, isPictureName, pictureSize, picturesIn } from '../shared/board';
import { copyCards, setPrompts } from '../shared/cards';
import * as ydoc from '../shared/ydoc';

const KEEP = 10;
const ID = /^[0-9a-f-]{36}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Write to one side, then swap in, so a crash can never leave half a file. */
export async function writeSafely(file: string, data: Uint8Array | string) {
  const tmp = `${file}.${randomUUID().slice(0, 8)}.tmp`;
  try {
    const h = await fs.open(tmp, 'w');
    try { await h.writeFile(data); await h.sync(); } finally { await h.close(); }
    await fs.rename(tmp, file);
  } catch (e) { await fs.rm(tmp, { force: true }); throw e; }
}

export class Library {
  private queue = new Map<string, Promise<unknown>>();
  constructor(private root: string, private now: () => Date = () => new Date()) {}

  dir(id: string) { if (!ID.test(id)) throw new Error('Bad script id'); return path.join(this.root, id); }
  private file(id: string) { return path.join(this.dir(id), 'script.bin'); }
  private infoFile(id: string) { return path.join(this.dir(id), 'info.json'); }

  /** One operation at a time per script. */
  private inOrder<T>(id: string, f: () => Promise<T>): Promise<T> {
    const p = (this.queue.get(id) ?? Promise.resolve()).catch(() => {}).then(f);
    this.queue.set(id, p); p.catch(() => {});
    return p;
  }

  async list(): Promise<ScriptInfo[]> {
    await fs.mkdir(this.root, { recursive: true });
    const ids = (await fs.readdir(this.root)).filter(n => ID.test(n));
    const all = await Promise.all(ids.map(id => this.info(id).catch(() => null)));
    return all.filter((x): x is ScriptInfo => !!x).sort((a, b) => b.updated - a.updated);
  }
  async info(id: string): Promise<ScriptInfo> {
    try { const i = JSON.parse(await fs.readFile(this.infoFile(id), 'utf8')); if (typeof i.title === 'string') return { ...i, id }; } catch { /* rebuild below */ }
    const { doc } = await this.read(id), st = await fs.stat(this.file(id)).catch(() => null), s = ydoc.readScript(doc);
    const t = st?.mtimeMs ?? Date.now();
    return { id, title: s.titlePage.title || 'Untitled script', created: t, updated: t, pages: layout(s.blocks).count };
  }
  private writeInfo(i: ScriptInfo) { return writeSafely(this.infoFile(i.id), JSON.stringify(i, null, 2)); }

  private async read(id: string) {
    const tries = [this.file(id), ...(await this.backups(id)).map(d => path.join(this.dir(id), 'backups', d + '.bin'))];
    for (const [n, f] of tries.entries()) {
      try { const doc = ydoc.load(new Uint8Array(await fs.readFile(f))); if (ydoc.readBlocks(doc).length) return { doc, recovered: n > 0 }; } catch { /* try an older copy */ }
    }
    throw new Error('This script could not be read.');
  }
  async open(id: string, looking = true): Promise<Opened> {
    return this.inOrder(id, async () => {
      const { doc, recovered } = await this.read(id);
      if (recovered) {
        await fs.rename(this.file(id), path.join(this.dir(id), `damaged-${Date.now()}.bin`)).catch(() => {});
        await writeSafely(this.file(id), ydoc.save(doc));
      }
      const { seen, ...info } = await this.info(id);
      if (seen && looking) await this.writeInfo(info);
      return { info, state: ydoc.save(doc), recovered, ...(seen && { seen: new Uint8Array(Buffer.from(seen, 'base64')) }) };
    });
  }
  /** `like` is a script whose board comes along. */
  async add(s: Script, like?: { id: string; doc: Y.Doc }): Promise<ScriptInfo> {
    const id = randomUUID(), t = this.now().getTime();
    await fs.mkdir(this.dir(id), { recursive: true });
    const title = s.titlePage.title || 'Untitled script', doc = ydoc.newDoc({ ...s, titlePage: { ...s.titlePage, title } });
    if (Array.isArray(s.cards)) setPrompts(doc, s.cards);
    if (like) { copyCards(like.doc, doc); copyBoard(like.doc, doc); for (const n of picturesIn(doc)) { const b = await this.picture(like.id, n); if (b) await this.keepPicture(id, n, b); } }
    const info = { id, title, created: t, updated: t, pages: layout(s.blocks).count, doc: ydoc.docId(doc) };
    await writeSafely(this.file(id), ydoc.save(doc));
    await this.writeInfo(info);
    return info;
  }
  /** Bring in someone's copy of a script: into mine if I have it, otherwise as a new one. */
  async receive(state: Uint8Array, code?: string, pictures: Uint8Array[] = []): Promise<ScriptInfo> {
    const i = await this.receiveDoc(state, code), want = new Set(picturesIn(ydoc.load(state)));
    for (const b of pictures) { const n = createHash('sha256').update(b).digest('hex'); if (want.has(n) && pictureSize(b)) await this.keepPicture(i.id, n, b); }
    return i;
  }
  private async receiveDoc(state: Uint8Array, code?: string): Promise<ScriptInfo> {
    const doc = ydoc.load(state), name = ydoc.peekDocId(doc), s = ydoc.readScript(doc);
    if (!name || !s.blocks.length) throw new Error('There is no script in there yet.');
    const mine = await this.findDoc(name);
    if (mine) return this.inOrder(mine.id, async () => {
      const { trashedAt: _, ...info } = await this.info(mine.id), here = (await this.read(mine.id)).doc;
      const seen = info.seen ?? Buffer.from(Y.encodeStateVector(here)).toString('base64');
      followMoves(here);
      Y.applyUpdate(here, state);
      const now = ydoc.readScript(here);
      await this.backup(mine.id);
      await writeSafely(this.file(mine.id), ydoc.save(here));
      const next = { ...info, seen, doc: name, ...(code && { code }), title: now.titlePage.title || info.title, pages: layout(now.blocks).count, updated: this.now().getTime() };
      await this.writeInfo(next);
      return next;
    });
    const id = randomUUID(), t = this.now().getTime();
    await fs.mkdir(this.dir(id), { recursive: true });
    const info: ScriptInfo = { id, title: s.titlePage.title || 'Untitled script', created: t, updated: t, pages: layout(s.blocks).count, doc: name, ...(code && { code }) };
    await writeSafely(this.file(id), state);
    await this.writeInfo(info);
    return info;
  }
  private async findDoc(name: string) {
    const all = await this.list();
    return all.find(i => i.doc === name && !i.trashedAt) ?? all.find(i => i.doc === name);
  }
  async setCode(id: string, code: string | null) {
    return this.inOrder(id, async () => { const { code: _, ...i } = await this.info(id); await this.writeInfo(code ? { ...i, code } : i); });
  }
  async save(id: string, state: Uint8Array, i: { title: string; pages: number }, looking = true) {
    return this.inOrder(id, async () => {
      const { seen, ...rest } = await this.info(id), old = looking || !seen ? rest : { ...rest, seen };
      const doc = ydoc.peekDocId(ydoc.load(state)); // also refuses to store anything unreadable
      await this.backup(id);
      await writeSafely(this.file(id), state);
      await this.writeInfo({ ...old, ...(doc && { doc }), title: String(i.title).trim().slice(0, 200) || 'Untitled script', pages: i.pages, updated: this.now().getTime() });
    });
  }
  // ---------- the board's pictures ----------
  private shelf(id: string) { return path.join(this.dir(id), 'pictures'); }
  private pictureFile(id: string, name: string) { if (!isPictureName(name)) throw new Error('Bad picture name'); return path.join(this.shelf(id), name + '.webp'); }
  /** Kept only if it is a picture and its name is its fingerprint. */
  async keepPicture(id: string, name: string, bytes: Uint8Array) {
    const f = this.pictureFile(id, name);
    if (!(bytes instanceof Uint8Array) || !pictureSize(bytes) || createHash('sha256').update(bytes).digest('hex') !== name) throw new Error('That picture could not be saved.');
    if (await fs.stat(f).catch(() => null)) return;
    await fs.mkdir(this.shelf(id), { recursive: true }); await writeSafely(f, bytes);
  }
  async picture(id: string, name: string): Promise<Uint8Array | null> { const f = this.pictureFile(id, name); try { return new Uint8Array(await fs.readFile(f)); } catch { return null; } }
  async pictures(id: string): Promise<string[]> { return (await fs.readdir(this.shelf(id)).catch(() => [] as string[])).filter(n => n.endsWith('.webp')).map(n => n.slice(0, -5)).filter(isPictureName); }
  /** Throw out pictures that have been off the board, and out of every backup, for more than a day. */
  private async tidyPictures(id: string) {
    const have = await this.pictures(id); if (!have.length) return;
    const used = new Set<string>();
    for (const f of [this.file(id), ...(await this.backups(id)).map(d => path.join(this.dir(id), 'backups', d + '.bin'))]) picturesIn(ydoc.load(new Uint8Array(await fs.readFile(f)))).forEach(n => used.add(n)); // one unreadable copy stops the tidying
    for (const n of have) if (!used.has(n) && this.now().getTime() - (await fs.stat(this.pictureFile(id, n))).mtimeMs > 864e5) await fs.rm(this.pictureFile(id, n));
  }
  /** The first save of each day keeps a copy of how the script stood before it. */
  private async backup(id: string) {
    const dir = path.join(this.dir(id), 'backups'), f = path.join(dir, today(this.now()) + '.bin');
    if (await fs.stat(f).catch(() => null)) return;
    await fs.mkdir(dir, { recursive: true });
    await writeSafely(f, await fs.readFile(this.file(id)));
    for (const d of (await this.backups(id)).slice(KEEP)) await fs.rm(path.join(dir, d + '.bin'));
    await this.tidyPictures(id).catch(() => {});
  }
  /** Newest first. */
  async backups(id: string): Promise<string[]> {
    const names = await fs.readdir(path.join(this.dir(id), 'backups')).catch(() => [] as string[]);
    return names.filter(n => n.endsWith('.bin')).map(n => n.slice(0, -4)).filter(n => DATE.test(n)).sort().reverse();
  }
  async openBackup(id: string, date: string) {
    if (!DATE.test(date)) throw new Error('Bad date');
    const doc = ydoc.load(new Uint8Array(await fs.readFile(path.join(this.dir(id), 'backups', date + '.bin')))), s = ydoc.readScript(doc);
    s.titlePage.title = `${s.titlePage.title || 'Untitled script'} (backup ${date})`;
    return this.add(s, { id, doc });
  }
  async rename(id: string, title: string) {
    const t = title.trim().slice(0, 200); if (!t) return;
    const { state, info } = await this.open(id, false), doc = ydoc.load(state);
    ydoc.writeTitlePage(doc, { title: t });
    await this.save(id, ydoc.save(doc), { title: t, pages: info.pages }, false);
  }
  async duplicate(id: string) {
    const doc = ydoc.load((await this.open(id, false)).state), s = ydoc.readScript(doc);
    s.titlePage.title = `${s.titlePage.title || 'Untitled script'} copy`;
    return this.add(s, { id, doc });
  }
  async setDismissed(id: string, keys: string[]) {
    return this.inOrder(id, async () => { await this.writeInfo({ ...(await this.info(id)), dismissed: keys.map(String).slice(-500) }); });
  }
  async setVoices(id: string, voices: Record<string, string>) {
    return this.inOrder(id, async () => { await this.writeInfo({ ...(await this.info(id)), voices }); });
  }
  async setPlace(id: string, p: Place) {
    const n = (x: unknown) => Math.max(0, Math.floor(Number(x)) || 0);
    return this.inOrder(id, async () => { await this.writeInfo({ ...(await this.info(id)), place: { name: String(p?.name ?? '').slice(0, 40), line: n(p?.line), offset: n(p?.offset) } }); });
  }
  async setTrashed(id: string, on: boolean) {
    return this.inOrder(id, async () => { const { trashedAt: _, ...i } = await this.info(id); await this.writeInfo(on ? { ...i, trashedAt: this.now().getTime() } : i); });
  }
}
