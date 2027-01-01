// One color of your own. Whatever is picked, its shade is nudged until words in it, and on it, can be read in light and in dark.
type RGB = [number, number, number];
export const ORIGINAL = '#d2e26b';
export const PRESETS = [['Original', ''], ['Lamp yellow', '#f2c94c'], ['Coral', '#f08a6c'], ['Rose', '#ee86ad'], ['Violet', '#b39af0'], ['Blue', '#8db4ee'], ['Teal', '#63cdbb'], ['Gray', '#b5b5b5']] as const;
/** #abc, abc, #aabbcc or aabbcc, as #aabbcc. Anything else is null. */
export function readHex(s: unknown): string | null {
  const m = typeof s === 'string' ? /^\s*#?([0-9a-f]{3}|[0-9a-f]{6})\s*$/i.exec(s) : null; if (!m) return null;
  return '#' + (m[1].length === 3 ? [...m[1]].map(c => c + c).join('') : m[1]).toLowerCase();
}
const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const hex = (c: RGB) => '#' + c.map(x => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, '0')).join('');
export function fromHsl(h: number, s: number, l: number): string {
  const a = s / 100 * Math.min(l / 100, 1 - l / 100), f = (n: number) => { const k = (n + h / 30) % 12; return 255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return hex([f(0), f(8), f(4)]);
}
export function toHsl(color: string): { h: number; s: number; l: number } {
  const [r, g, b] = rgb(color).map(x => x / 255), hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, l = (hi + lo) / 2;
  const h = !d ? 0 : hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: d ? d / (1 - Math.abs(2 * l - 1)) * 100 : 0, l: l * 100 };
}
const light = (c: string) => rgb(c).reduce((n, x, i) => { const v = x / 255; return n + [.2126, .7152, .0722][i] * (v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); }, 0);
export const contrast = (a: string, b: string) => { const x = light(a), y = light(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const mix = (a: string, b: string, part: number) => { const x = rgb(a), y = rgb(b); return hex([0, 1, 2].map(i => x[i] * part + y[i] * (1 - part)) as RGB); };

export interface Shades { accent: string; tint: string; ink: string }
export function shades(color: string, dark: boolean): Shades {
  const ground = dark ? '#1c1c1e' : '#fbfbf9', { h, s, l } = toHsl(color), tintOf = (c: string) => mix(c, ground, dark ? .2 : .18); let accent = color;
  for (let at = l; contrast(accent, tintOf(accent)) < 4.5 && at >= 0 && at <= 100; at += dark ? 1 : -1) accent = fromHsl(h, s, at);
  return { accent, tint: tintOf(accent), ink: contrast('#ffffff', accent) >= contrast('#141414', accent) ? '#ffffff' : '#141414' };
}
