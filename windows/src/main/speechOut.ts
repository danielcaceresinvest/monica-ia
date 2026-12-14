import type { SpeakJob, SpeechPCM } from '../engine/synthesizer';

export interface SpeechEngine {
  speak(job: SpeakJob): void;
  stop(gen: number): void;
}

export interface SpeechPlayer {
  play(pcm: SpeechPCM): void;
  stop(gen: number): void;
}

/**
 * Mónica's voice, coordinated from the main process: sentences go to the engine, its audio goes to
 * the player, and the player says when each sentence starts and ends. `stop` bumps a generation so
 * nothing from an interrupted turn is ever played or reported.
 */
export class SpeechOut {
  onSentenceStarted: () => void = () => {};
  onSentenceFinished: () => void = () => {};

  private nextId = 1;
  private gen = 0;
  /** Sentences of the current generation that have not finished, in order. */
  private open: number[] = [];
  private started = new Set<number>();

  constructor(
    private readonly engine: SpeechEngine,
    private readonly player: SpeechPlayer,
  ) {}

  get generation(): number {
    return this.gen;
  }

  speak(text: string): void {
    const id = this.nextId++;
    this.open.push(id);
    this.engine.speak({ id, gen: this.gen, text });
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

  private reset(notify: boolean): void {
    const unfinished = this.open.length;
    this.open = [];
    this.started.clear();
    if (notify) for (let i = 0; i < unfinished; i++) this.onSentenceFinished();
  }
}
