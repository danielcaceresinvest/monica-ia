/**
 * The parts of sherpa-onnx's OfflineTts this file uses. Electron forbids the external buffers the
 * addon returns by default, so every request sets `enableExternalBuffer: false` and gets a copy.
 */
export interface OfflineTtsLike {
  sampleRate: number;
  numSpeakers: number;
  generateAsync(request: {
    text: string;
    sid: number;
    speed: number;
    enableExternalBuffer: boolean;
  }): Promise<{ samples: Float32Array; sampleRate: number }>;
}

export interface VoiceSetup {
  /** Model folder, e.g. …/vits-piper-es_ES-sharvard-medium */
  dir: string;
  /** The .onnx file inside it. */
  model: string;
  speaker: number;
  /** 1 is normal; higher is faster. */
  speed: number;
}

/** Piper (VITS) config; espeak-ng data ships inside each voice folder. */
export function piperConfig(voice: VoiceSetup, threads = 2) {
  return {
    model: {
      vits: {
        model: `${voice.dir}/${voice.model}`,
        tokens: `${voice.dir}/tokens.txt`,
        dataDir: `${voice.dir}/espeak-ng-data`,
        lengthScale: 1.0,
      },
      numThreads: threads,
      provider: 'cpu',
      debug: 0,
    },
    maxNumSentences: 1,
  };
}

export interface SpeakJob {
  id: number;
  gen: number;
  text: string;
}

export interface SpeechPCM {
  id: number;
  gen: number;
  sampleRate: number;
  samples: Float32Array;
}

/**
 * Turns sentences into audio one at a time, in order. `stop` drops everything queued and makes the
 * sentence being generated come out empty, so nothing from an interrupted turn is ever played.
 */
export class SentenceSynthesizer {
  private queue: SpeakJob[] = [];
  private busy = false;
  private gen = 0;

  constructor(
    private tts: OfflineTtsLike | null,
    private speaker: number,
    private speed: number,
    private readonly emit: (pcm: SpeechPCM) => void,
    private readonly log: (message: string) => void,
  ) {}

  setVoice(tts: OfflineTtsLike | null, speaker: number, speed: number): void {
    this.tts = tts;
    this.speaker = speaker;
    this.speed = speed;
  }

  speak(job: SpeakJob): void {
    if (job.gen < this.gen) return;
    this.gen = job.gen;
    this.queue.push(job);
    void this.next();
  }

  stop(gen: number): void {
    this.gen = Math.max(this.gen, gen);
    this.queue = [];
  }

  private async next(): Promise<void> {
    if (this.busy) return;
    const job = this.queue.shift();
    if (!job) return;
    this.busy = true;
    let samples: Float32Array = new Float32Array(0);
    let sampleRate = this.tts?.sampleRate ?? 22_050;
    if (this.tts) {
      try {
        const sid = Math.min(this.speaker, Math.max(0, this.tts.numSpeakers - 1));
        const audio = await this.tts.generateAsync({ text: job.text, sid, speed: this.speed, enableExternalBuffer: false });
        samples = audio.samples;
        sampleRate = audio.sampleRate;
      } catch (error) {
        this.log(`tts failed for "${job.text}": ${String(error)}`);
      }
    }
    // An empty buffer still tells the player the sentence is over, so the turn can finish.
    if (job.gen < this.gen) samples = new Float32Array(0);
    this.emit({ id: job.id, gen: job.gen, sampleRate, samples });
    this.busy = false;
    void this.next();
  }
}
