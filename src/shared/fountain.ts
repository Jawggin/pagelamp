import { duals, Block, El, Run, Script, TitlePage, block, formatCue, isBlank, looksLikeHeading, parseCue, textOf, upper } from './script';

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
      const body = piece.trim(), from = body ? piece.indexOf(body) : piece.length, m = ['', piece.slice(0, from), body, piece.slice(from + body.length)];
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
  const rest = lines.slice(i);
  if (isTight(rest)) return { blocks: readTight(rest), titlePage, skipped };
  const blocks: Block[] = [];
  const add2 = (el: El, t: string) => blocks.push({ el, runs: t.split('\n').flatMap((l, n) => [...(n ? [{ t: '\n' }] : []), ...parseInline(l)]).reduce<Run[]>((o, r) => (push(o, r), o), []) });
  const blankAt = (n: number) => n < 0 || n >= lines.length || lines[n] === '' || (lines[n].trim() === '' && lines[n].length < 2);
  while (i < lines.length) {
    const raw = lines[i], l = raw.trim();
    if (!l) { i++; continue; }
    if (/^={3,}$/.test(l)) { i++; continue; }
    if (/^#/.test(l) || /^=(?!=)/.test(l)) { skipped++; i++; continue; }
    const alone = blankAt(i - 1);
    const noNum = l.replace(/#[^#]+#$/, '').trimEnd();
    if (/^\.[^.]/.test(l)) { add2('scene', noNum.slice(1).trim()); i++; continue; }
    if (looksLikeHeading(l) && alone) { add2('scene', noNum); i++; continue; }
    if (/^>.*<$/.test(l)) { add2('action', l.slice(1, -1).trim()); i++; continue; }
    if (l[0] === '>') { add2('transition', l.slice(1).trim()); i++; continue; }
    if (alone && blankAt(i + 1) && (TRANSITION.test(l) || FADES.test(l))) { add2('transition', l); i++; continue; }
    if (l[0] === '@' || (alone && l[0] !== '!' && !blankAt(i + 1) && isCue(l))) {
      add2('character', formatCueSafe(l.replace(/^@/, '').replace(/\s*\^$/, ''))); if (/\^$/.test(l)) blocks.at(-1)!.dual = true;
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
  let prev: El | null = null; const seconds = new Set(duals(blocks).map(d => blocks[d.b]));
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
    if (seconds.has(b)) line += ' ^';
    if (b.el === 'paren' && !/^\(.*\)$/s.test(line)) line = `(${line.replace(/^\(|\)$/g, '')})`;
    if (speech) line = line.split('\n').map((x, k, a) => (x.trim() ? (k < a.length - 1 ? x + '  ' : x) : '  ')).join('\n'); // two spaces: this break is meant
    if (b.el === 'action') {
      const first = line.split('\n')[0].trim();
      if (/^[!@.>#=~]/.test(first) || looksLikeHeading(first) || TRANSITION.test(first) || FADES.test(first) || line.includes('\n')) line = '!' + line;
      line = line.split('\n').map(x => (x.trim() ? x : '  ')).join('\n');
    }
    out += (out ? (attached ? '\n' : '\n\n') : '') + line;
    prev = b.el;
  }
  return out;
}

// ---------- scripts without proper spacing ----------
// Typed in a word processor or copied from a page: headings and names sit right against the lines
// around them. Strictly that is one big paragraph, so here the shape of each line decides instead.
const NOT_CUES = /^(LATER|MOMENTS LATER|CONTINUOUS|BLACK|BANG|SILENCE|MONTAGE|INTERCUT|FLASHBACK|END|THE END|TITLE|SUPER|BACK TO SCENE|SAME|CONTINUED|OMITTED)\b/;
const bareCue = (l: string) => l.replace(/\([^)]*\)/g, '').trim();
const maybeCue = (l: string) => isCue(l) && !looksLikeHeading(l) && !FADES.test(l) && bareCue(l).split(/\s+/).length <= 4 && !NOT_CUES.test(l);
const isAside = (l: string) => /^\(.*\)$/.test(l);
const forced = (l: string) => /^\s*!/.test(l);

/** True when a heading, or a name followed by a parenthetical, is stuck to the line above it. */
function isTight(lines: string[]): boolean {
  let block = false; // inside a paragraph marked as action on purpose
  return lines.some((raw, i) => {
    const l = raw.trim(), above = lines[i - 1]?.trim() ?? '';
    if (!l) { block = false; return false; }
    if (!above) block = forced(raw);
    if (block || !above) return false;
    return (looksLikeHeading(l) && l.length < 90 && !/[a-z]{3}.*[.!?]$/.test(l)) || (maybeCue(l) && !maybeCue(above) && !isAside(above) && isAside(lines[i + 1]?.trim() ?? ''));
  });
}
/** Was this break only the edge of a page, rather than a new thought? */
const wrapped = (a: string, b: string, width: number) => {
  if (/ {2}$/.test(a)) return false;
  const x = a.trim(), y = b.trim(); if (!x || !y) return false;
  const full = x.length <= width + 2 && x.length + 1 + y.split(/\s/)[0].length > width;
  return !/[.!?:…"”)-]$/.test(x) ? full || /^\p{Ll}/u.test(y) : full && /^\p{Ll}/u.test(y);
};
function readTight(lines: string[]): Block[] {
  const out: Block[] = [], put = (el: El, t: string) => out.push({ el, runs: parseInline(t.trim()) });
  for (let i = 0; i < lines.length; ) {
    if (!lines[i].trim()) { i++; continue; }
    let end = i; while (end < lines.length && lines[end].trim()) end++;
    const group = lines.slice(i, end); i = end;
    if (forced(group[0])) { out.push({ el: 'action', runs: group.flatMap((l, n) => [...(n ? [{ t: '\n' }] : []), ...parseInline(n ? l.trimEnd() : l.trim().slice(1))]).reduce<Run[]>((o, r) => (push(o, r), o), []) }); continue; }
    // One long line means nobody broke lines by hand here: each line is a whole paragraph.
    const whole = group.some(l => l.trim().length > 62);
    for (let k = 0; k < group.length; ) {
      const l = group[k].trim(), next = group[k + 1]?.trim() ?? '';
      if (/^={3,}$/.test(l)) { k++; continue; }
      if (/^\.[^.]/.test(l)) { put('scene', l.slice(1)); k++; continue; }
      if (looksLikeHeading(l) && l.length < 90) { put('scene', l.replace(/#[^#]+#$/, '').trimEnd()); k++; continue; }
      if (TRANSITION.test(l) || FADES.test(l)) { put('transition', l); k++; continue; }
      if (l[0] === '@' || (maybeCue(l) && next && !maybeCue(next) && !looksLikeHeading(next))) {
        put('character', formatCueSafe(l.replace(/^@/, '').replace(/\s*\^$/, ''))); if (/\^$/.test(l)) out.at(-1)!.dual = true; k++;
        for (let said = 0; k < group.length; ) {
          const d = group[k].trim();
          if (isAside(d) && (!said || (group[k + 1] && !whole))) { put('paren', d); k++; continue; }
          if (looksLikeHeading(d) || TRANSITION.test(d) || FADES.test(d) || (maybeCue(d) && group[k + 1] && !maybeCue(group[k + 1].trim()))) break;
          const before = group[k - 1];
          if (said && !wrapped(before, d, 35) && (whole || d.length > 40 || (/[.!?…"”]$/.test(before.trim()) && before.trim().length + 1 + d.split(/\s/)[0].length <= 35))) break;
          const last = out[out.length - 1];
          if (last.el === 'dialogue') { push(last.runs, { t: wrapped(before, d, 35) || !whole ? ' ' : '\n' }); parseInline(d).forEach(r => push(last.runs, r)); } else put('dialogue', d);
          said++; k++;
        }
        continue;
      }
      let t = l; while (group[k + 1] && wrapped(group[k], group[k + 1], 60) && !looksLikeHeading(group[k + 1]) && !maybeCue(group[k + 1].trim())) t += ' ' + group[++k].trim();
      put('action', t); k++;
    }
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
  return readTight(lines);
}
