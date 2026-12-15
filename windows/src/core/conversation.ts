import { ACPCodec } from './acp';
import { type Card, type ToolFlavor, DirectiveFilter, FLAVOR_STATUS, classifyTool, needsAnswer } from './directives';
import { SentenceSplitter } from './sentenceSplitter';
import { type TranscriptSegment, TranscriptBuffer, VoiceActivity } from './transcript';
import { WakeDetector, intentOf, isEcho, words, normalize, isLetterOrNumber } from './voiceText';

export type VoiceState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'followUp' | 'offline';

export interface Subtitles {
  you: string;
  her: string;
  status: string;
  /** What Mónica put on screen for this turn, if anything. */
  card: Card | null;
  /** What the running tool is about; drives the icon next to the status. */
  flavor: ToolFlavor | null;
}

export function subtitles(partial: Partial<Subtitles> = {}): Subtitles {
  return { you: '', her: '', status: '', card: null, flavor: null, ...partial };
}

/** Side effects the controller asks the app to perform. All calls happen on the caller's thread. */
export interface ConversationEffects {
  sendPrompt(text: string): void;
  cancelPrompt(): void;
  speak(sentence: string): void;
  stopSpeaking(): void;
  conversationChanged(state: VoiceState, subtitles: Subtitles, followUpProgress: number): void;
  log(message: string): void;
}

export interface ConversationConfig {
  followUpSeconds: number;
  followUpQuestionSeconds: number;
  /** How long a "¿lo hago?" waits for a yes or a no. */
  confirmSeconds: number;
  endOfUtteranceSilence: number;
  noCommandTimeout: number;
  maxUtterance: number;
}

export function defaultConversationConfig(): ConversationConfig {
  return {
    followUpSeconds: 8,
    followUpQuestionSeconds: 15,
    confirmSeconds: 20,
    endOfUtteranceSilence: 1.5,
    noCommandTimeout: 6,
    maxUtterance: 40,
  };
}

/**
 * The voice conversation as a state machine. It owns no audio and no network: the app feeds it
 * levels, transcript segments and agent events on one clock (seconds), and it answers with effects.
 */
export class ConversationController {
  state: VoiceState = 'offline';
  subtitles: Subtitles = subtitles({ status: 'Conectando' });
  effects: ConversationEffects | null = null;
  config: ConversationConfig;
  wake: WakeDetector;

  private transcriptBuffer = new TranscriptBuffer();
  private vad = new VoiceActivity();
  private now = 0;
  private mark = 0;
  private stateSince = 0;
  private requireWake = true;
  private followUpUntil = 0;
  private followUpLength = 8;

  private splitter = new SentenceSplitter();
  private directives = new DirectiveFilter();
  private sentences: string[] = [];
  private sentencesStarted = 0;
  private sentencesFinished = 0;
  private agentDone = true;
  private lastSpoken: string[] = [];
  /** Audio before this time already produced a prompt (or was dismissed); late results for it are ignored. */
  private consumedUntil = 0;
  /**
   * Last time the recognized text changed. A stable transcript is the main end-of-utterance signal;
   * mic energy alone is fooled by background noise.
   */
  private lastTextChange = 0;
  private lastHeardText = '';

  constructor(config: ConversationConfig = defaultConversationConfig(), wake: WakeDetector = new WakeDetector()) {
    this.config = config;
    this.wake = wake;
  }

  // MARK: - Inputs

  bridgeChanged(up: boolean, t: number): void {
    this.now = t;
    if (up) {
      if (this.state === 'offline') {
        this.effects?.log('bridge up');
        this.enter('idle', t);
      }
    } else if (this.state !== 'offline') {
      this.effects?.log('bridge down');
      this.agentDone = true;
      this.effects?.stopSpeaking();
      this.enter('offline', t);
    }
  }

  audioLevel(db: number, t: number): void {
    this.vad.feed(db, t);
    this.tick(t);
  }

  transcript(segment: TranscriptSegment, t: number): void {
    this.transcriptBuffer.apply(segment);
    // Punctuation the recognizer adds or moves after the fact is not new speech.
    const heardNow = normalize(this.transcriptBuffer.textSince(this.mark));
    if (heardNow !== this.lastHeardText) {
      this.lastHeardText = heardNow;
      this.lastTextChange = t;
    }
    // Only speech meant for Mónica reaches the log: not what the room says while she waits for her name.
    if (segment.isFinal && (this.state === 'listening' || this.state === 'followUp')) this.effects?.log(`heard: ${segment.text}`);
    this.evaluateTranscript(segment, t);
  }

