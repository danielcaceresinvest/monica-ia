import type { Persona } from '../core/persona';
import type { SpeakJob, SpeechPCM } from '../engine/synthesizer';

export interface SpeechEngine {
  speak(job: SpeakJob): void;
  stop(gen: number): void;
}

export interface SpeechPlayer {
  play(pcm: SpeechPCM): void;
  stop(gen: number): void;
}

/** How long a sentence may wait for its audio from the engine. */
const SYNTH_TIMEOUT = 15_000;
/** Extra time a sentence may play past its length before it counts as over. */
const PLAY_SLACK = 5_000;

/**
 * Mónica's voice, coordinated from the main process: sentences go to the engine, its audio goes to
 * the player, and the player says when each sentence starts and ends. `stop` bumps a generation so
 * nothing from an interrupted turn is ever played or reported.
 *
 * A sentence always ends: at once when the engine or the player is not there, and through a watchdog
 * when they never answer, so a turn can never get stuck in "speaking".
 */
export class SpeechOut {
  onSentenceStarted: () => void = () => {};
  onSentenceFinished: () => void = () => {};

  private nextId = 1;
  private gen = 0;
  /** Sentences of the current generation that have not finished, in order. */
  private open: number[] = [];
  private started = new Set<number>();
  private watchdogs = new Map<number, ReturnType<typeof setTimeout>>();
  /** When the audio scheduled so far should be done playing (Date.now() ms). */
  private playhead = 0;

  constructor(
    private readonly engine: SpeechEngine,
    private readonly player: SpeechPlayer,
    private readonly available: () => boolean = () => true,
  ) {}

  get generation(): number {
    return this.gen;
  }

  speak(text: string, persona: Persona = 'normal'): void {
    const id = this.nextId++;
    this.open.push(id);
    if (!this.available()) {
      // Later, never inside the caller: the controller is still queueing this sentence.
      const gen = this.gen;
      setTimeout(() => this.playerFinished(id, gen), 0);
      return;
    }
    this.watch(id, SYNTH_TIMEOUT);
    this.engine.speak({ id, gen: this.gen, text, persona });
  }

  stop(): void {
    this.gen += 1;
    this.engine.stop(this.gen);
    this.player.stop(this.gen);
    this.reset(false);
  }

  /** Audio for a sentence arrived from the engine. */
  handlePCM(pcm: SpeechPCM): void {
    if (pcm.gen !== this.gen || !this.open.includes(pcm.id)) return;
    const seconds = pcm.sampleRate > 0 ? pcm.samples.length / pcm.sampleRate : 0;
    // Sentences play one after another, so this one ends after everything scheduled before it.
    const clock = Date.now();
    this.playhead = Math.max(clock, this.playhead) + seconds * 1000;
    this.watch(pcm.id, this.playhead - clock + PLAY_SLACK);
    this.player.play(pcm);
  }

  playerStarted(id: number, gen: number): void {
    if (gen !== this.gen || !this.open.includes(id) || this.started.has(id)) return;
    this.started.add(id);
    this.onSentenceStarted();
  }

  playerFinished(id: number, gen: number): void {
    if (gen !== this.gen) return;
    const index = this.open.indexOf(id);
    if (index < 0) return;
    // Sentences end in order; anything before this one is over too.
    for (const earlier of this.open.splice(0, index + 1)) {
      this.unwatch(earlier);
      if (!this.started.has(earlier)) this.onSentenceStarted();
      this.started.delete(earlier);
      this.onSentenceFinished();
    }
  }

  /** The engine or the player went away: count what was pending as finished so the turn can end. */
  lost(): void {
    this.gen += 1;
    this.reset(true);
  }

  private watch(id: number, ms: number): void {
    this.unwatch(id);
    const gen = this.gen;
    this.watchdogs.set(
      id,
      setTimeout(() => {
        this.watchdogs.delete(id);
        this.playerFinished(id, gen);
      }, ms),
    );
  }

  private unwatch(id: number): void {
    const timer = this.watchdogs.get(id);
    if (timer) clearTimeout(timer);
    this.watchdogs.delete(id);
  }

  private reset(notify: boolean): void {
    const unfinished = this.open.length;
    for (const id of this.open) this.unwatch(id);
    this.open = [];
    this.started.clear();
    this.playhead = 0;
    if (notify) for (let i = 0; i < unfinished; i++) this.onSentenceFinished();
  }
}
