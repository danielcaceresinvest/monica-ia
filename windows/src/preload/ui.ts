import { contextBridge, ipcRenderer } from 'electron';
import { UI_CHANNELS as C, type UiBridge } from '../shared/view';

const bridge: UiBridge = {
  onView: (callback) => ipcRenderer.on(C.view, (_e, view) => callback(view)),
  onLevels: (callback) => ipcRenderer.on(C.levels, (_e, levels) => callback(levels)),
  onLook: (callback) => ipcRenderer.on(C.look, (_e, look) => callback(look)),
  ready: () => ipcRenderer.send(C.ready),
  tap: () => ipcRenderer.send(C.tap),
  answer: (yes) => ipcRenderer.send(C.answer, yes),
  hover: (inside) => ipcRenderer.send(C.hover, inside),
  fullScreen: () => ipcRenderer.send(C.fullScreen),
};

contextBridge.exposeInMainWorld('volm', bridge);