  tick(t: number): void {
    this.now = t;
    switch (this.state) {
      case 'idle':
        if (this.vad.silence(t) > 3 && t - this.mark > 3) {
          this.mark = t - 0.5;
          this.transcriptBuffer.prune(t - 30);
        }
        break;
      case 'listening': {
        const command = this.currentCommand();
        const silence = this.vad.silence(t);
        const waited = t - this.stateSince;
        const textQuiet = t - this.lastTextChange;
        const pause = this.config.endOfUtteranceSilence;
        const done = textQuiet >= pause && (silence >= pause || textQuiet >= pause * 2);
        if (command.length > 0 && done && waited > 0.6) {
          this.submit(command, t);
        } else if (command.length === 0 && waited > this.config.noCommandTimeout && textQuiet > 2) {
          this.effects?.log('no command heard');
          this.enter('idle', t);
        } else if (waited > this.config.maxUtterance && command.length > 0) {
          this.submit(command, t);
        } else {
          this.publish();
        }
        break;
      }
      case 'followUp':
        if (t >= this.followUpUntil && t - this.lastTextChange > 1.5) {
          this.enter('idle', t);
        } else {
          this.publish();
        }
        break;
      default:
        break;
    }
  }

  /** Menu, hotkey or a click on the island: listen now, no wake word needed. */
  manualListen(t: number): void {
    this.now = t;
    if (this.state === 'offline') return;
    if (this.state === 'thinking' || this.state === 'speaking') this.interrupt();
    this.startListening(false, t, t);
  }

  /** Push-to-talk released: send what was said so far. */
  manualRelease(t: number): void {
    this.now = t;
    if (this.state !== 'listening') return;
    const command = this.currentCommand();
    if (command.length === 0) this.enter('idle', t);
    else this.submit(command, t);
  }

  /** Click on the island while she works or talks, or the menu's stop item. */
  manualStop(t: number): void {
    this.now = t;
    if (this.state === 'offline') return;
    this.interrupt();
    this.enter('idle', t);
  }

  agentChunk(text: string): void {
    if (!(this.state === 'thinking' || this.state === 'speaking') || this.agentDone) return;
    const parsed = this.directives.feed(text);
    this.show(parsed.cards);
    for (const sentence of this.splitter.feed(parsed.text)) this.queue(sentence);
  }

  agentTool(kind: string | null, title: string | null = null): void {
    if (this.state !== 'thinking' || this.agentDone) return;
    const flavor = classifyTool(kind, title);
    this.subtitles.flavor = flavor;
    this.subtitles.status = flavor ? FLAVOR_STATUS[flavor] : ACPCodec.statusForToolKind(kind);
    this.publish();
  }

  /**
   * A tool did not run. When it is the guard asking for permission, its card goes on screen as it
   * came, so the person sees what would be deleted even if the model does not say it well.
   */
  toolRefused(text: string): void {
    if (!(this.state === 'thinking' || this.state === 'speaking') || this.agentDone) return;
    const filter = new DirectiveFilter();
    const cards = [...filter.feed(text).cards, ...filter.flush().cards];
    this.show(cards.filter((c) => needsAnswer(c)));
  }

  /** A request that did not come from the mic: a card button, a link, the daily briefing. */
  manualPrompt(text: string, t: number): void {
    this.now = t;
    const command = tidy(text);
    if (this.state === 'offline' || command.length === 0) return;
    if (this.state === 'thinking' || this.state === 'speaking') this.interrupt();
    this.submit(command, t);
  }

  /** Mónica speaks first, for instance when a background task ends. Never talks over a conversation. */
  announce(text: string, t: number): boolean {
    this.now = t;
    if (!(this.state === 'idle' || this.state === 'followUp')) return false;
    this.effects?.log(`announce: ${text}`);
    this.beginTurn(t);
    this.subtitles = subtitles({ status: 'Mónica' });
    this.enter('thinking', t);
    this.agentChunk(text);
    this.agentFinished('announce', t);
    return true;
  }

