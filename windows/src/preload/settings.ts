import { contextBridge, ipcRenderer } from 'electron';
import { SETTINGS_CHANNELS as C, type SettingsBridge } from '../shared/settingsBridge';

const bridge: SettingsBridge = {
  load: () => ipcRenderer.invoke(C.load),
  update: (change) => ipcRenderer.send(C.update, change),
  shiftBriefing: (minutes) => ipcRenderer.send(C.shiftBriefing, minutes),
  setLaunchAtLogin: (on) => ipcRenderer.send(C.setLaunchAtLogin, on),
  open: (what) => ipcRenderer.send(C.open, what),
  copyKey: () => ipcRenderer.send(C.copyKey),
  openCerebro: () => ipcRenderer.send(C.cerebro),
  onChanged: (callback) => ipcRenderer.on(C.changed, (_e, snapshot) => callback(snapshot)),
};

contextBridge.exposeInMainWorld('volm', bridge);
