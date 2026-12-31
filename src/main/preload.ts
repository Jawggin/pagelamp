import { contextBridge, ipcRenderer } from 'electron';
import type { Api } from '../shared/api';
const call = (name: string) => (...a: unknown[]) => ipcRenderer.invoke(name, ...a) as Promise<any>;
const name = decodeURIComponent(process.argv.find(a => a.startsWith('--app-name='))?.slice(11) ?? '');
const api: Api = {
  app: { name, platform: process.platform },
  list: call('list'), create: call('create'), open: call('open'), save: call('save'), rename: call('rename'), duplicate: call('duplicate'),
  trash: call('trash'), restore: call('restore'), deleteForever: call('deleteForever'), backups: call('backups'), openBackup: call('openBackup'),
  importFile: call('importFile'), exportFile: call('exportFile'), getSettings: call('getSettings'), setSettings: call('setSettings'),
  onMenu: f => { ipcRenderer.on('menu', (_e, c) => f(String(c))); },
  onFlush: f => { ipcRenderer.on('flush', (_e, id) => f().then(() => ipcRenderer.send('flushed', id, true), () => ipcRenderer.send('flushed', id, false))); },
};
contextBridge.exposeInMainWorld('api', api);
