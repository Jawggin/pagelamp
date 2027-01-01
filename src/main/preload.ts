import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { Api } from '../shared/api';
const call = (name: string) => (...a: unknown[]) => ipcRenderer.invoke(name, ...a) as Promise<any>;
const arg = (n: string) => process.argv.find(a => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const name = decodeURIComponent(arg('app-name') ?? '');
const api: Api = {
  app: { name, platform: process.platform, id: arg('app-id') ?? 'app', version: arg('app-version') ?? '', relays: arg('relays')?.split(',') },
  list: call('list'), create: call('create'), setDismissed: call('setDismissed'), setVoices: call('setVoices'), open: call('open'), save: call('save'), rename: call('rename'), duplicate: call('duplicate'),
  trash: call('trash'), restore: call('restore'), deleteForever: call('deleteForever'), backups: call('backups'), openBackup: call('openBackup'),
  pictures: call('pictures'), picture: call('picture'), keepPicture: call('keepPicture'), convertPicture: async f => { const p = webUtils.getPathForFile(f); return p ? ipcRenderer.invoke('convertPicture', p) : null; },
  checkWords: call('checkWords'), setIgnored: call('setIgnored'), getIdeas: call('getIdeas'), setIdeas: call('setIdeas'), getCuts: call('getCuts'), setCuts: call('setCuts'), versions: call('versions'), saveVersion: call('saveVersion'), renameVersion: call('renameVersion'), deleteVersion: call('deleteVersion'), olderCopy: call('olderCopy'), openOlder: call('openOlder'), setPlace: call('setPlace'), openScriptPage: call('openScriptPage'), shelfScript: call('shelfScript'),
  exportMergeFile: call('exportMergeFile'), setCode: call('setCode'), joins: call('joins'), setJoin: call('setJoin'), finishJoin: call('finishJoin'), copy: call('copy'), getFriends: call('getFriends'), setFriends: call('setFriends'), checkUpdate: call('checkUpdate'), installUpdate: call('installUpdate'), openUpdatePage: call('openUpdatePage'),
  onUpdateProgress: f => { ipcRenderer.on('update-progress', (_e, n) => f(Number(n))); },
  voiceStatus: call('voiceStatus'), voiceGet: call('voiceGet'), voiceStop: call('voiceStop'), voiceRemove: call('voiceRemove'), voiceSay: call('voiceSay'), chooseAudio: call('chooseAudio'), writeAudio: call('writeAudio'),
  onVoiceProgress: f => { ipcRenderer.on('voice-progress', (_e, n) => f(Number(n))); },
  importFile: call('importFile'), takeFile: call('takeFile'), exportFile: call('exportFile'), exportCopies: call('exportCopies'), exportBoard: call('exportBoard'), printScript: call('printScript'), getSettings: call('getSettings'), setSettings: call('setSettings'),
  onMenu: f => { ipcRenderer.on('menu', (_e, c) => f(String(c))); },
  onFlush: f => { ipcRenderer.on('flush', (_e, id) => f().then(() => ipcRenderer.send('flushed', id, true), () => ipcRenderer.send('flushed', id, false))); },
};
contextBridge.exposeInMainWorld('api', api);
