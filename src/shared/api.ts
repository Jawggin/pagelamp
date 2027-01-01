import type { PdfExtras } from './pdf';
import type { Book } from './friends';
import type { Script } from './script';
import type { Today } from './goal';
import type { Hit } from './slips';
import type { Version } from './versions';
import type { Cut, Idea } from './drawer';
export interface ScriptInfo { id: string; title: string; created: number; updated: number; pages: number; trashedAt?: number; doc?: string; code?: string; seen?: string; dismissed?: string[]; ignored?: string[]; voices?: Record<string, string>; /** Where I was writing. Only on this computer. */ place?: Place }
export interface Place { name: string; line: number; offset: number }
export interface Settings { theme: 'system' | 'light' | 'dark'; plainMode: boolean; me: { id: string; name: string }; hints: boolean; /** Ask the system to leave the window out of screenshots and screen sharing. */ hidden: boolean; /** How big the page is drawn. 1 is 100%. */ zoom: number; /** The app's color as #rrggbb, or empty for the original. */ accent: string; /** Pages a day, or 0 for none. */ goal: number; today: Today; sort: Sort; muted: string[]; learned: string[] }
export type Sort = 'edited' | 'title' | 'new' | 'long';
export type Format = 'pdf' | 'fountain' | 'fdx';
export interface Opened { info: ScriptInfo; state: Uint8Array; recovered?: boolean; seen?: Uint8Array }
export interface Imported { info: ScriptInfo; skipped: number; merged?: Uint8Array }
export interface Api {
  app: { name: string; platform: string; id: string; version: string; relays?: string[] };
  list(): Promise<ScriptInfo[]>;
  create(s?: Script): Promise<Opened>;
  setDismissed(id: string, keys: string[]): Promise<void>;
  open(id: string): Promise<Opened>;
  save(id: string, state: Uint8Array, info: { title: string; pages: number }): Promise<void>;
  rename(id: string, title: string): Promise<void>;
  duplicate(id: string): Promise<void>;
  trash(id: string): Promise<void>;
  restore(id: string): Promise<void>;
  deleteForever(id: string): Promise<void>;
  backups(id: string): Promise<string[]>;
  openBackup(id: string, date: string): Promise<ScriptInfo>;
  importFile(): Promise<Imported | null>;
  takeFile(): Promise<Imported | null>;
  exportMergeFile(title: string, doc: string, state: Uint8Array, id: string): Promise<string | null>;
  /** The board's pictures. Each is named after its contents. */
  pictures(id: string): Promise<string[]>;
  picture(id: string, name: string): Promise<Uint8Array | null>;
  keepPicture(id: string, name: string, bytes: Uint8Array): Promise<void>;
  /** For kinds of picture only the system can open, like an iPhone's. */
  convertPicture(f: File): Promise<Uint8Array | null>;
  setCode(id: string, code: string | null): Promise<void>;
  joins(): Promise<string[]>;
  setJoin(code: string, on: boolean): Promise<void>;
  finishJoin(code: string, state: Uint8Array): Promise<Opened>;
  copy(text: string): Promise<void>;
  getFriends(): Promise<Book>;
  setFriends(b: Book): Promise<void>;
  checkUpdate(): Promise<{ version: string } | null>;
  installUpdate(): Promise<boolean>;
  openUpdatePage(): Promise<void>;
  onUpdateProgress(f: (percent: number) => void): void;
  exportFile(script: Script, format: Format, extras?: PdfExtras): Promise<{ path: string; missing: string[]; notePages: number } | null>;
  /** One PDF for each reader, with their name across every page. */
  exportCopies(script: Script, names: string[]): Promise<{ path: string; count: number; missing: string[] } | null>;
  exportBoard(title: string, state: Uint8Array, id: string): Promise<string | null>;
  /** False if the print window was closed without printing. */
  printScript(script: Script): Promise<boolean>;
  /** The better voices, an optional download. */
  voiceStatus(): Promise<{ ready: boolean; getting: boolean; bytes: number }>;
  /** False if it was stopped. */
  voiceGet(): Promise<boolean>;
  voiceStop(): Promise<void>;
  voiceRemove(): Promise<void>;
  onVoiceProgress(f: (percent: number) => void): void;
  voiceSay(text: string, voice: string, speed: number): Promise<Int16Array>;
  /** Asks where the audio should go. Only that file can then be written. */
  chooseAudio(title: string, kind: 'm4a' | 'wav'): Promise<string | null>;
  writeAudio(path: string, bytes: Uint8Array): Promise<void>;
  setVoices(id: string, voices: Record<string, string>): Promise<void>;
  setPlace(id: string, p: Place): Promise<void>;
  /** What the grammar checker thinks of each line. It runs on this computer. */
  checkWords(texts: string[]): Promise<Hit[][]>;
  setIgnored(id: string, keys: string[]): Promise<void>;
  getIdeas(): Promise<Idea[]>;
  setIdeas(i: Idea[]): Promise<void>;
  getCuts(id: string): Promise<Cut[]>;
  setCuts(id: string, c: Cut[]): Promise<void>;
  /** Named drafts, newest first. */
  versions(id: string): Promise<Version[]>;
  saveVersion(id: string, state: Uint8Array, v: { name: string; pages: number }): Promise<Version>;
  renameVersion(id: string, version: string, name: string): Promise<void>;
  /** Asks first. False if it was kept. */
  deleteVersion(id: string, version: string): Promise<boolean>;
  /** An older copy: a version, or the backup of a day such as 2026-12-31. */
  olderCopy(id: string, which: string): Promise<Uint8Array>;
  openOlder(id: string, which: string): Promise<ScriptInfo>;
  /** The text of a script on the Read here shelf. */
  shelfScript(id: string): Promise<string>;
  /** Opens one of the Read tab's pages in the browser. */
  openScriptPage(url: string): Promise<void>;
  getSettings(): Promise<Settings>;
  setSettings(s: Partial<Settings>): Promise<Settings>;
  onMenu(f: (cmd: string) => void): void;
  onFlush(f: () => Promise<void>): void;
}
