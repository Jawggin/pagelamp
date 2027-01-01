// Scripts that can be read inside the app, because their writers allow it or because they belong to everyone.
// Each license was read at its source on 31 December 2026: on the page where the script is offered, and in the file itself when it says so there.
// Before adding one, do the same. “Free to download” is not a license.
import type { Script } from './script';
export interface Shelved { id: string; title: string; by: string; year: number; kind: string; pages: number; about: string; warn?: string; license: 'by-us' | 'by' | 'by-sa-us' | 'free'; source: string; credit: string }
export const LICENSES = {
  'by-us': { name: 'CC BY 3.0 US', url: 'https://creativecommons.org/licenses/by/3.0/us/', means: 'You may share it and change it, even to make a film, as long as you credit the writer.' },
  by: { name: 'CC BY 3.0', url: 'https://creativecommons.org/licenses/by/3.0/', means: 'You may share it and change it, as long as you credit the people who made it.' },
  'by-sa-us': { name: 'CC BY-SA 3.0 US', url: 'https://creativecommons.org/licenses/by-sa/3.0/us/', means: 'You may share it and change it, as long as you credit the writer and share what you make under the same license.' },
  free: { name: 'Public domain', url: '', means: 'Its copyright has ended. It belongs to everyone.' },
} as const;
export const SHELF: Shelved[] = [
  { id: 'sintel', title: 'Sintel: the opening', by: 'Esther Wouda', year: 2009, kind: 'Animation', pages: 1, about: 'A girl fights off five men in the snow, and is asked what brought her there. Watch the finished film online, free, and compare.', license: 'by', source: 'https://durian.blender.org/first-minute/1st-minute-script-breakdown/', credit: 'With revisions by Colin Levy. © copyright Blender Foundation | durian.blender.org' },
  { id: 'makers', title: 'Makers', by: 'Ryan Somma', year: 2016, kind: 'Sitcom pilot', pages: 27, about: 'A family of inventors runs a workshop that loses money every month.', license: 'by-sa-us', source: 'https://ideonexus.com/2018/04/23/makers-a-creative-commons-licensed-sitcom-about-a-nerdy-family/', credit: '“Makers” by Ryan Somma' },
  { id: 'schroedingerscat', title: 'Schroedinger’s Cat', by: 'Ryan Somma', year: 2004, kind: 'Science fiction', pages: 95, about: 'A man wakes in a room with no way out and no idea who he is. Only a computer talks to him.', warn: 'A little strong language', license: 'by-us', source: 'https://ideonexus.com/2004/09/06/creative-commons-screenplay-schroedinger%e2%80%99s-cat/', credit: '“Schroedinger’s Cat” by Ryan Somma' },
  { id: 'trifles', title: 'Trifles', by: 'Susan Glaspell', year: 1916, kind: 'Mystery play', pages: 24, about: 'Two women wait in a kitchen while the men look for clues everywhere else.', license: 'free', source: 'https://www.gutenberg.org/ebooks/10623', credit: '“Trifles” by Susan Glaspell, 1916' },
  { id: 'riders', title: 'Riders to the Sea', by: 'J. M. Synge', year: 1904, kind: 'Tragedy play', pages: 18, about: 'A mother on a small island has one son left, and he is leaving by sea.', license: 'free', source: 'https://www.gutenberg.org/ebooks/994', credit: '“Riders to the Sea” by J. M. Synge, 1904' },
  { id: 'earnest', title: 'The Importance of Being Earnest', by: 'Oscar Wilde', year: 1895, kind: 'Comedy play', pages: 108, about: 'Two men pretend to be called Ernest. Every line of dialogue is a small joke with a purpose.', license: 'free', source: 'https://www.gutenberg.org/ebooks/844', credit: '“The Importance of Being Earnest” by Oscar Wilde, 1895' },
  { id: 'dollshouse', title: 'A Doll’s House', by: 'Henrik Ibsen', year: 1879, kind: 'Drama play', pages: 139, about: 'A wife hides one secret from her husband, and it slowly comes for her.', license: 'free', source: 'https://www.gutenberg.org/ebooks/2542', credit: '“A Doll’s House” by Henrik Ibsen, 1879, translated by R. Farquharson Sharp' },
];
export const shelved = (id: unknown) => SHELF.find(s => s.id === id);
export const shelfPages = SHELF.flatMap(s => [s.source, LICENSES[s.license].url]).filter(Boolean);
/** A copy to change. It carries the credit the license asks for on its title page. */
export const shelfCopy = (s: Shelved, blocks: Script['blocks']): Script => ({ blocks, titlePage: { title: `${s.title} (my copy)`, author: s.by, basedOn: `From ${s.credit.replace(/^With/, `“${s.title}” by ${s.by}. With`)}\n${LICENSES[s.license].name}${LICENSES[s.license].url ? `, ${LICENSES[s.license].url}` : ''}\nChanged from the original`, include: true } });
