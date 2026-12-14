import { contextBridge, ipcRenderer } from 'electron';
import { AUDIO_CHANNELS as C, type AudioBridge } from '../shared/audioBridge';

const bridge: AudioBridge = {
  chunk: (samples, t, db) => ipcRenderer.send(C.chunk, samples, t, db),
  outputLevel: (db) => ipcRenderer.send(C.outputLevel, db),
  player: (kind, id, gen) => ipcRenderer.send(C.player, kind, id, gen),
  status: (kind, message) => ipcRenderer.send(C.status, kind, message),
  log: (message) => ipcRenderer.send(C.log, message),
  onStart: (callback) => ipcRenderer.on(C.start, (_e, config) => callback(config)),
  onPlay: (callback) => ipcRenderer.on(C.play, (_e, pcm) => callback(pcm)),
  onStop: (callback) => ipcRenderer.on(C.stop, (_e, gen) => callback(gen)),
  onChime: (callback) => ipcRenderer.on(C.chime, () => callback()),
};

contextBridge.exposeInMainWorld('volm', bridge);
