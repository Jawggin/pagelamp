// How English words sound, in the symbols the Kokoro voices read. The dictionaries and the rules for endings and stress
// follow misaki, by hexgrad (Apache License 2.0, https://github.com/hexgrad/misaki). Words in no dictionary, mostly names,
// are sounded out by the rules at the end of this file.
import { sayNumbers } from './numbers';
type Entry = string | Record<string, string | null>;
export interface Words { g: Record<string, Entry>; s: Record<string, Entry> }
export type Accent = 'us' | 'gb';
const VOWELS = new Set('AIOQWYaiuæɑɒɔəɛɜɪʊʌᵻ'), CONSONANTS = new Set('bdfhjklmnpstvwzðŋɡɹɾʃʒʤʧθ'), TAUS = new Set('AIOWYiuæɑəɛɪɹʊʌ'), HIGH = 'ˈ', LOW = 'ˌ';
const some = (p: string, s: Set<string>) => [...p].some(c => s.has(c));
/** A stress mark belongs right before its vowel. */
const before = (mark: string, p: string) => { const i = [...p].findIndex(c => VOWELS.has(c)); return i < 0 ? p : [...p].toSpliced(i, 0, mark).join(''); };
function stress(p: string, by: number | null): string {
  if (by === null) return p; const has = p.includes(HIGH), low = p.includes(LOW);
  if (by < -1) return p.replaceAll(HIGH, '').replaceAll(LOW, ''); if (by === -1 || (by <= 0 && by >= -.5 && has)) return p.replaceAll(LOW, '').replaceAll(HIGH, LOW);
  if (by >= 0 && by <= 1 && !has && !low) return before(LOW, p); if (by >= 1 && !has && low) return p.replaceAll(LOW, HIGH); return by > 1 && !has && !low ? before(HIGH, p) : p;
}

// Which reading of a word spelled the same, from the words around it. No parser: this gets the everyday cases right.
const POINTS = new Set('the a an this these those my your his her our their its no some any every each another one'.split(' ')), DOERS = new Set('i you we they he she it who to can could will would shall should may might must do does did don’t doesn’t didn’t can’t won’t couldn’t wouldn’t let’s please not never and'.split(' ')), BEEN = new Set('has have had having been'.split(' ')), IS = new Set('is are was were be being am so very too how as more most'.split(' ')), OBJECT = new Set('me him them us it her up down out off over back away in on into at to'.split(' '));
function kind(word: string, prev: string, next: string): string { if (BEEN.has(prev)) return 'VBN'; if (IS.has(prev)) return 'ADJ'; if (POINTS.has(prev)) return 'NOUN'; if (word === 'read' && (prev === 'he' || prev === 'she')) return 'VBD'; if (DOERS.has(prev)) return 'VERB'; return POINTS.has(next) || OBJECT.has(next) ? 'VERB' : 'DEFAULT'; }

