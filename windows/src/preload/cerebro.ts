import { contextBridge, ipcRenderer } from 'electron';
import { CEREBRO_CHANNELS as C, type CerebroBridge } from '../shared/cerebroBridge';

const bridge: CerebroBridge = {
  load: () => ipcRenderer.invoke(C.load),
  refresh: () => ipcRenderer.invoke(C.refresh),
  install: () => ipcRenderer.invoke(C.install),
  models: (brain) => ipcRenderer.invoke(C.models, brain),
  apply: (request) => ipcRenderer.invoke(C.apply, request),
  terminal: (what) => ipcRenderer.invoke(C.terminal, what),
  cancel: () => ipcRenderer.send(C.cancel),
  openUrl: (url) => ipcRenderer.send(C.openUrl, url),
  onLine: (callback) => ipcRenderer.on(C.line, (_e, line: string) => callback(line)),
  onUrl: (callback) => ipcRenderer.on(C.url, (_e, url: string) => callback(url)),
};

contextBridge.exposeInMainWorld('volm', bridge);
