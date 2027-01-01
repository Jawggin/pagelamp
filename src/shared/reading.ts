// Film scripts worth reading. Nothing is copied here: these are links to pages where a script was published for people to read,
// and they open in the reader's own browser.
import { shelfPages } from './shelf';
export interface Film { title: string; year: number; kind: string; path: string }
const D = 'https://deadline.com/';
/** The way a library would: The Odyssey is under O. */
const shelved = (t: string) => t.replace(/^(the|an?) /i, '');
export const FILMS: Film[] = ([
  ['Anora', 2024, 'Comedy drama', '2024/12/anora-script-read-the-screenplay-sean-baker-1236241068/'], ['A Complete Unknown', 2024, 'True story', '2025/01/a-complete-unknown-script-read-the-screenplay-bob-dylan-movie-1236245828/'],
  ['A Different Man', 2024, 'Dark comedy', '2024/12/a-different-man-script-read-the-screenplay-aaron-schimberg-1236207944/'], ['After the Hunt', 2025, 'Thriller', '2025/12/after-the-hunt-script-nora-garrett-debut-1236653633/'],
  ['Babygirl', 2024, 'Thriller', '2025/01/babygirl-script-read-the-screenplay-halina-reijn-1236249438/'], ['Black Bag', 2025, 'Thriller', '2025/12/black-bag-script-david-koepp-screenplay-1236654571/'],
  ['Blue Moon', 2025, 'True story', '2025/12/blue-moon-script-robert-kaplow-lorenz-hart-movie-1236658015/'], ['Bugonia', 2025, 'Dark comedy', '2025/12/bugonia-script-read-screenplay-yorgos-lanthimos-will-tracy-1236648763/'],
  ['Challengers', 2024, 'Romance', '2024/12/challengers-script-read-the-screenplay-zendaya-tennis-movie-1236209228/'], ['Eddington', 2025, 'Dark comedy', '2025/12/eddington-script-read-the-screenplay-ari-aster-1236644775/'],
  ['F1', 2025, 'Action', '2025/12/f1-script-read-the-screenplay-brad-pitt-movie-1236649442/'], ['Flow', 2024, 'Animation', '2024/12/flow-script-read-the-screenplay-animated-oscar-contender-1236243271/'],
  ['Frankenstein', 2025, 'Horror', '2026/01/frankenstein-script-guillermo-del-toro-movie-1236676634/'], ['Hamnet', 2025, 'Drama', '2025/12/hamnet-script-read-chloe-zhao-maggie-ofarrell-screenplay-1236653643/'],
  ['Hard Truths', 2024, 'Drama', '2025/01/hard-truths-script-read-the-screenplay-mike-leigh-1236248925/'], ['Heretic', 2024, 'Horror', '2024/12/heretic-script-read-the-screenplay-bryan-woods-scott-beck-1236202958/'],
  ['I Saw the TV Glow', 2024, 'Horror', '2024/12/i-saw-the-tv-glow-script-read-the-screenplay-jane-schoenbrun-1236228758/'], ['I’m Still Here', 2024, 'True story', '2024/12/im-still-here-script-read-the-screenplay-walter-salles-movie-1236240883/'],
  ['It Was Just an Accident', 2025, 'Thriller', '2025/12/it-was-just-an-accident-script-jafar-panahi-screenplay-1236649919/'], ['Juror #2', 2024, 'Thriller', '2024/12/juror-2-script-read-the-screenplay-clint-eastwood-jonathan-abrams-1236239979/'],
  ['KPop Demon Hunters', 2025, 'Animation', '2025/12/kpop-demon-hunters-script-read-screenplay-netflix-1236655469/'], ['Memoir of a Snail', 2024, 'Animation', '2024/12/memoir-of-a-snail-script-read-the-screenplay-adam-elliot-1236202920/'],
  ['Moana 2', 2024, 'Animation', '2024/12/moana-2-script-read-the-screenplay-disney-sequel-1236208641/'], ['Nickel Boys', 2024, 'Drama', '2025/01/nickel-boys-script-read-the-screenplay-ramell-ross-joslyn-barnes-1236244314/'],
  ['No Other Choice', 2025, 'Dark comedy', '2026/01/no-other-choice-script-park-chan-wook-screenplay-1236664932/'], ['Nosferatu', 2024, 'Horror', '2025/01/nosferatu-script-read-the-screenplay-robert-eggers-1236245724/'],
  ['Project Hail Mary', 2026, 'Science fiction', '2026/12/project-hail-mary-script-read-the-screenplay-1237255646/'], ['Roofman', 2025, 'True story', '2025/12/roofman-script-read-screenplay-derek-cianfrance-kirt-gunn-1236648694/'],
  ['Sentimental Value', 2025, 'Drama', '2026/01/sentimental-value-script-joachim-trier-eskil-vogt-1236676187/'], ['Sinners', 2025, 'Horror', '2025/12/sinners-script-read-ryan-coogler-screenplay-1236652467/'],
  ['Sorry, Baby', 2025, 'Comedy drama', '2025/12/sorry-baby-script-read-eva-victor-screenplay-1236655487/'], ['Spider-Man: Brand New Day', 2026, 'Action', '2026/12/spider-man-brand-new-day-script-read-the-screenplay-1237259590/'],
  ['The Brutalist', 2024, 'Drama', '2025/01/the-brutalist-script-read-the-screenplay-brady-corbet-mona-fastvold-1236248854/'], ['The Long Walk', 2025, 'Horror', '2025/12/the-long-walk-script-stephen-king-adaptation-1236658171/'],
  ['The Odyssey', 2026, 'Action', '2026/12/the-odyssey-read-christopher-nolan-screenplay-1237249507/'], ['Thelma', 2024, 'Comedy drama', '2024/12/thelma-script-read-the-screenplay-june-squibb-movie-1236242585/'],
  ['Toy Story 5', 2026, 'Animation', '2026/12/toy-story-5-script-read-the-screenplay-1237239559/'], ['Train Dreams', 2025, 'Drama', '2026/01/train-dreams-script-clint-bentley-greg-kwedar-1236678253/'],
  ['Wake Up Dead Man', 2025, 'Mystery', '2026/01/wake-up-dead-man-script-rian-johnson-1236659724/'], ['Wallace & Gromit: Vengeance Most Fowl', 2024, 'Animation', '2025/01/wallace-and-gromit-vengeance-most-fowl-script-read-the-screenplay-1236249511/'],
  ['Weapons', 2025, 'Horror', '2026/01/weapons-script-zach-cregger-horror-movie-1236665720/'], ['Wicked', 2024, 'Musical', '2024/12/wicked-movie-scirpt-read-the-screenplay-winnie-holzman-dana-fox-1236203154/'], ['Zootopia 2', 2025, 'Animation', '2025/12/zootopia-2-script-read-jared-bush-screenplay-sequel-1236655109/'],
] as [string, number, string, string][]).map(([title, year, kind, path]) => ({ title, year, kind, path })).sort((a, b) => shelved(a.title).localeCompare(shelved(b.title), 'en'));
export const KINDS = [...new Set(FILMS.map(f => f.kind))].sort();
export const filmPage = (f: Film) => D + f.path;
export const searchPage = (q: string) => `${D}results/?q=${encodeURIComponent(`${q.trim().slice(0, 100)} screenplay`)}`;
export const PLACES = [
  { name: 'Deadline: Read the Screenplay', about: 'New film scripts, mostly around awards season', url: D + 'tag/read-the-screenplay/' },
  { name: 'BBC Writers', about: 'TV, film and radio scripts from the BBC', url: 'https://www.bbc.co.uk/writers/scripts' },
  { name: 'Go Into the Story', about: 'The Black List’s screenwriting blog, with scripts and how to study them', url: 'https://gointothestory.blcklst.com/' },
];
const HOSTS = ['deadline.com', 'www.bbc.co.uk', 'gointothestory.blcklst.com'];
/** The only web pages the Read tab may open. */
export function readingPage(url: unknown): string | null {
  try { const u = new URL(String(url)); return u.protocol === 'https:' && !u.username && !u.port && (HOSTS.includes(u.hostname) || shelfPages.includes(u.href)) ? u.href : null; } catch { return null; }
}
/** Ways of looking, each with a lesson of ours. */
export const LOOK_FOR = [
  { look: 'Read the first page twice. What do you know by the end of it, and how were you told?', lesson: 'show-it' },
  { look: 'Pick one scene. Where could it have started earlier, and why didn’t it?', lesson: 'start-late' },
  { look: 'Cover the names. Can you tell who is talking?', lesson: 'different-voices' },
  { look: 'Notice how much of the page is empty. How long are the action lines?', lesson: 'short-blocks' },
];
