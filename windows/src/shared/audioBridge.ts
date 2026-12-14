import type { SpeechPCM } from '../engine/synthesizer';

export interface AudioStartConfig {
  /** Part of the microphone's name; empty for the default device. */
  microphone: string;
}

/** What the audio window's preload exposes as `window.volm`. */
export interface AudioBridge {
  chunk(samples: Float32Array, t: number, db: number): void;
  outputLevel(db: number): void;
  player(kind: 'started' | 'finished', id: number, gen: number): void;
  status(kind: 'mic-ok' | 'mic-denied' | 'mic-failed', message: string): void;
  log(message: string): void;
  onStart(callback: (config: AudioStartConfig) => void): void;
  onPlay(callback: (pcm: SpeechPCM) => void): void;
  onStop(callback: (gen: number) => void): void;
  onChime(callback: () => void): void;
}

export const AUDIO_CHANNELS = {
  chunk: 'audio:chunk',
  outputLevel: 'audio:output-level',
  player: 'audio:player',
  status: 'audio:status',
  log: 'audio:log',
  start: 'audio:start',
  play: 'audio:play',
  stop: 'audio:stop',
  chime: 'audio:chime',
} as const;
