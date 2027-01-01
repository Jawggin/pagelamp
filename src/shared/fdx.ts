import { DOMParser } from '@xmldom/xmldom';
import { Block, El, Run, Script, TitlePage, duals, isBlank, isCaps, textOf, upper } from './script';
import { push } from './fountain';

const TYPES: Record<El, string> = {
  scene: 'Scene Heading', action: 'Action', character: 'Character', dialogue: 'Dialogue', paren: 'Parenthetical', transition: 'Transition',
};
const FROM: Record<string, El> = Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [v.toLowerCase(), k as El]));

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
const run = (r: Run, caps = false) => {
  const st = [r.b && 'Bold', r.i && 'Italic', r.u && 'Underline'].filter(Boolean).join('+');
  return `<Text${st ? ` Style="${st}"` : ''}>${esc(caps ? upper(r.t) : r.t)}</Text>`;
};

export function toFdx(s: Script): string {
  const seen = s.blocks.filter(b => !isBlank(b.el, textOf(b))), both = duals(seen), starts = new Set(both.map(d => d.a)), ends = new Set(both.map(d => d.end - 1));
  const body = seen.map((b, i) => `${starts.has(i) ? '    <Paragraph>\n    <DualDialogue>\n' : ''}    <Paragraph Type="${TYPES[b.el]}">${b.runs.map(r => run(r, isCaps(b.el))).join('')}</Paragraph>${ends.has(i) ? '\n    </DualDialogue>\n    </Paragraph>' : ''}`).join('\n');
  const t = s.titlePage;
  const p = (text: string, align = 'Center') => text.split('\n').map(l => `      <Paragraph Alignment="${align}" Type="General"><Text>${esc(l)}</Text></Paragraph>`).join('\n');
  const title = !t.include ? '' : `
  <TitlePage>
    <Content>
${[...Array(15).fill(p('')), p(t.title || 'Untitled'), p(''), t.author ? p('written by') + '\n' + p('') + '\n' + p(t.author) : '', t.basedOn ? p('') + '\n' + p(t.basedOn) : '',
   ...Array(12).fill(p('')), t.draft ? p(t.draft, 'Left') : '', t.contact ? p(t.contact, 'Left') : ''].filter(Boolean).join('\n')}
    </Content>
  </TitlePage>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<FinalDraft DocumentType="Script" Template="No" Version="1">
  <Content>
${body}
  </Content>${title}
</FinalDraft>
`;
}

type N = any;
const kids = (n: N, name?: string): N[] => Array.from(n.childNodes ?? []).filter((c: N) => c.nodeType === 1 && (!name || c.nodeName === name)) as N[];

export function parseFdx(xml: string): Script & { skipped: number } {
  const errors: string[] = [];
  let doc: N = null;
  try { doc = new DOMParser({ onError: (level: string, msg: string) => { if (level !== 'warning') errors.push(msg); } } as any).parseFromString(xml.replace(/^\uFEFF/, ''), 'text/xml'); } catch { /* reported below */ }
  const root = doc?.documentElement;
  if (!root || root.nodeName !== 'FinalDraft') throw new Error('This is not a Final Draft script file.');
  const blocks: Block[] = [];
  let skipped = 0;
  const walk = (content: N) => {
    for (const p of kids(content, 'Paragraph')) {
      const dual = kids(p, 'DualDialogue')[0];
      if (dual) { const from = blocks.length; walk(dual); const second = blocks.slice(from).filter(b => b.el === 'character')[1]; if (second) second.dual = true; continue; }
      skipped += kids(p, 'ScriptNote').length;
      const runs = readRuns(p);
      if (!runs.length) continue;
      const el = FROM[(p.getAttribute('Type') ?? '').toLowerCase()] ?? 'action';
      blocks.push({ el, runs });
    }
  };
  const content = kids(root, 'Content')[0];
  if (content) walk(content);
  const titlePage: TitlePage = { title: '' };
  const tp = kids(root, 'TitlePage')[0], tc = tp && kids(tp, 'Content')[0];
  if (tc) {
    const ps = kids(tc, 'Paragraph').map(p => ({ align: p.getAttribute('Alignment') ?? 'Left', text: readRuns(p).map(r => r.t).join('').trim() })).filter(p => p.text);
    const mid = ps.filter(p => p.align === 'Center').map(p => p.text), side = ps.filter(p => p.align !== 'Center').map(p => p.text);
    titlePage.title = mid.shift() ?? '';
    const by = mid.findIndex(l => /^(written\s+)?by$/i.test(l));
    if (by >= 0) { mid.splice(by, 1); titlePage.author = mid.splice(by, 1)[0]; }
    else if (mid[0] && /^(written\s+)?by\s+/i.test(mid[0])) titlePage.author = mid.shift()!.replace(/^(written\s+)?by\s+/i, '');
    if (mid.length) titlePage.basedOn = mid.join('\n');
    if (side[0] && /\b(draft|\d{4})\b/i.test(side[0]) && !/@/.test(side[0])) titlePage.draft = side.shift();
    if (side.length) titlePage.contact = side.join('\n');
    titlePage.include = !!titlePage.title;
  }
  return { blocks, titlePage, skipped };
}
function readRuns(p: N): Run[] {
  const runs: Run[] = [];
  for (const t of kids(p, 'Text')) {
    const st = t.getAttribute('Style') ?? '';
    push(runs, { t: t.textContent ?? '', b: /Bold/.test(st), i: /Italic/.test(st), u: /Underline/.test(st) });
  }
  return runs;
}
