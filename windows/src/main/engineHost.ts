import { type UtilityProcess, utilityProcess } from 'electron';
import type { TranscriptSegment } from '../core';
import type { EngineCommand, EngineEvent } from '../engine/protocol';
import type { SpeakJob, SpeechPCM, VoiceSetup } from '../engine/synthesizer';

/** Runs the speech engine in a utility process and restarts it if it dies. */
export class EngineHost {
  onSegment: (segment: TranscriptSegment) => void = () => {};
  onPCM: (pcm: SpeechPCM) => void = () => {};
  onReady: (what: 'asr' | 'tts') => void = () => {};
  onError: (what: 'asr' | 'tts' | 'engine', message: string) => void = () => {};
  /** The process died; whatever it was saying is lost. */
  onLost: () => void = () => {};

  private child: UtilityProcess | null = null;
  private recognizerDir: string | null = null;
  private voice: VoiceSetup | null = null;
  private stopped = false;
  private crashes = 0;

  constructor(
    private readonly script: string,
    private readonly log: (message: string) => void,
  ) {}

  start(): void {
    this.stopped = false;
    const child = utilityProcess.fork(this.script, [], { serviceName: 'VOLM Voice engine', stdio: 'pipe' });
    this.child = child;
    child.stdout?.on('data', (d: Buffer) => this.log(`engine: ${d.toString().trim()}`));
    child.stderr?.on('data', (d: Buffer) => {
      const text = d.toString().trim();
      // sherpa-onnx prints notes such as the resampler it creates; keep them, they are short.
      if (text) this.log(`engine stderr: ${text}`);
    });
    child.on('message', (event: EngineEvent) => this.handle(event));
    child.on('exit', (code) => {
      if (this.child !== child) return;
      this.child = null;
      this.log(`engine exited (${code})`);
      this.onLost();
      if (this.stopped) return;
      this.crashes += 1;
      if (this.crashes > 5) {
        this.onError('engine', 'El motor de voz se ha cerrado demasiadas veces.');
        return;
      }
      setTimeout(() => !this.stopped && this.start(), 1000 * this.crashes);
    });
    if (this.recognizerDir) this.post({ type: 'recognizer', dir: this.recognizerDir });
    if (this.voice) this.post({ type: 'voice', voice: this.voice });
  }

  /** False while restarting and after giving up, so nothing waits for audio that will never come. */
  isRunning(): boolean {
    return this.child !== null;
  }

  shutdown(): void {
    this.stopped = true;
    this.child?.kill();
    this.child = null;
  }

  setRecognizer(dir: string): void {
    this.recognizerDir = dir;
    this.post({ type: 'recognizer', dir });
  }

  setVoice(voice: VoiceSetup): void {
    this.voice = voice;
    this.post({ type: 'voice', voice });
  }

  audio(samples: Float32Array, t: number): void {
    this.post({ type: 'audio', samples, t });
  }

  speak(job: SpeakJob): void {
    this.post({ type: 'speak', ...job });
  }

  stop(gen: number): void {
    this.post({ type: 'stop', gen });
  }

  private post(command: EngineCommand): void {
    this.child?.postMessage(command);
  }

  private handle(event: EngineEvent): void {
    switch (event.type) {
      case 'log':
        this.log(`engine: ${event.message}`);
        break;
      case 'ready':
        if (event.what === 'asr') this.crashes = 0;
        this.onReady(event.what);
        break;
      case 'error':
        this.log(`engine error (${event.what}): ${event.message}`);
        this.onError(event.what, event.message);
        break;
      case 'segment':
        this.onSegment(event.segment);
        break;
      case 'pcm':
        this.onPCM(event);
        break;
    }
  }
}
