// Words: small slips our own rules look for, and sorting through what the grammar checker says.
import type { Finding, Fix } from './review';
import { type Block, charactersIn, parseHeading, textOf } from './script';

/** One thing the checker, or a rule here, noticed in one line of text. */
export interface Hit { rule: string; from: number; to: number; fixes: string[]; say?: string }
// Plain verbs an action line is full of, with how they look after he, she, it or a name, and in the past
const VERBS: [string, string, string][] = ([['sit', 'sits', 'sat'], ['stand', 'stands', 'stood'], ['run', 'runs', 'ran'], ['go', 'goes', 'went'], ['come', 'comes', 'came'], ['take', 'takes', 'took'], ['give', 'gives', 'gave'], ['see', 'sees', 'saw'], ['hear', 'hears', 'heard'], ['hold', 'holds', 'held'], ['put', 'puts', ''], ['get', 'gets', 'got'], ['say', 'says', 'said'], ['leave', 'leaves', 'left'], ['find', 'finds', 'found'], ['fall', 'falls', 'fell'], ['throw', 'throws', 'threw'], ['catch', 'catches', 'caught'], ['shake', 'shakes', 'shook'], ['speak', 'speaks', 'spoke'], ['write', 'writes', 'wrote'], ['drive', 'drives', 'drove'], ['rise', 'rises', 'rose'], ['freeze', 'freezes', 'froze'], ['begin', 'begins', 'began'], ['bring', 'brings', 'brought'], ['think', 'thinks', 'thought'], ['lead', 'leads', 'led'], ['hide', 'hides', 'hid'], ['slide', 'slides', 'slid']] as [string, string, string][]).concat(
  'walk carry look open close turn pull push grab stare wait enter drop pick smile nod start stop move reach step lean cross kneel laugh whisper shout point climb knock glance watch follow answer pause kiss wipe shrug sigh rush crawl jump kick pour wake listen hurry creep'.split(' ').map(v => { const e = /(?:s|sh|ch|x|z)$/.test(v) ? 'es' : /[^aeiou]y$/.test(v) ? '' : 's'; return [v, e ? v + e : v.slice(0, -1) + 'ies', v === 'kneel' ? 'knelt' : v === 'wake' ? 'woke' : v === 'creep' ? 'crept' : /[^aeiou]y$/.test(v) ? v.slice(0, -1) + 'ied' : v === 'stop' || v === 'drop' || v === 'step' || v === 'nod' || v === 'grab' || v === 'shrug' ? v + v.at(-1) + 'ed' : v.endsWith('e') ? v + 'd' : v + 'ed'] as [string, string, string]; }));
