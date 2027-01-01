// Asks the checker about lines of text, remembers the answers, and lets the checker go when it has been idle.
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import type { Hit } from '../shared/slips';
const IDLE = 60000, KEEP = 8000, LONGEST = 5000;
export class Words {
  private worker: Worker | null = null; private waiting = new Map<number, (h: Hit[]) => void>(); private known = new Map<string, Hit[]>(); private next = 0; private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(private dir: string) {}
  private start() {
    if (this.worker) return this.worker; const w = new Worker(path.join(this.dir, 'checker.cjs'), { workerData: { dir: this.dir } }); w.unref();
    w.on('message', ({ id, hits, error }: { id: number; hits: Hit[]; error?: string }) => { if (error) console.warn('The grammar checker had trouble', error); this.waiting.get(id)?.(hits); this.waiting.delete(id); if (!this.waiting.size) this.rest(); });
    const gone = () => { if (this.worker === w) this.worker = null; for (const f of this.waiting.values()) f([]); this.waiting.clear(); }; w.on('error', e => { console.warn('The grammar checker stopped', e); gone(); }); w.on('exit', gone); return (this.worker = w);
  }
  private rest() { clearTimeout(this.timer); this.timer = setTimeout(() => this.stop(), IDLE); this.timer.unref?.(); }
  stop() { clearTimeout(this.timer); const w = this.worker; this.worker = null; w?.terminate(); }
  async check(texts: string[]): Promise<Hit[][]> {
    clearTimeout(this.timer); return Promise.all(texts.slice(0, 200).map(async t => {
      const text = String(t).slice(0, LONGEST), had = this.known.get(text); if (had) return had;
      const hits = await new Promise<Hit[]>(done => { const id = ++this.next; this.waiting.set(id, done); this.start().postMessage({ id, text }); }); if (this.known.size >= KEEP) this.known.delete(this.known.keys().next().value!); this.known.set(text, hits); return hits;
    }));
  }
}