  agentFinished(stopReason: string, t: number): void {
    this.now = t;
    if (this.agentDone) return;
    const parsed = this.directives.flush();
    this.show(parsed.cards);
    for (const sentence of this.splitter.feed(parsed.text)) this.queue(sentence);
    this.agentDone = true;
    for (const sentence of this.splitter.flush()) this.queue(sentence);
    // A question on screen and not a word: she has to ask it, and then wait for the answer.
    if (this.sentences.length === 0 && stopReason !== 'cancelled' && needsAnswer(this.subtitles.card)) this.queue('¿Lo hago?');
    this.effects?.log(`agent finished: ${stopReason}, ${this.sentences.length} sentences`);
    if (this.sentences.length === 0 && stopReason !== 'cancelled' && !this.subtitles.card) {
      // OpenClaw ends the turn like this, with nothing to say, when the model fails: out of free quota,
      // an account that no longer works… Silence would look as if Mónica had not heard.
      this.queue('No me ha llegado respuesta. Si usas un modelo gratis, puede que se haya acabado el cupo de hoy.');
    } else if (this.sentences.length === 0) {
      this.enter('idle', t);
    } else if (this.sentencesFinished >= this.sentences.length) {
      this.finishTurn(t);
    }
  }

  agentFailed(message: string, t: number): void {
    this.now = t;
    if (this.agentDone) return;
    this.agentDone = true;
    this.effects?.log(`agent failed: ${message}`);
    this.queue('No he podido completarlo. Inténtalo otra vez.');
  }

  sentenceStarted(t: number): void {
    this.now = t;
    if (!(this.state === 'thinking' || this.state === 'speaking')) return;
    this.sentencesStarted += 1;
    if (this.state === 'thinking') this.enter('speaking', t);
    this.subtitles.her = this.sentences.slice(0, this.sentencesStarted).join(' ');
    this.publish();
  }

  sentenceFinished(t: number): void {
    this.now = t;
    this.sentencesFinished += 1;
    if (
      this.agentDone &&
      this.sentencesFinished >= this.sentences.length &&
      (this.state === 'speaking' || this.state === 'thinking')
    ) {
      this.finishTurn(t);
    }
  }

  // MARK: - Logic

  private evaluateTranscript(segment: TranscriptSegment, t: number): void {
    const heard = this.transcriptBuffer.textSince(this.mark);
    switch (this.state) {
      case 'idle':
        if (this.wake.match(heard) && !isEcho(heard, this.lastSpoken)) {
          this.effects?.log('wake');
          this.startListening(true, this.mark, t);
        } else if (
          segment.isFinal &&
          segment.start >= this.consumedUntil &&
          segment.end > t - 20 &&
          this.wake.match(segment.text) &&
          !isEcho(segment.text, this.lastSpoken)
        ) {
          // The recognizer can confirm a phrase seconds late; still honour it.
          this.effects?.log('late wake');
          this.startListening(true, segment.start - 0.01, t);
        }
        break;
      case 'listening':
        if (intentOf(this.currentCommand()) === 'stop' && !this.transcriptBuffer.hasPendingVolatile) {
          this.enter('idle', t);
        } else {
          this.publish();
        }
        break;
      case 'thinking':
      case 'speaking': {
        // Only the newest phrase counts here: older ones may be her own voice leaking into the mic.
        const latest = segment.text;
        if (!(segment.end > this.mark) || latest.length === 0 || isEcho(latest, this.sentences)) return;
        const intent = intentOf(latest);
        if (intent === 'stop' || intent === 'close') {
          this.effects?.log(`barge-in ${intent}`);
          this.interrupt();
          this.enter('idle', t);
        } else if (this.wake.match(latest)) {
          this.effects?.log('barge-in wake');
          this.interrupt();
          this.startListening(true, segment.start - 0.01, t);
        }
        break;
      }
      case 'followUp': {
        if (words(heard).length === 0 || isEcho(heard, this.lastSpoken)) return;
        const intent = intentOf(heard);
        if (intent === 'stop' || intent === 'close') {
          if (!this.transcriptBuffer.hasPendingVolatile) this.enter('idle', t);
        } else {
          this.effects?.log(`follow-up: ${heard}`);
          this.startListening(false, this.mark, t);
        }
        break;
      }
      case 'offline':
        break;
    }
  }

