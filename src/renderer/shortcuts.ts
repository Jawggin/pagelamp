// Every shortcut in one place.
import { h, key, mac } from './ui';
const alt = mac ? '⌥' : 'Alt+';
const ALL: [string, [string, string][]][] = [
  ['Writing', [['Next kind of line', 'Tab'], ['New line', 'Enter'], ['New line in the same speech', mac ? '⇧Enter' : 'Shift+Enter'], ['Scene, Action, Character, Dialogue, Parenthetical, Transition', key('Mod+1') + ' to ' + key('Mod+6')], ['Bold, italic, underline', `${key('Mod+B')}  ${key('Mod+I')}  ${key('Mod+U')}`], ['Undo', key('Mod+Z')], ['Redo', mac ? '⇧⌘Z' : 'Ctrl+Y']]],
  ['Finding your way', [['Find', key('Mod+F')], ['Find and replace', mac ? '⌥⌘F' : 'Ctrl+Alt+F'], ['Move a scene, in the scene list', `${alt}↑  ${alt}↓`], ['Scene cards', key('Mod+Shift+K')], ['Suggest a change', key('Mod+Shift+E')], ['Table read', key('Mod+Shift+T')], ['Two people at once', key('Mod+Shift+U')], ['Story map', key('Mod+Shift+M')], ['Characters', key('Mod+Shift+P')], ['Ideas and cuts', key('Mod+Shift+J')], ['Review', key('Mod+Shift+G')], ['Print', key('Mod+P')], ['Focus mode', key('Mod+Shift+D')], ['Read aloud', key('Mod+Shift+R')]]],
  ['Page size', [['Bigger, smaller', `${key('Mod++')}  ${key('Mod+−')}`], ['100%', key('Mod+0')], ['Fit the window', key('Mod+9')]]],
  ['Around the app', [['New script', key('Mod+N')], ['Save an idea', key('Mod+Shift+I')], ['My scripts', key('Mod+Shift+H')], ['Import', key('Mod+O')], ['Save a version', key('Mod+Shift+S')], ['Export a PDF', key('Mod+E')], ['Learn', key('Mod+L')], ['Board', key('Mod+Shift+B')], ['Friends', key('Mod+Shift+F')], ['This list', key('Mod+/')]]],
];
export function shortcutsDialog(): Promise<void> {
  return new Promise(done => {
    const d = h('dialog', { class: 'shortcuts', 'aria-label': 'Keyboard shortcuts', onclose: () => { d.remove(); done(); } }, h('h2', {}, 'Keyboard shortcuts'),
      h('div', { class: 'shortcut-groups' }, ALL.map(([name, rows]) => h('section', {}, h('h3', {}, name), h('dl', {}, rows.map(([what, k]) => h('div', {}, h('dt', {}, what), h('dd', {}, k))))))),
      h('div', { class: 'dialog-buttons' }, h('button', { type: 'button', class: 'primary', autofocus: true, onclick: () => d.close() }, 'Done')));
    document.body.append(d); d.showModal();
  });
}
