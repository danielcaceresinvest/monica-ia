import { PERSONAS, type Persona, accented } from '../core/persona';
import { spokenText } from '../core/spokenText';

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
    generationConfig?: { sid: number; speed: number; numSteps: number; extra: { lang: string } };
  }): Promise<{ samples: Float32Array; sampleRate: number }>;
}

export interface VoiceSetup {
  /** `monica` is her own voice, over Supertonic 3; the rest are Piper's. */
  kind: 'monica' | 'piper';
  /** Model folder, e.g. …/vits-piper-es_ES-sharvard-medium */
  dir: string;
  /** Piper's .onnx file inside it. */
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
  /** Only her own voice has one for each. */
  persona?: Persona;
}

export interface SpeechPCM {
  id: number;
  gen: number;
  sampleRate: number;
  samples: Float32Array;
}

/** Supertonic's refinement steps: more sound better. A computer that cannot keep up gets fewer. */
const STEPS = 8;
const FEWER_STEPS = 5;
/** «La paisa» takes her time. */
const PACE: Record<Persona, number> = { normal: 1, paisa: 0.92 };

/**
 * Turns sentences into audio one at a time, in order. `stop` drops everything queued and makes the
 * sentence being generated come out empty, so nothing from an interrupted turn is ever played.
 */
export class SentenceSynthesizer {
  private queue: SpeakJob[] = [];
  private busy = false;
  private gen = 0;
  private steps = STEPS;
  private tts: OfflineTtsLike | null = null;
  private voice: Pick<VoiceSetup, 'kind' | 'speaker' | 'speed'> = { kind: 'piper', speaker: 0, speed: 1 };

  constructor(
    private readonly emit: (pcm: SpeechPCM) => void,
    private readonly log: (message: string) => void,
  ) {}

  setVoice(tts: OfflineTtsLike | null, voice: Pick<VoiceSetup, 'kind' | 'speaker' | 'speed'> = this.voice): void {
    this.tts = tts;
    this.voice = voice;
    this.steps = STEPS;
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
        const audio = await this.generate(this.tts, job);
        if (audio) ({ samples, sampleRate } = audio);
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
  private async generate(tts: OfflineTtsLike, { text, persona = 'normal' }: SpeakJob): Promise<{ samples: Float32Array; sampleRate: number } | null> {
    if (this.voice.kind === 'piper') {
      const sid = Math.min(this.voice.speaker, Math.max(0, tts.numSpeakers - 1));
      return tts.generateAsync({ text, sid, speed: this.voice.speed, enableExternalBuffer: false });
    }
    const sid = PERSONAS.indexOf(persona);
    const speed = this.voice.speed * PACE[persona];
    // Piper spells out figures by itself; Supertonic mumbles them.
    const spoken = accented(spokenText(text), persona);
    if (!/[\p{L}\p{N}]/u.test(spoken)) return null;
    const began = Date.now();
    const audio = await tts.generateAsync({
      text: spoken,
      sid,
      speed,
      enableExternalBuffer: false,
      generationConfig: { sid, speed, numSteps: this.steps, extra: { lang: 'es' } },
    });
    const seconds = audio.samples.length / audio.sampleRate;
    if (this.steps === STEPS && seconds > 1 && seconds < (1.5 * (Date.now() - began)) / 1000) {
      this.steps = FEWER_STEPS;
      this.log(`slow computer: ${FEWER_STEPS} voice steps from now on`);
    }
    return audio;
  }
}
