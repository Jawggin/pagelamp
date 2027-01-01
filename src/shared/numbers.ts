// Numbers as people say them.
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' '), TENS = '  twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const ODD: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
export function inWords(n: number): string {
  if (n < 20) return ONES[n]; if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : ''); if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` and ${inWords(n % 100)}` : ''}`;
  for (const [size, name] of [[1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']] as const) if (n >= size) return `${inWords(Math.floor(n / size))} ${name}${n % size ? (n % size < 100 ? ' and ' : ' ') + inWords(n % size) : ''}`; return '';
}
const last = (s: string, f: (w: string) => string) => s.replace(/\S+$/, f);
export const ordinal = (n: number) => last(inWords(n), w => ODD[w] ?? (w.endsWith('y') ? w.slice(0, -1) + 'ieth' : w + 'th'));
export const year = (n: number) => (n < 1100 || n > 2099 || (n >= 2000 && n < 2010) || n % 1000 === 0 ? inWords(n) : `${inWords(Math.floor(n / 100))} ${n % 100 === 0 ? 'hundred' : n % 100 < 10 ? `oh ${ONES[n % 100]}` : inWords(n % 100)}`);
const many = (s: string) => last(s, w => (w.endsWith('y') ? w.slice(0, -1) + 'ies' : w.endsWith('x') ? w + 'es' : w + 's')), digits = (s: string) => [...s].map(c => ONES[+c]).join(' ');
const MONEY: Record<string, [string, string]> = { $: ['dollar', 'cent'], '£': ['pound', 'penny'], '€': ['euro', 'cent'] };
const num = (s: string) => Number(s.replace(/,/g, '')), whole = (s: string) => (num(s) < 1e12 ? inWords(num(s)) : digits(s.replace(/,/g, '')));
/** Every number in a line, written out. */
export function sayNumbers(t: string): string {
  return t
    .replace(/([$£€])(\d[\d,]*)(?:\.(\d\d))?(?:\s*(thousand|million|billion|k|m)\b)?/gi, (_, c: string, a: string, b: string | undefined, big: string | undefined) => { const [one, small] = MONEY[c], size = big && ({ k: 'thousand', m: 'million' }[big.toLowerCase()] ?? big.toLowerCase()), n = num(a); if (size) return `${whole(a)} ${size} ${one}s`; const coins = b && +b ? `${inWords(+b)} ${+b === 1 ? small : small === 'penny' ? 'pence' : small + 's'}` : ''; return n || !coins ? `${whole(a)} ${one}${n === 1 ? '' : 's'}${coins ? ` and ${coins}` : ''}` : coins; })
    .replace(/\b(\d{1,2}):(\d\d)\b/g, (m, h: string, x: string) => (+h < 24 && +x < 60 ? `${inWords(+h)} ${+x === 0 ? (+h > 12 || +h === 0 ? 'hundred' : 'o’clock') : +x < 10 ? `oh ${inWords(+x)}` : inWords(+x)}` : m))
    .replace(/\b(\d{4})s\b/g, (_, y: string) => many(year(+y))).replace(/(?:^|(?<=[\s('‘’]))['‘’]?(\d0)['’]?s\b/g, (_, d: string) => many(inWords(+d)))
    .replace(/\b(\d+)(st|nd|rd|th)\b/gi, (_, n: string) => (n.length < 10 ? ordinal(+n) : digits(n)))
    .replace(/\b(\d[\d,]*)\.(\d+)/g, (_, a: string, b: string) => `${whole(a)} point ${digits(b)}`).replace(/\b0\d+\b/g, digits).replace(/\b(1[1-9]|20)\d\d\b(?!,\d)/g, y => year(+y)).replace(/\d[\d,]*\d|\d/g, whole).replace(/(\w)\s*%/g, '$1 percent');
}
