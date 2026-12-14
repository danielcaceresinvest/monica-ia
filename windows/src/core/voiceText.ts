/** Text helpers shared by wake-word matching, intent detection and the echo guard. */

const LETTER_OR_NUMBER = /[\p{L}\p{N}]/u;
const MARKS = /\p{M}/gu;

export function isLetterOrNumber(ch: string): boolean {
  return LETTER_OR_NUMBER.test(ch);
}

export function hasLetterOrNumber(text: string): boolean {
  return LETTER_OR_NUMBER.test(text);
}

/** Lowercased, accent-free, with every run of non-alphanumerics collapsed to one space. */
export function normalize(text: string): string {
  // NFD splits "ó" into "o" + combining mark and "ñ" into "n" + tilde; dropping the marks folds them.
  const folded = text.normalize('NFD').replace(MARKS, '').toLowerCase();
  let out = '';
  let lastWasSpace = true;
  for (const ch of folded) {
    if (LETTER_OR_NUMBER.test(ch)) {
      out += ch;
      lastWasSpace = false;
    } else if (!lastWasSpace) {
      out += ' ';
      lastWasSpace = true;
    }
  }
  return out.trim();
}

export function words(text: string): string[] {
  const n = normalize(text);
  return n ? n.split(' ') : [];
}

export interface WakeMatch {
  /** What was said after the wake word, with the original casing and punctuation. */
  command: string;
}

const LEADING = new Set([...',.;:-—…']);

export class WakeDetector {
  private readonly phrases: string[][];

  constructor(wakeWords: string[] = ['oye monica', 'monica']) {
    this.phrases = wakeWords
      .map((w) => words(w))
      .filter((p) => p.length > 0)
      .sort((a, b) => b.length - a.length);
  }

  /** Finds the last wake word in `text` and returns what follows it. */
  match(text: string): WakeMatch | null {
    const tokens = text.split(/\s+/).filter((t) => t.length > 0);
    const normalized = tokens.map(normalize);
    let bestEnd: number | null = null;
    for (const phrase of this.phrases) {
      if (normalized.length < phrase.length) continue;
      for (let start = 0; start <= normalized.length - phrase.length; start++) {
        let same = true;
        for (let k = 0; k < phrase.length; k++) {
          if (normalized[start + k] !== phrase[k]) {
            same = false;
            break;
          }
        }
        if (!same) continue;
        const end = start + phrase.length;
        if (bestEnd === null || end > bestEnd) bestEnd = end;
      }
    }
    if (bestEnd === null) return null;
    const rest = tokens.slice(bestEnd).join(' ');
    const chars = Array.from(rest);
    let i = 0;
    while (i < chars.length && (LEADING.has(chars[i]) || /\s/.test(chars[i]))) i++;
    return { command: chars.slice(i).join('') };
  }
}

export type UtteranceIntent = 'stop' | 'close' | 'none';

const STOP_PHRASES = new Set([
  'para', 'parate', 'para ya', 'calla', 'callate', 'cancela', 'cancelalo', 'stop', 'basta', 'silencio', 'vale para', 'espera',
]);

const CLOSE_PHRASES = new Set([
  'gracias', 'muchas gracias', 'vale gracias', 'gracias eso es todo', 'eso es todo', 'nada mas', 'nada mas gracias',
  'hasta luego', 'adios', 'ya esta', 'ya esta gracias', 'perfecto gracias',
]);

/** Only whole short utterances count, so "para mañana" or "gracias a ti por…" are not commands. */
export function intentOf(utterance: string): UtteranceIntent {
  const w = words(utterance);
  if (w[0] === 'oye') w.shift();
  if (w[0] === 'monica') w.shift();
  if (w[w.length - 1] === 'monica') w.pop();
  const phrase = w.join(' ');
  if (STOP_PHRASES.has(phrase)) return 'stop';
  if (CLOSE_PHRASES.has(phrase)) return 'close';
  return 'none';
}

/** True when most words of `heard` appear in what Mónica just said: the mic picked up her own voice. */
export function isEcho(heard: string, spoken: string[]): boolean {
  const heardWords = words(heard);
  if (heardWords.length < 2) return false;
  const spokenWords = new Set(spoken.flatMap(words));
  if (spokenWords.size === 0) return false;
  const hits = heardWords.filter((w) => spokenWords.has(w)).length;
  return hits / heardWords.length >= 0.6;
}
