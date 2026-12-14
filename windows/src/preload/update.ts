import { contextBridge, ipcRenderer } from 'electron';
import type { UpdateState } from '../main/updates';
import { UPDATE_CHANNELS as C, type UpdateBridge } from '../shared/updateBridge';

const bridge: UpdateBridge = {
  load: () => ipcRenderer.invoke(C.load),
  check: () => ipcRenderer.send(C.check),
  install: () => ipcRenderer.send(C.install),
  cancel: () => ipcRenderer.send(C.cancel),
  later: () => ipcRenderer.send(C.later),
  openPage: () => ipcRenderer.send(C.page),
  onState: (callback) => ipcRenderer.on(C.state, (_e, state: UpdateState) => callback(state)),
};

contextBridge.exposeInMainWorld('volm', bridge);