const SPELLED = new Set('FBI CIA USA UK EU UN DIY ID TV VIP CEO ATM DNA UFO NYPD LAPD EMT ER ICU DJ PI BBC NBC ABC IRS IQ GPS USB MIT UCLA VCR DVD CD PR HR AI IT AA NA MRI STD CPR RV SUV BMW MC AC DC LA NYC'.split(' ')), OWN: Record<string, string> = { shh: 'ʃː', shhh: 'ʃː', sh: 'ʃː', psst: 'pst', ok: 'ˌOkˈA', tsk: 'tɪsk', grr: 'ɡˈɜɹ', brr: 'bˈɜɹ' };
export class Pronouncer {
  private memory = new Map<string, string>();
  constructor(private words: Words, private accent: Accent) {}
  private get gb() { return this.accent === 'gb'; }
  private raw(w: string): Entry | undefined {
    for (const d of [this.words.g, this.words.s]) for (const k of [w, w[0].toUpperCase() + w.slice(1).toLowerCase(), w.toLowerCase()]) if (Object.hasOwn(d, k)) return d[k]; return undefined;
  }
  private look(w: string, tag: string, end = false): string | null { const e = this.raw(w); if (e === undefined) return null; if (typeof e === 'string') return e; if (end && e.None) return e.None; return e[tag] ?? (tag.startsWith('VB') ? e.VERB : null) ?? e.DEFAULT ?? null; }
  /** Plurals, past tense and -ing, built from the plain word. */
  private ending(w: string, tag: string): string | null {
    const t = this.gb ? 'ɪ' : 'ᵻ', stem = (...tries: [boolean, string][]) => { for (const [ok, s] of tries) if (ok && s.length > 1) { const p = this.look(s, tag); if (p) return p; } return null; }; let p: string | null, e: string;
    if (w.length > 2 && w.endsWith('s') && !w.endsWith('ss') && (p = stem([true, w.slice(0, -1)], [w.endsWith("'s") || (w.length > 4 && w.endsWith('es') && !w.endsWith('ies')), w.slice(0, -2)], [w.length > 4 && w.endsWith('ies'), w.slice(0, -3) + 'y']))) return p + 'szʃʒʧʤ'.includes(e = p.at(-1)!) ? p + ('szʃʒʧʤ'.includes(e) ? t + 'z' : 'ptkfθ'.includes(e) ? 's' : 'z') : null;
    if (w.length > 3 && w.endsWith('d') && (p = stem([!w.endsWith('dd'), w.slice(0, -1)], [w.length > 4 && w.endsWith('ed') && !w.endsWith('eed'), w.slice(0, -2)], [/(.)\1ed$/.test(w), w.slice(0, -3)], [w.endsWith('ied'), w.slice(0, -3) + 'y']))) { e = p.at(-1)!; return 'pkfθʃsʧ'.includes(e) ? p + 't' : e === 'd' ? p + t + 'd' : e !== 't' ? p + 'd' : this.gb ? p + 'ɪd' : TAUS.has(p.at(-2) ?? '') ? p.slice(0, -1) + 'ɾᵻd' : p + 'ᵻd'; }
    const ing = w.replace(/in['’]$/, 'ing'); if (ing !== w && (p = this.look(ing, tag))) return p.replace(/ŋ$/, 'n'); if (ing.length > 4 && ing.endsWith('ing') && (p = stem([ing.length > 5, ing.slice(0, -3)], [true, ing.slice(0, -3) + 'e'], [/([a-z])\1ing$|cking$/.test(ing), ing.slice(0, -4)]))) { const tail = ing === w ? 'ɪŋ' : 'ɪn'; return !this.gb && p.endsWith('t') && TAUS.has(p.at(-2) ?? '') ? p.slice(0, -1) + 'ɾ' + tail : p + tail; }
    return null;
  }
  private letters(w: string) { const p = [...w.toUpperCase()].map(c => this.look(c, 'DEFAULT') ?? '').map(x => x.replaceAll(HIGH, LOW)).join(''), i = p.lastIndexOf(LOW); return i < 0 ? p : p.slice(0, i) + HIGH + p.slice(i + 1); }
  private unknown(w: string): string {
    const had = this.memory.get(w); if (had) return had; const low = w.toLowerCase(), keep = (p: string) => { this.memory.set(w, p); return p; };
    if (w === w.toUpperCase() && w.length > 1 && w.length < 6 && !/[AEIOUY]/.test(w)) return keep(this.letters(w));
    if (/['’]s?$/.test(low)) { const p = this.unknown(w.replace(/['’]s?$/i, '')); return keep(/['’]$/.test(low) ? p : p + ('szʃʒʧʤ'.includes(p.at(-1)!) ? (this.gb ? 'ɪz' : 'ᵻz') : 'ptkfθ'.includes(p.at(-1)!) ? 's' : 'z')); }
    // Two words run together: the more even the halves, the likelier
    let best: [number, string] | null = null; for (let i = 3; i <= low.length - 3; i++) { const a = this.words.g[low.slice(0, i)] && this.look(low.slice(0, i), 'DEFAULT'), b = this.words.g[low.slice(i)] && this.look(low.slice(i), 'DEFAULT'); if (a && b && some(a, VOWELS) && some(b, VOWELS)) { const score = Math.min(i, low.length - i); if (low.length >= 7 && (!best || score > best[0])) best = [score, a + b.replaceAll(HIGH, LOW)]; } }
    return keep(best ? best[1] : soundOut(low.normalize('NFD').replace(/[^a-z]/g, ''), this.accent));
  }
  private word(w: string, prev: string, next: string, vowel: boolean | null): string {
    const l = w.toLowerCase(), plain = w === l || (w.length > 1 && w === w[0].toUpperCase() + l.slice(1));
    if (l === 'a' && (next || w === 'a')) return 'ɐ'; if (l === 'an') return 'ɐn'; if (l === 'the') return vowel ? 'ði' : 'ðə'; if (l === 'to') return vowel === null ? (this.look('to', 'DEFAULT') ?? 'tu') : vowel ? 'tʊ' : 'tə';
    if (w === 'I') return LOW + 'I'; if (SPELLED.has(w)) return this.letters(w); if (Object.hasOwn(OWN, l)) return OWN[l]; if (l === 'in') return (vowel === null ? HIGH : '') + 'ɪn'; if (l === 'used' && next === 'to') return this.look('used', 'VBD')!; if (l === 'vs') return this.look('versus', 'DEFAULT') ?? '';
    const tag = kind(l, prev, next), by = w === l ? null : w === w.toUpperCase() && w.length > 1 ? 2 : .5, q = l.replace(/’/g, "'"), found = this.look(plain || w === w.toUpperCase() ? q : w.replace(/’/g, "'"), tag, vowel === null) ?? (q.endsWith("s'") ? this.look(q.slice(0, -2) + "'s", tag) : null) ?? (/^'|'$/.test(q) ? this.look(q.replace(/^'|'$/g, ''), tag) : null) ?? this.ending(q, tag) ?? (/^'|'$/.test(q) && q.length > 2 ? this.ending(q.replace(/^'|'$/g, ''), tag) : null);
    return stress(found ?? this.unknown(w.replace(/^['’]/, '')), by);
  }
  /** A line of text, as sounds. */
  say(text: string): string {
    const t = sayNumbers(text.normalize('NFKC').replace(/[*_]/g, '').replace(/\b(Mr|Mrs|Ms|Dr|St|Jr|Sr|Prof|Sgt|Lt|Capt|Col|Gen)\.(?=\s|$)/g, (_, a: string) => ({ Mr: 'Mister', Mrs: 'Missus', Ms: 'Miz', Dr: 'Doctor', St: 'Saint', Jr: 'Junior', Sr: 'Senior', Prof: 'Professor', Sgt: 'Sergeant', Lt: 'Lieutenant', Capt: 'Captain', Col: 'Colonel', Gen: 'General' })[a]!))
      .replace(/\b([A-Z])\.(?=[A-Z]\.)|(?<=\.[A-Z])\./g, '$1 ').replace(/--+|–|—/g, ' — ').replace(/\.\.\.+/g, '… ').replace(/&/g, ' and ').replace(/@/g, ' at ').replace(/\+/g, ' plus ').replace(/[“”]/g, '"').replace(/[\/\\]/g, ' ');
    const parts = t.match(/[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*['’]?|['’][\p{L}\p{M}]+|[;:,.!?—…"()]/gu) ?? [], isWord = (p: string | undefined) => !!p && /\p{L}/u.test(p), gaps: string[] = []; let at = 0;
    for (const p of parts) { const i = t.indexOf(p, at); gaps.push(t.slice(at, i)); at = i + p.length; }
    const out: string[] = []; let vowel: boolean | null = null;
    for (let i = parts.length - 1; i >= 0; i--) { // from the end, because “the” depends on what comes after it
      const p = parts[i], near = (d: number) => (isWord(parts[i + d]) ? parts[i + d].toLowerCase().replace(/'/g, '’') : ''); let s = p;
      if (isWord(p)) { s = this.word(p, near(-1), near(1), vowel); const first = [...s].find(c => VOWELS.has(c) || CONSONANTS.has(c)); if (first) vowel = VOWELS.has(first); } else if (!'"()'.includes(p)) vowel = null;
      const glue = gaps[i], space = i > 0 && (/\s/.test(glue) || (p === '—' || parts[i - 1] === '—')); out.unshift((space ? ' ' : '') + s);
    }
    return out.join('').replace(/\s+/g, ' ').trim();
  }
}

// ---------- sounding out ----------
const SOUNDS: [RegExp, string][] = ([['tion$', 'ʃən'], ['sion$', 'ʒən'], ['cious$|tious$', 'ʃəs'], ['ough', 'O'], ['augh', 'ɔ'], ['eigh', 'A'], ['igh', 'I'], ['tch', 'ʧ'], ['sch', 'ʃ'], ['ck', 'k'], ['ch(?=[rl])', 'k'], ['ch', 'ʧ'], ['sh', 'ʃ'], ['th', 'θ'], ['ph', 'f'], ['wh', 'w'], ['^kn', 'n'], ['^wr', 'ɹ'], ['^gn', 'n'], ['^ps', 's'], ['^x', 'z'], ['mb$', 'm'], ['ng(?=[aeiou])', 'ŋɡ'], ['ng', 'ŋ'], ['nk', 'ŋk'], ['qu', 'kw'], ['gh', 'ɡ'],
  ['air|aire$', 'ɛɹ'], ['are$', 'ɛɹ'], ['ear|eer|ier$|ere$', 'ɪɹ'], ['our', 'ɔɹ'], ['oor|ore$|oar', 'ɔɹ'], ['ar', 'ɑɹ'], ['or$', 'əɹ'], ['or', 'ɔɹ'], ['er$|ir$|ur$', 'əɹ'], ['(?:er|ir|ur)(?![aeiouy])', 'ɜɹ'], ['ee|ea|ie(?=.)', 'i'], ['ie$|ey$', 'i'], ['ai|ay|ei|ey', 'A'], ['oa', 'O'], ['oo', 'u'], ['ou|ow(?=[nlds])', 'W'], ['ow$', 'O'], ['ow', 'W'], ['oi|oy', 'Y'], ['au|aw', 'ɔ'], ['ew|eu|ue$', 'u'], ['ui', 'u'],
  ['a(?=[bcdfgklmnpstvz]e(?:s?$))', 'A'], ['e(?=[bcdfgklmnpstvz]e(?:s?$))', 'i'], ['i(?=[bcdfgklmnpstvz]e(?:s?$))', 'I'], ['o(?=[bcdfgklmnpstvz]e(?:s?$))', 'O'], ['u(?=[bcdfgklmnpstvz]e(?:s?$))', 'u'], ['y(?=[bcdfgklmnpstvz]e(?:s?$))', 'I'], ['(?<=[bcdfgklmnprstvzʧʃ])le$', 'ᵊl'],
  ['a$', 'ə'], ['o$|o(?=[bdgklmnptvz][aeiou])', 'O'], ['i$', 'i'], ['u$', 'u'], ['(?<=[a-z])e$', ''], ['e(?=s$)(?<![szxh]e)', ''], ['i(?=a)|i(?=o)|i(?=[lnrtv][aeo])|i(?=[lnrtvsdz]i)', 'i'], ['a(?=[lnrv][aeiou])', 'ɑ'], ['e(?=[lnrv]a)', 'ɛ'], ['u(?=[bdklmnrstv][aeio])', 'u'],
  ['a', 'æ'], ['e', 'ɛ'], ['i', 'ɪ'], ['o', 'ɑ'], ['u', 'ʌ'], ['^y', 'j'], ['y$', 'i'], ['y(?=[aeiou])', 'j'], ['y', 'ɪ'], ['cc(?=[ei])', 'ks'], ['c(?=[eiy])', 's'], ['g(?=[ey])(?!et|ir|iv)', 'ʤ'], ['dge', 'ʤ'], ['j', 'ʤ'], ['x', 'ks'], ['([bcdfgklmnprstvz])(?=\\1)', ''], ['c|q', 'k'], ['g', 'ɡ'], ['r', 'ɹ'], ['s$(?<=[aeiouy][a-z]*[bdglmnrvw]s)', 'z'], ['([bdfhklmnpstvwz])', '$1']] as [string, string][]).map(([r, p]) => [new RegExp(r, 'y'), p]);
/** A guess at a word nobody has written down: what an English reader would try first. */
export function soundOut(w: string, accent: Accent): string {
  let p = '', i = 0; while (i < w.length) { let hit = false; for (const [r, s] of SOUNDS) { r.lastIndex = i; const m = r.exec(w); if (m && (m[0].length || s)) { p += s === '$1' ? m[0] : s; i += Math.max(1, m[0].length); hit = true; break; } } if (!hit) i++; }
  const at = [...p].flatMap((c, n) => (VOWELS.has(c) ? [n] : [])); if (at.length) { const full = at.filter(n => !'əᵻ'.includes([...p][n])), mark = full.length > 2 && /[aio]$/.test(w) ? full.at(-2)! : full[0] ?? at[0]; p = [...p].toSpliced(mark, 0, HIGH).join(''); }
  if (accent === 'gb') p = p.replaceAll('ɑɹ', 'ɑː').replaceAll('ɔɹ', 'ɔː').replaceAll('ɜɹ', 'ɜː').replace(/əɹ$/, 'ə').replaceAll('ɛɹ', 'ɛː').replace(/ɪɹ$/, 'ɪə').replaceAll('O', 'Q').replaceAll('æ', 'a').replace(/ɑ(?!ː)/g, 'ɒ').replace(/i(?=.)/g, 'iː').replace(/ɔ(?!ː)/g, 'ɔː').replace(/u(?!ː)/g, 'uː'); return p;
}
