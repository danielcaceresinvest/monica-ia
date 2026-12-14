import {
  ConversationController,
  type ConversationEffects,
  type Subtitles,
  type VoiceState,
  subtitles,
} from '../../src/core';

export class FakeEffects implements ConversationEffects {
  prompts: string[] = [];
  cancels = 0;
  spoken: string[] = [];
  stops = 0;
  states: VoiceState[] = [];
  lastSubtitles: Subtitles = subtitles();
  lastProgress = 0;

  sendPrompt(text: string) {
    this.prompts.push(text);
  }
  cancelPrompt() {
    this.cancels += 1;
  }
  speak(sentence: string) {
    this.spoken.push(sentence);
  }
  stopSpeaking() {
    this.stops += 1;
  }
  conversationChanged(state: VoiceState, subs: Subtitles, followUpProgress: number) {
    if (this.states[this.states.length - 1] !== state) this.states.push(state);
    this.lastSubtitles = subs;
    this.lastProgress = followUpProgress;
  }
  logs: string[] = [];
  log(message: string) {
    this.logs.push(message);
  }
}

/** Drives the controller like the app does: 20 ms audio frames, transcript segments on the same clock. */
export class Harness {
  readonly controller = new ConversationController();
  readonly fx = new FakeEffects();
  t = 0;

  constructor() {
    this.controller.effects = this.fx;
    this.controller.bridgeChanged(true, 0);
    this.silence(1);
  }

  silence(seconds: number) {
    this.audio(-65, seconds);
  }

  voice(seconds: number) {
    this.audio(-22, seconds);
  }

  audio(db: number, seconds: number) {
    const end = this.t + seconds;
    while (this.t < end) {
      this.t += 0.02;
      this.controller.audioLevel(db, this.t);
    }
  }

  /** The user says `text` for `seconds`, with a volatile result midway and a final one at the end. */
  say(text: string, seconds = 1.2) {
    const start = this.t;
    this.voice(seconds / 2);
    const chars = Array.from(text);
    const half = chars.slice(0, Math.floor(chars.length / 2)).join('');
    this.controller.transcript({ start, end: this.t, text: half, isFinal: false }, this.t);
    this.voice(seconds / 2);
    this.controller.transcript({ start, end: this.t, text, isFinal: true }, this.t);
  }

  /** Mónica answers with `chunks` and plays every sentence. */
  answer(chunks: string[]) {
    for (const c of chunks) this.controller.agentChunk(c);
    this.controller.agentFinished('end_turn', this.t);
    this.playAll();
  }

  playAll() {
    let played = 0;
    while (played < this.fx.spoken.length) {
      this.controller.sentenceStarted(this.t);
      this.silence(1);
      this.controller.sentenceFinished(this.t);
      played += 1;
    }
  }
}
