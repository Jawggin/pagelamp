import type { Script } from './script';
export interface ScriptInfo { id: string; title: string; created: number; updated: number; pages: number; trashedAt?: number }
export interface Settings { theme: 'system' | 'light' | 'dark'; plainMode: boolean }
export type Format = 'pdf' | 'fountain' | 'fdx';
export interface Opened { info: ScriptInfo; state: Uint8Array; recovered?: boolean }
export interface Api {
  app: { name: string; platform: string };
  list(): Promise<ScriptInfo[]>;
  create(): Promise<Opened>;
  open(id: string): Promise<Opened>;
  save(id: string, state: Uint8Array, info: { title: string; pages: number }): Promise<void>;
  rename(id: string, title: string): Promise<void>;
  duplicate(id: string): Promise<void>;
  trash(id: string): Promise<void>;
  restore(id: string): Promise<void>;
  deleteForever(id: string): Promise<void>;
  backups(id: string): Promise<string[]>;
  openBackup(id: string, date: string): Promise<ScriptInfo>;
  importFile(): Promise<{ info: ScriptInfo; skipped: number } | null>;
  exportFile(script: Script, format: Format): Promise<{ path: string; missing: string[] } | null>;
  getSettings(): Promise<Settings>;
  setSettings(s: Partial<Settings>): Promise<Settings>;
  onMenu(f: (cmd: string) => void): void;
  onFlush(f: () => Promise<void>): void;
}