  private currentCommand(): string {
    const heard = this.transcriptBuffer.textSince(this.mark);
    // Her name is never part of the request, with or without the wake word being required.
    const match = this.wake.match(heard);
    if (match) return tidy(match.command);
    return this.requireWake ? '' : tidy(heard);
  }

  private startListening(requireWake: boolean, mark: number, t: number): void {
    this.requireWake = requireWake;
    this.mark = mark;
    this.lastTextChange = t;
    // A pending "¿lo hago?" stays on screen while the answer is being said.
    const pending = this.state === 'followUp' && needsAnswer(this.subtitles.card) ? this.subtitles.card : null;
    this.subtitles = subtitles({ status: 'Escuchando', card: pending });
    this.enter('listening', t);
  }

  private submit(command: string, t: number): void {
    const intent = intentOf(command);
    if (intent !== 'none') {
      this.effects?.log(`utterance intent ${intent}: ${command}`);
      this.enter('idle', t);
      return;
    }
    this.effects?.log(`prompt: ${command}`);
    this.beginTurn(t);
    this.subtitles = subtitles({ you: command, status: 'Pensando' });
    this.enter('thinking', t);
    this.effects?.sendPrompt(command);
  }

  private beginTurn(t: number): void {
    this.consumedUntil = t;
    this.splitter.reset();
    this.directives.reset();
    this.sentences = [];
    this.sentencesStarted = 0;
    this.sentencesFinished = 0;
    this.agentDone = false;
    this.mark = t;
  }

  private show(cards: Card[]): void {
    const card = cards[cards.length - 1];
    if (!card) return;
    this.effects?.log(`card ${card.kind}: ${card.title}`);
    this.subtitles.card = card;
    this.publish();
  }

  private queue(sentence: string): void {
    this.sentences.push(sentence);
    this.effects?.speak(sentence);
  }

  private finishTurn(t: number): void {
    this.lastSpoken = this.sentences;
    const last = this.sentences[this.sentences.length - 1];
    const asked = last !== undefined && last.trim().endsWith('?');
    this.followUpLength = asked ? this.config.followUpQuestionSeconds : this.config.followUpSeconds;
    if (needsAnswer(this.subtitles.card)) this.followUpLength = this.config.confirmSeconds;
    this.subtitles.flavor = null;
    this.followUpUntil = t + this.followUpLength;
    this.mark = t + 0.3;
    this.subtitles.status = 'Te escucho';
    this.enter('followUp', t);
  }

  private interrupt(): void {
    if (!this.agentDone) {
      this.agentDone = true;
      this.effects?.cancelPrompt();
    }
    this.effects?.stopSpeaking();
    this.lastSpoken = this.sentences;
  }

  private enter(next: VoiceState, t: number): void {
    if (next !== this.state) this.effects?.log(`state ${this.state} -> ${next}`);
    this.state = next;
    this.stateSince = t;
    switch (next) {
      case 'idle':
        this.consumedUntil = Math.max(this.consumedUntil, this.mark);
        this.mark = t;
        this.requireWake = true;
        this.subtitles = subtitles({ status: 'Di «Mónica»' });
        break;
      case 'offline':
        this.subtitles = subtitles({ status: 'Sin conexión · reintentando' });
        break;
      case 'speaking':
        this.subtitles.status = 'Hablando';
        break;
      default:
        break;
    }
    this.publish();
  }

  private publish(): void {
    const shown: Subtitles = { ...this.subtitles };
    let progress = 0;
    if (this.state === 'followUp') {
      const left = Math.max(0, this.followUpUntil - this.now);
      progress = this.followUpLength > 0 ? left / this.followUpLength : 0;
      const waiting = needsAnswer(this.subtitles.card) ? '¿Lo hago?' : 'Te escucho';
      shown.status = `${waiting} · ${Math.ceil(left)} s`;
    }
    if (this.state === 'listening') shown.you = this.currentCommand();
    this.effects?.conversationChanged(this.state, shown, progress);
  }
}

/** Drops stray punctuation tokens the recognizer emits on their own ("qué hora es ."). */
function tidy(text: string): string {
  return text
    .split(' ')
    .filter((token) => Array.from(token).some(isLetterOrNumber))
    .join(' ');
}