const PLAIN = new Map(VERBS.map(v => [v[0], v[1]])), PAST = new Map(VERBS.filter(v => v[2]).map(v => [v[2], v]));
const RULES: [string, RegExp, (m: RegExpExecArray) => string, string][] = [
  ['its', /\b(I|i)ts (?=(?:a|an|the|not|just|going|time|so|too|all|been|only|okay|ok|fine|over|raining|snowing|getting|you|me|him|her|them|us|like)\b)/g, m => `${m[1]}t’s `, '“It’s” is short for “it is”. Without the apostrophe it means “belonging to it”.'],
  ['their', /\b(T|t)heir (?=(?:going|coming|doing|getting|leaving|waiting|looking for|trying|making|taking|running|not|here|all)\b)/g, m => `${m[1]}hey’re `, 'This might be “they’re”, short for “they are”.'],
  ['your', /\b(Y|y)our (?=(?:late|early|welcome|fired|not|going|joking|kidding|lying|coming|doing|getting|so|too|here|being)\b)/g, m => `${m[1]}ou’re `, 'This might be “you’re”, short for “you are”.'],
  ['your', /\b(Y|y)our (?=(?:right|wrong|safe|dead|alive|drunk|crazy|beautiful)[.!?,])/g, m => `${m[1]}ou’re `, 'This might be “you’re”, short for “you are”.'],
  ['whose', /\b(W|w)ho['’]s (?=(?:coat|car|house|phone|bag|book|turn|idea|fault|blood|voice|name|keys?|shoes?|side)\b)/g, m => `${m[1]}hose `, '“Who’s” is short for “who is”. For belonging, it is “whose”.'],
  ['than', /\b(better|worse|more|less|bigger|smaller|older|younger|faster|rather|other) then\b/gi, m => `${m[1]} than`, 'For comparing, it is “than”.'],
  ['loose', /\b(She|He|They|We|I|You|she|he|they|we|you|to|don['’]t|can['’]t|will|might) loose\b(?! (?:the|his|her|their) (?:grip|hold|dog))/g, m => `${m[1]} lose`, '“Lose” is what happens to your keys. “Loose” means not tight.'],
];
/** Slips in one line. `names` are the people in the script, as Ana or ANA. */
export function slips(el: Block['el'], text: string, names: Set<string>): Hit[] {
  const out: Hit[] = []; for (const [rule, re, fix, say] of RULES) { re.lastIndex = 0; for (let m; (m = re.exec(text)); ) { const t = fix(m), was = m[0]; out.push({ rule, from: m.index, to: m.index + was.trimEnd().length, fixes: [t.trimEnd()], say }); } }
  if (el !== 'action') return out;
  // At the start of a sentence: a person, then what they do
  for (const m of text.matchAll(/(^|[.!?]["”’)]*\s+)((?:The |A )?[\p{L}][\p{L}'’-]*)( (?:\([^)]{1,40}\)|[A-Z][\p{L}'’-]*))?,? (?:(?:slowly|quickly|then|just|suddenly|quietly|finally|carefully) )?([a-z]+)\b(?![-'’])/gu)) {
    const who = m[2], verb = m[4], one = /^(She|He|It)$/.test(who) || names.has(who) || (!!m[3] && names.has(who + m[3])), many = who === 'They' || who === 'We'; if (!one && !many) continue; const to = m.index! + m[0].length, from = to - verb.length;
    if (one && PLAIN.has(verb)) out.push({ rule: 'agree', from, to, fixes: [PLAIN.get(verb)!], say: `After one person, it is usually “${PLAIN.get(verb)}”.` });
    else if (PAST.has(verb)) { const v = PAST.get(verb)!; out.push({ rule: 'past', from, to, fixes: [many ? v[0] : v[1]], say: 'Action is usually written in the present, as if it is happening right now.' }); }
  }
  return out;
}

const OFF = new Set(['Dashes', 'UseEllipsisCharacter', 'CompoundNouns', 'Gonna', 'Wanna', 'Gotta', 'FillerWords', 'SplitWords', 'Regionalisms', 'ThereIsAgreement', 'LongSentences', 'SentenceCapitalization', 'Spaces', 'NoFrenchSpaces', 'QuoteSpacing', 'SpelledNumbers', 'NumberSuffixCapitalization', 'AvoidCurses', 'BoringWords', 'WordPressDotcom', 'OxfordComma', 'NoOxfordComma', 'UnclosedQuotes', 'Hedging', 'RedundantAdditiveAdverbs']);
const PLAINLY: Record<string, string> = { RepeatedWords: 'The same word is here twice.', AnA: 'It is “an” before a vowel sound, and “a” before the rest.', ModalOf: 'It sounds like “of”, but it is usually “have”.', CapitalizePersonalPronouns: '“I” is a capital when it means you.', CommaFixes: 'The space goes after the comma, not before it.', PronounInflectionBe: 'These two do not quite match.', PronounVerbAgreement: 'These two do not quite match.' };
/** Rules to switch off when asking the checker. */
export const offRules = [...OFF];
// In dialogue people talk how they talk. Only plain typing slips are worth mentioning.
const IN_SPEECH = new Set(['SpellCheck', 'AnA', 'The', 'RepeatedWords', 'ModalOf', 'CapitalizePersonalPronouns']), LITTLE = /^(the|a|an|of|to|in|is|and|it|with|for|on|at) \1$/i;
const KNOWN = new Set('grandad grandma nan nana tabard intercut montage flashback superimpose voiceover offscreen beat cont mic okay ok yeah nah nope yep uh um hmm mm mhm huh ugh ah oh ooh aw eh psst shh shhh ha haha hey hiya dunno lemme gimme kinda sorta outta cuz cos innit blokes telly mum mummy daddy tshirt selfie wifi emoji'.split(' '));
export function wordFindings(blocks: Block[], hits: Map<string, Hit[]>, extra: string[] = []): Finding[] {
  const lines = blocks.map(b => ({ el: b.el, text: textOf(b) })), people = charactersIn(lines), title = (s: string) => s.toLowerCase().replace(/(^|[\s'’-])\p{L}/gu, c => c.toUpperCase()), names = new Set([...people, ...extra].flatMap(n => [n, title(n)]));
  const skip = new Set([...people, ...extra, ...lines.filter(l => l.el === 'scene').map(l => parseHeading(l.text).location)].flatMap(s => s.toLowerCase().split(/[^\p{L}\p{N}]+/u)).filter(Boolean)), seen = new Map<string, number>(); for (const l of lines) for (const w of new Set(l.text.match(/\p{Lu}[\p{L}'’-]+/gu) ?? [])) seen.set(w.toLowerCase(), (seen.get(w.toLowerCase()) ?? 0) + 1);
  const out: Finding[] = []; lines.forEach((l, line) => {
    if (l.el !== 'action' && l.el !== 'dialogue') return; const taken: [number, number][] = [];
    for (const h of [...slips(l.el, l.text, names), ...(hits.get(l.text) ?? [])]) {
      const bad = l.text.slice(h.from, h.to), low = bad.toLowerCase(); if (!bad.trim() || OFF.has(h.rule) || taken.some(([a, b]) => h.from < b && h.to > a)) continue;
      if (l.el === 'dialogue' && /^[A-Z]/.test(h.rule) && !IN_SPEECH.has(h.rule)) continue; if (h.rule === 'RepeatedWords' && !LITTLE.test(bad)) continue;
      if (h.rule === 'SpellCheck') { if (bad.length < 3 || KNOWN.has(low) || skip.has(low) || skip.has(low.replace(/['’]s$/, '')) || bad === bad.toUpperCase() || /\d/.test(l.text[h.from - 1] ?? '') || /['’]/.test(l.text[h.to] ?? '') || /['’]$|^['’]|(.)\1\1/.test(bad)) continue; if (/^\p{Lu}/u.test(bad) && ((seen.get(low) ?? 0) > 1 || (h.from > 0 && !/[.!?]["”’)]*\s+$/.test(l.text.slice(0, h.from))))) continue; /* a name the script uses */ }
      taken.push([h.from, h.to]); const fixes = h.fixes.filter(f => f !== bad).slice(0, 3).map((f): Fix => ({ kind: 'text', from: h.from, to: h.to, text: f, label: f.trim() ? `“${f.trim()}”` : 'Remove it' }));
      out.push({ key: `${h.rule}:${low}:${l.text.slice(0, 80)}`, like: h.rule === 'SpellCheck' ? `SpellCheck:${low}` : h.rule, group: 'words', line, from: h.from, to: h.to, text: h.rule === 'SpellCheck' || h.rule === 'The' ? `“${bad}” might be a typo.` : PLAINLY[h.rule] ?? h.say ?? 'This might read better another way.', fixes });
    }
  }); return out.sort((a, b) => a.line - b.line || a.from! - b.from!);
}
/** The lines worth sending to the checker. */
export const toCheck = (blocks: Block[]) => [...new Set(blocks.filter(b => b.el === 'action' || b.el === 'dialogue').map(textOf).filter(t => /\p{L}{2}/u.test(t)))];
