import type { TranscriptSegment } from '../core';
import type { SpeakJob, SpeechPCM, VoiceSetup } from './synthesizer';

/** Main process → engine. */
export type EngineCommand =
  | { type: 'recognizer'; dir: string }
  | { type: 'voice'; voice: VoiceSetup }
  /** 16 kHz mono; `t` is the app-clock time of the last sample. */
  | { type: 'audio'; samples: Float32Array; t: number }
  | ({ type: 'speak' } & SpeakJob)
  | { type: 'stop'; gen: number };

/** Engine → main process. */
export type EngineEvent =
  | { type: 'log'; message: string }
  | { type: 'ready'; what: 'asr' | 'tts' }
  | { type: 'error'; what: 'asr' | 'tts' | 'engine'; message: string }
  | { type: 'segment'; segment: TranscriptSegment }
  | ({ type: 'pcm' } & SpeechPCM);
