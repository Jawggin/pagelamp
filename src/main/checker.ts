// The grammar checker, in a process of its own. It reads text and answers; it has no way to reach the internet or a file of yours.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { Dialect, LocalLinter, createBinaryModuleFromUrl } from 'harper.js';
import { offRules, type Hit } from '../shared/slips';

const load = (async () => {
  const binary = createBinaryModuleFromUrl('data:application/wasm;base64,' + readFileSync(path.join(workerData.dir, 'harper.wasm')).toString('base64'));
  const make = async (dialect: Dialect) => { const l = new LocalLinter({ binary, dialect }); await l.setup(); const c = await l.getLintConfig(); for (const r of offRules) if (r in c) c[r] = false; await l.setLintConfig(c); return l; };
  return [await make(Dialect.American), await make(Dialect.British)];
})();
async function look(l: LocalLinter, text: string): Promise<Hit[]> {
  const out: Hit[] = []; for (const [rule, found] of Object.entries(await l.organizedLints(text, { language: 'plaintext' }))) for (const x of found) { const s = x.span(), fixes = x.suggestions().slice(0, 3).map(y => y.get_replacement_text()); out.push({ rule, from: s.start, to: s.end, fixes, say: x.message().replace(/`([^`]+)`/g, '“$1”') }); } return out;
}
/** Only what both American and British English would question, so colour and color are both fine. */
parentPort!.on('message', async ({ id, text }: { id: number; text: string }) => {
  try { const [us, uk] = await load, a = await look(us, text), b = a.length ? await look(uk, text) : []; parentPort!.postMessage({ id, hits: a.filter(x => b.some(y => y.rule === x.rule && y.from === x.from)) }); }
  catch (e) { parentPort!.postMessage({ id, hits: [], error: String(e) }); }
});
