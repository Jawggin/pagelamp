import { Block, El, Run, Script, TitlePage, block, formatCue, isBlank, looksLikeHeading, parseCue, textOf, upper } from './script';

// ---------- emphasis: ***, **, *, _ act as on/off switches ----------
export function parseInline(src: string): Run[] {
  type Tok = { t: string; mark?: '***' | '**' | '*' | '_'; raw?: string };
  const toks: Tok[] = [];
  const re = /\\([*_\\!@.>~#=[])|(\*{1,3}|_)|([^\\*_]+|\\)/g;
  for (let m; (m = re.exec(src)); ) {
    if (m[1]) toks.push({ t: m[1] });
    else if (m[2]) {
      const before = src[m.index - 1], after = src[m.index + m[2].length];
      const floating = (!before || /\s/.test(before)) && (!after || /\s/.test(after));
      toks.push(floating ? { t: m[2] } : { t: '', mark: m[2] as Tok['mark'], raw: m[2] });
    } else toks.push({ t: m[3] });
  }
  const has = (k: Tok, ch: 'b' | 'i' | 'u') => k.mark && (ch === 'u' ? k.mark === '_' : ch === 'b' ? k.mark.length >= 2 : k.mark === '*' || k.mark === '***');
  for (let again = true; again; ) {
    again = false;
    for (const ch of ['b', 'i', 'u'] as const) {
      const on = toks.filter(k => has(k, ch));
      if (on.length % 2) { const k = on[on.length - 1]; k.t = k.raw!; k.mark = undefined; again = true; }
    }
  }
  const out: Run[] = [];
  let b = false, i = false, u = false;
  for (const k of toks) {
    if (k.mark) { if (has(k, 'b')) b = !b; if (has(k, 'i')) i = !i; if (has(k, 'u')) u = !u; continue; }
    push(out, { t: k.t, b, i, u });
  }
  return out;
}
export function push(out: Run[], r: Run) {
  if (!r.t) return;
  const clean: Run = { t: r.t, ...(r.b && { b: true }), ...(r.i && { i: true }), ...(r.u && { u: true }) };
  const p = out[out.length - 1];
  if (p && !!p.b === !!r.b && !!p.i === !!r.i && !!p.u === !!r.u) p.t += r.t; else out.push(clean);
}
export function formatInline(runs: Run[]): string {
  let out = '', b = false, i = false, u = false;
  const go = (nb: boolean, ni: boolean, nu: boolean) => {
    // Close underline first and open it last, so markers never touch ambiguously.
    if (u && !nu) out += '_';
    out += '*'.repeat((b !== nb ? 2 : 0) + (i !== ni ? 1 : 0));
    if (!u && nu) out += '_';
    b = nb; i = ni; u = nu;
  };
  for (const r of runs) {
    // Emphasis cannot span a line break or hug a space.
    for (const piece of r.t.split(/(\n)/)) {
      if (!piece) continue;
      const m = /^(\s*)([^]*?)(\s*)$/.exec(piece)!;
      if (!m[2]) { if (piece.includes('\n')) go(false, false, false); out += piece; continue; }
      if (m[1]) { go(b && !!r.b, i && !!r.i, u && !!r.u); out += m[1]; }
      go(!!r.b, !!r.i, !!r.u);
      out += m[2].replace(/[\\*_]/g, '\\$&');
      if (m[3]) { go(false, false, false); out += m[3]; }
    }
  }
  go(false, false, false);
  return out;
}

// ---------- reading ----------
const TITLE_KEYS: Record<string, keyof TitlePage> = {
  title: 'title', author: 'author', authors: 'author', source: 'basedOn', contact: 'contact', 'draft date': 'draft', draft: 'draft',
};
const TRANSITION = /^[^a-z]*\bTO:$/;
const FADES = /^(FADE (OUT|IN|TO BLACK)|CUT TO BLACK)[.:]?$/;
const isCue = (l: string) => {
  const name = l.replace(/\([^)]*\)/g, '').replace(/\^$/, '').trim();
  return name.length > 0 && name.length < 45 && /\p{Lu}/u.test(name) && name === name.toUpperCase() && !/[.!?:;,]{1}$/.test(name.replace(/\b(MR|MRS|MS|DR|JR|SR|ST)\.$/, ''));
};

export function parseFountain(input: string): Script & { skipped: number } {
  let src = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
  let skipped = 0;
  src = src.replace(/\/\*[^]*?\*\//g, () => { skipped++; return ''; }).replace(/\[\[[^]*?\]\]/g, () => { skipped++; return ''; });
  const lines = src.split('\n');
  const titlePage: TitlePage = { title: '' };
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  if (/^(title|credit|authors?|source|draft( date)?|contact|copyright|notes)\s*:/i.test(lines[i] ?? '')) {
    let key: keyof TitlePage | null = null;
    for (; i < lines.length && lines[i].trim(); i++) {
      const m = /^([A-Za-z][A-Za-z ]*):\s*(.*)$/.exec(lines[i]);
      if (m && !/^\s/.test(lines[i])) { key = TITLE_KEYS[m[1].toLowerCase()] ?? null; if (key && m[2]) add(key, m[2]); }
      else if (key) add(key, lines[i].trim());
    }
    titlePage.include = !!(titlePage.title || titlePage.author);
  }
  function add(k: keyof TitlePage, v: string) {
    const clean = parseInline(v).map(r => r.t).join('');
    (titlePage as any)[k] = (titlePage as any)[k] ? (titlePage as any)[k] + '\n' + clean : clean;
  }
  const blocks: Block[] = [];
  const add2 = (el: El, t: string) => blocks.push({ el, runs: t.split('\n').flatMap((l, n) => [...(n ? [{ t: '\n' }] : []), ...parseInline(l)]).reduce<Run[]>((o, r) => (push(o, r), o), []) });
  const blankAt = (n: number) => n < 0 || n >= lines.length || lines[n] === '' || (lines[n].trim() === '' && lines[n].length < 2);
  while (i < lines.length) {
    const raw = lines[i], l = raw.trim();
    if (!l) { i++; continue; }
    if (/^={3,}$/.test(l)) { i++; continue; }
    if (/^#/.test(l) || /^=(?!=)/.test(l)) { skipped++; i++; continue; }
    const alone = blankAt(i - 1);
    const noNum = l.replace(/\s*#[^#]+#$/, '');
    if (/^\.[^.]/.test(l)) { add2('scene', noNum.slice(1).trim()); i++; continue; }
    if (looksLikeHeading(l) && alone) { add2('scene', noNum); i++; continue; }
    if (/^>.*<$/.test(l)) { add2('action', l.slice(1, -1).trim()); i++; continue; }
    if (l[0] === '>') { add2('transition', l.slice(1).trim()); i++; continue; }
    if (alone && blankAt(i + 1) && (TRANSITION.test(l) || FADES.test(l))) { add2('transition', l); i++; continue; }
    if (l[0] === '@' || (alone && l[0] !== '!' && !blankAt(i + 1) && isCue(l))) {
      add2('character', formatCueSafe(l.replace(/^@/, '').replace(/\s*\^$/, '')));
      i++;
      let speech: string[] = [];
      const flush = () => { if (speech.length) add2('dialogue', speech.join('\n')); speech = []; };
      for (; !blankAt(i); i++) {
        const d = lines[i].trim();
        if (/^\(.*\)$/.test(d)) { flush(); add2('paren', d); }
        else speech.push(d.replace(/^~/, ''));
      }
      flush();
      continue;
    }
    const para = [raw.trimEnd().replace(/^\s*!/, '')];
    for (i++; !blankAt(i) && !/^\s*[>#]/.test(lines[i]); i++) para.push(lines[i].trimEnd());
    add2('action', para.join('\n').replace(/^~/gm, '').replace(/^ +/, ''));
  }
  return { blocks, titlePage, skipped };
}
const formatCueSafe = (t: string) => { const c = parseCue(t); return c.name ? formatCue(c) : t; };

// ---------- writing ----------
export function toFountain(s: Script): string {
  const out: string[] = [];
  const t = s.titlePage;
  if (t.include) {
    const field = (k: string, v?: string) => { if (v?.trim()) out.push(v.includes('\n') ? `${k}:\n${v.split('\n').map(x => '    ' + x).join('\n')}` : `${k}: ${v}`); };
    field('Title', t.title || 'Untitled'); if (t.author?.trim()) out.push('Credit: written by');
    field('Author', t.author); field('Source', t.basedOn); field('Draft date', t.draft); field('Contact', t.contact);
    out.push('');
  }
  out.push(blocksToFountain(s.blocks));
  return out.join('\n').replace(/\n*$/, '\n');
}
export function blocksToFountain(blocks: Block[]): string {
  let out = '';
  let prev: El | null = null;
  for (const [n, b] of blocks.entries()) {
    const plain = textOf(b);
    if (isBlank(b.el, plain)) continue;
    const speech = b.el === 'dialogue' || b.el === 'paren';
    const attached = speech && prev !== null && ['character', 'dialogue', 'paren'].includes(prev);
    const runs = b.el === 'scene' || b.el === 'character' || b.el === 'transition' ? b.runs.map(r => ({ ...r, t: upper(r.t).replace(/\n/g, ' ') })) : b.runs;
    let line = formatInline(runs).trim();
    const flat = upper(plain).trim();
    if (b.el === 'scene' && (!looksLikeHeading(flat) || line !== flat)) line = '.' + line;
    if (b.el === 'transition' && !(TRANSITION.test(flat) && line === flat) && !FADES.test(line)) line = '> ' + line;
    if (b.el === 'character' && (!isCue(line) || looksLikeHeading(flat) || /^[!@.>#=~]/.test(line))) line = '@' + line;
    if (b.el === 'character' && !blocks[n + 1]?.runs.length && line[0] !== '@') line = '@' + line;
    if (b.el === 'paren' && !/^\(.*\)$/s.test(line)) line = `(${line.replace(/^\(|\)$/g, '')})`;
    if (speech) line = line.split('\n').map(x => (x.trim() ? x : '  ')).join('\n');
    if (b.el === 'action') {
      const first = line.split('\n')[0].trim();
      if (/^[!@.>#=~]/.test(first) || looksLikeHeading(first) || TRANSITION.test(first) || FADES.test(first) || (line.includes('\n') && isCue(first))) line = '!' + line;
      line = line.split('\n').map(x => (x.trim() ? x : '  ')).join('\n');
    }
    out += (out ? (attached ? '\n' : '\n\n') : '') + line;
    prev = b.el;
  }
  return out;
}

// ---------- pasted text ----------
/** Script text from anywhere: Fountain, an email, or copied out of a PDF. */
export function parsePasted(input: string): Block[] {
  let src = input.replace(/\r\n?/g, '\n');
  let lines = src.split('\n').filter(l => !/^\s*\(MORE\)\s*$/i.test(l) && !/^\s*\d{1,3}\.\s*$/.test(l)).map(l => l.replace(/\s*\(CONT['’]D\)\s*$/i, ''));
  // Clipboards often double every line break. Undo that only if nothing is left touching.
  const full = lines.filter(l => l.trim()).length;
  const touching = lines.some((l, i) => l.trim() && lines[i + 1]?.trim());
  if (touching && lines.some(l => !l.trim())) return parseFountain('\n' + lines.join('\n')).blocks;
  lines = lines.filter(l => l.trim());
  if (full < 2) return parseFountain('\n' + lines.join('\n')).blocks;
  // No spacing to go on: read the shape of each line instead.
  const out: Block[] = [];
  let talking = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim(), next = lines[i + 1]?.trim() ?? '';
    if (looksLikeHeading(l)) { out.push(block('scene', l)); talking = false; }
    else if (TRANSITION.test(l) || FADES.test(l)) { out.push(block('transition', l)); talking = false; }
    else if (isCue(l) && next && !isCue(next) && !looksLikeHeading(next)) { out.push(block('character', l)); talking = true; }
    else if (talking && /^\(.*\)$/.test(l)) out.push({ el: 'paren', runs: parseInline(l) });
    else if (talking) {
      const prev = out[out.length - 1];
      if (prev.el === 'dialogue') {
        // A short previous line that ended a sentence means the speech is over.
        const lastLine = textOf(prev).length;
        if (l.length > 40 || (/[.!?…"”]$/.test(textOf(prev)) && lastLine % 36 < 28)) { out.push({ el: 'action', runs: parseInline(l) }); talking = false; }
        else prev.runs.push({ t: ' ' }, ...parseInline(l));
      } else out.push({ el: 'dialogue', runs: parseInline(l) });
    } else out.push({ el: 'action', runs: parseInline(l) });
  }
  return out;
}
