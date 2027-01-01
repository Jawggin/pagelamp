// The whole script at a glance: how long each scene runs, who is in it, and who goes quiet.
import { type Person, castIn } from './cast';
import { type Line, upper } from './script';
import { sayTime, times } from './time';
export interface MapScene { n: number; line: number; text: string; secs: number; at: number; talk: number; color: string; dark: boolean }
export interface MapPerson { name: string; words: number; share: number; lines: number[]; away?: { from: number; to: number; secs: number } }
export interface StoryMap { secs: number; scenes: MapScene[]; people: MapPerson[]; facts: string[] }
export function storyMap(lines: (Line & { color?: string })[]): StoryMap {
  const scenes: MapScene[] = [], took = times(lines); let at = 0, talk = 0;
  lines.forEach((l, i) => { if (l.el === 'scene') { scenes.push({ n: scenes.length, line: i, text: upper(l.text.trim()) || 'NEW SCENE', secs: 0, at, talk: 0, color: l.color ?? '', dark: /\b(NIGHT|MIDNIGHT|EVENING|DUSK)\b/i.test(l.text) }); talk = 0; } const s = took[i]; at += s; const now = scenes.at(-1); if (now) { now.secs += s; if (l.el === 'dialogue') talk += s; now.talk = talk; } });
  const cast = castIn(lines), all = cast.reduce((n, p) => n + p.words, 0);
  const people = cast.filter(p => p.speeches.length).map((p: Person): MapPerson => {
    const per = scenes.map(() => 0); p.scenes.forEach(s => { if (s.scene >= 0) per[s.scene] = Math.max(.5, s.speeches); }); let away: MapPerson['away'], last = -1; // named without speaking still counts as being there
    per.forEach((v, n) => { if (!v) return; if (last >= 0 && n - last > 1) { const secs = scenes.slice(last + 1, n).reduce((t, s) => t + s.secs, 0); if (!away || secs > away.secs) away = { from: last + 1, to: n - 1, secs }; } last = n; }); return { name: p.name, words: p.words, share: all ? p.words / all : 0, lines: per, ...(away && { away }) };
  });
  const facts: string[] = [], real = scenes.filter(s => s.secs > 1.2), total = at; if (real.length > 2) { const long = [...real].sort((a, b) => b.secs - a.secs)[0], mean = real.reduce((n, s) => n + s.secs, 0) / real.length; facts.push(`The longest scene is ${long.n + 1}, ${long.text}, at ${sayTime(long.secs)}.`); if (long.secs > mean * 3 && long.secs > 120) facts.push('That is more than three times as long as most of your scenes. It might want a break in the middle, or it might be the big one.'); }
  const most = [...people].sort((a, b) => b.words - a.words)[0]; if (people.length > 1) facts.push(`${most.name} talks the most, with ${Math.round(most.share * 100)}% of all the words.`);
  for (const p of [...people].sort((a, b) => b.words - a.words).slice(0, 5)) if (p.away && p.away.secs >= 300 && p.away.secs > total * .2) facts.push(`${p.name} is away for ${sayTime(p.away.secs).replace('about ', '')}, ${p.away.from === p.away.to ? `in scene ${p.away.from + 1}` : `from scene ${p.away.from + 1} to ${p.away.to + 1}`}.`);
  const nights = real.filter(s => s.dark).length; if (real.length > 3) facts.push(nights === real.length ? 'Every scene is at night.' : nights ? `${nights} of ${real.length} scenes are in the evening or at night.` : 'No scenes are at night.'); return { secs: total, scenes, people, facts };
}
