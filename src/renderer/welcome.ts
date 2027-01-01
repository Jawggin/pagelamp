// The first thing a new person sees, and a page that says what is where. Neither gets in the way of writing.
import { api, h, icon, key } from './ui';
export interface Ways { create: () => void; start: () => void; receive: () => void; join: () => void; example: () => void }
export const welcome = (w: Ways) => h('div', { class: 'welcome' }, h('h1', {}, `Welcome to ${api.app.name}`), h('p', { class: 'soft' }, 'Just type. It takes care of how a script should look.'),
  h('button', { type: 'button', class: 'primary big', autofocus: true, onclick: w.create }, 'Write your first script'),
  h('ul', { class: 'welcome-ways', 'aria-label': 'Other ways to begin' }, ([['See a finished scene', 'With notes on why it works', w.example], ['Start from a story shape', 'A few cards, each with a question', w.start], ['Import a script', 'Final Draft, Fountain or a co-writer’s file', w.receive], ['Join a script', 'With the code they sent you', w.join]] as const).map(([t, about, go]) => h('li', {}, h('button', { type: 'button', class: 'film', onclick: go }, h('span', { class: 'film-title' }, t), h('span', { class: 'soft' }, about))))));
const WHERE: [string | null, string, string, string?][] = [
  ['cards', 'Cards and story map', 'Your scenes at a glance. Drag them around, or see how long each one runs.', 'Mod+Shift+K'], ['people', 'Characters', 'Who they are, what they want, and everything they say.', 'Mod+Shift+P'], ['check', 'Review', 'Typos, names spelled two ways, and loose ends.', 'Mod+Shift+G'], ['drawer', 'Ideas and cuts', 'Lines to keep for later, and anything big you cut.', 'Mod+Shift+J'],
  [null, 'Notes', 'Pin a note to a line, or suggest a change for your co-writer.'], [null, 'Share', 'Write together, live, with a code. Nothing is stored online.'], [null, 'Export', 'PDF, Final Draft, Fountain, printing, and audio.', 'Mod+E'], ['more', 'More', 'Versions, title page, find and replace, colors, a daily goal.'], ['sound', 'Read aloud', 'Hear it, or do a table read with a friend.', 'Mod+Shift+R'],
  [null, 'Board', 'Pictures and notes for the look of it.', 'Mod+Shift+B'], [null, 'Read', 'Scripts to learn from.'], [null, 'Learn', 'Short lessons, with a page to practice on.', 'Mod+L']];
export function whereDialog(): Promise<void> {
  return new Promise(done => {
    const d = h('dialog', { class: 'where', 'aria-labelledby': 'where-title', onclose: () => { d.remove(); done(); } }, h('h2', { id: 'where-title' }, 'What’s where'), h('p', {}, 'You only need the page to write. The rest is here when you want it.'),
      h('ul', {}, WHERE.map(([i, name, about, k]) => h('li', {}, h('span', { class: 'where-icon', 'aria-hidden': 'true' }, i ? icon(i) : name[0]), h('div', {}, h('strong', {}, name), h('p', { class: 'soft' }, about)), k && h('kbd', {}, key(k))))),
      h('div', { class: 'dialog-buttons' }, h('button', { type: 'button', class: 'primary', autofocus: true, onclick: () => d.close() }, 'Done'))); document.body.append(d); d.showModal();
  });
}
