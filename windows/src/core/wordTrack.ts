// When each word on screen comes in: yours as they are heard, hers at the pace she says them.
import { spokenText } from './spokenText';

export interface TimedWord {
  text: string;
  /** Seconds, on the caller's clock. */
  start: number;
}

/** About how fast the voices speak, spaces included. */
const CHARS_PER_SECOND = 15;
/** Words that arrive together still come in one after another. */
const HEARD_STAGGER = 0.045;

/** "17:30" takes as long to say as "diecisiete treinta". */
const spokenLength = (word: string) => (/\d/.test(word) ? spokenText(word).length : word.length);

function pauseAfter(word: string): number {
  if (/[.?!…]["»)]*$/.test(word)) return 0.32;
  return /[,;:]["»)]*$/.test(word) ? 0.16 : 0;
}

/**
 * `heard` text grows and changes while you speak: a corrected word keeps its time, so only new ones
 * come in. `spoken` text grows by whole sentences, each one as she starts to say it.
 */
export class WordTrack {
  words: TimedWord[] = [];

  constructor(private readonly kind: 'heard' | 'spoken') {}

  update(text: string, now: number): void {
    const next = text.split(/\s+/).filter(Boolean);
    const follows = this.kind === 'heard' || this.words.every((w, i) => w.text === next[i]);
    const kept = follows ? this.words.slice(0, next.length) : [];
    // A new sentence began, so she has finished the one before, whatever the estimate said.
    if (this.kind === 'spoken' && next.length > kept.length) for (const w of kept) w.start = Math.min(w.start, now);
    let at = this.kind === 'heard' ? Math.max(now, (kept.at(-1)?.start ?? 0) + HEARD_STAGGER) : now;
    this.words = next.map((word, i) => {
      if (kept[i]) return { text: word, start: kept[i].start };
      const start = at;
      at += this.kind === 'heard' ? HEARD_STAGGER : (spokenLength(word) + 1) / CHARS_PER_SECOND + pauseAfter(word);
      return { text: word, start };
    });
  }

  /** She stopped speaking: nothing is left waiting. */
  finish(now: number): void {
    for (const w of this.words) w.start = Math.min(w.start, now);
  }
}
