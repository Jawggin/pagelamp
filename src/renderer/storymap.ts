// Draws the story map: scenes as blocks along a line, as wide as they are long, with a row for each person underneath.
import { type StoryMap, storyMap } from '../shared/storymap';
import { sayTime } from '../shared/time';
import { h, plural } from './ui';
const ROWS = 10;
export function drawMap(lines: Parameters<typeof storyMap>[0], go: (line: number) => void): HTMLElement {
  const m: StoryMap = storyMap(lines), scenes = m.scenes.filter(s => s.secs > 0); if (scenes.length < 2) return h('div', { class: 'map' }, h('p', { class: 'soft' }, 'The map fills in once there are a couple of scenes.'));
  const grow = (s: { secs: number }) => `flex:${Math.max(1, s.secs).toFixed(1)} 1 0`, top = [...m.people].sort((a, b) => b.words - a.words), shown = top.slice(0, ROWS), most = Math.max(...top.flatMap(p => p.lines));
  const row = (name: string, cells: Node[], cls: string, extra = '') => h('div', { class: 'map-row ' + cls }, h('div', { class: 'map-name' }, h('span', {}, name), extra && h('span', { class: 'soft' }, extra)), h('div', { class: 'map-cells' }, cells));
  const el = h('div', { class: 'map' }, h('p', { class: 'map-sum' }, `${plural(scenes.length, 'scene')}, ${sayTime(m.secs)} on screen`), h('ul', { class: 'map-facts' }, m.facts.map(f => h('li', {}, f))),
    h('div', { class: 'map-scroll' }, h('div', { class: 'map-rows', style: `min-width:${Math.max(560, scenes.length * 15)}px` },
      row('Scenes', scenes.map(s => h('button', { type: 'button', class: 'map-scene' + (s.dark ? ' dark' : ''), style: grow(s), 'data-color': s.color || undefined, title: `${s.n + 1}  ${s.text}\n${sayTime(s.secs)}`, 'aria-label': `Scene ${s.n + 1}, ${s.text}, ${sayTime(s.secs)}`, onclick: () => go(s.line) }, h('span', {}, String(s.n + 1)))), 'map-scenes'),
      shown.map(p => row(p.name, scenes.map(s => { const v = p.lines[s.n], far = p.away && p.away.secs >= 300 && p.away.secs > m.secs * .2 && s.n >= p.away.from && s.n <= p.away.to; return h('span', { class: 'map-cell' + (v ? ' in' : far ? ' away' : ''), style: `${grow(s)};--much:${(v ? .35 + .65 * Math.sqrt(v / most) : 0).toFixed(2)}`, title: v ? `${p.name}, scene ${s.n + 1}: ${v < 1 ? 'there, no lines' : plural(v, 'line')}` : undefined }); }), 'map-person', `${Math.round(p.share * 100)}%`)))),
    top.length > ROWS && h('p', { class: 'soft' }, `And ${plural(top.length - ROWS, 'more character')} with smaller parts.`),
    h('p', { class: 'soft map-key' }, 'Wider means longer. A moon marks the evening and the night. Brighter means more lines. Stripes mark someone who is away for a long time. Click a scene to open it.'));
  return el;
}
