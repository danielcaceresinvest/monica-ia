import { hasLetterOrNumber } from './voiceText';

const FENCE = '```';
const BOUNDARY = new Set([...'.!?…;:']);
const JOINERS = new Set([...'.!?…;:,']);

const LINK = /\[([^\]]*)\]\([^)]*\)/g;
const URL = /https?:\/\/\S+/g;
const BULLET = /^\s*(?:[-*•>]+|\d+[.)])\s+/;
const HEADING = /^\s*#{1,6}\s*/;
const EMOJI_PRESENTATION = /\p{Emoji_Presentation}/u;
const EMOJI = /\p{Emoji}/u;

/** Turns a streamed markdown reply into clean sentences that can be spoken one by one. */
export class SentenceSplitter {
  static readonly codeNotice = 'Te lo dejo en pantalla.';

  private buffer = '';
  private inCodeFence = false;
  private announcedCode = false;
  minLength = 14;
  softLimit = 200;

  reset(): void {
    this.buffer = '';
    this.inCodeFence = false;
    this.announcedCode = false;
  }

  feed(chunk: string): string[] {
    this.buffer += chunk;
    return this.drain(false);
  }

  flush(): string[] {
    return this.drain(true);
  }

  private drain(final: boolean): string[] {
    let out: string[] = [];
    for (;;) {
      if (this.inCodeFence) {
        const close = this.buffer.indexOf(FENCE);
        if (close < 0) {
          // Keep a possible half of the closing fence.
          this.buffer = final ? '' : Array.from(this.buffer).slice(-2).join('');
          break;
        }
        this.buffer = this.buffer.slice(close + FENCE.length);
        this.inCodeFence = false;
        continue;
      }
      const open = this.buffer.indexOf(FENCE);
      if (open >= 0) {
        out = out.concat(SentenceSplitter.split(this.buffer.slice(0, open), true, this.minLength, this.softLimit).sentences);
        if (!this.announcedCode) {
          out.push(SentenceSplitter.codeNotice);
          this.announcedCode = true;
        }
        this.buffer = this.buffer.slice(open + FENCE.length);
        this.inCodeFence = true;
        continue;
      }
      break;
    }
    const result = SentenceSplitter.split(this.buffer, final, this.minLength, this.softLimit);
    this.buffer = result.rest;
    return out.concat(result.sentences).map(SentenceSplitter.clean).filter((s) => s.length > 0);
  }

  static split(text: string, final: boolean, minLength: number, softLimit: number): { sentences: string[]; rest: string } {
    const sentences: string[] = [];
    const chars = Array.from(text);
    let start = 0;
    for (let i = 0; i < chars.length; i++) {
      const c = chars[i];
      let boundary = false;
      if (c === '\n') {
        boundary = true;
      } else if (BOUNDARY.has(c)) {
        boundary = i + 1 < chars.length ? /\s/.test(chars[i + 1]) : final;
      }
      if (boundary) {
        const candidate = chars.slice(start, i + 1).join('');
        const cleaned = SentenceSplitter.clean(candidate);
        if (Array.from(cleaned).length >= minLength || (c === '\n' && cleaned.length === 0)) {
          sentences.push(candidate);
          start = i + 1;
        }
      }
    }
    let rest = start < chars.length ? chars.slice(start).join('') : '';
    if (!final && Array.from(rest).length > softLimit) {
      const comma = rest.lastIndexOf(', ');
      if (comma >= 0) {
        sentences.push(rest.slice(0, comma) + ',');
        rest = rest.slice(comma + 2);
      }
    }
    if (final && SentenceSplitter.clean(rest).length > 0) {
      sentences.push(rest);
      rest = '';
    }
    return { sentences, rest };
  }

  /** Markdown and URLs are for the screen; the voice gets plain words. */
  static clean(sentence: string): string {
    const lines = sentence.split('\n').map(cleanLine).filter((l) => l.length > 0);
    let s = '';
    for (const line of lines) {
      if (s.length === 0) {
        s = line;
      } else {
        const last = Array.from(s).pop() ?? '';
        s += JOINERS.has(last) ? ' ' + line : ', ' + line;
      }
    }
    while (s.includes('  ')) s = s.replaceAll('  ', ' ');
    s = s.replace(/^[ \t]+|[ \t]+$/g, '');
    return hasLetterOrNumber(s) ? s : '';
  }
}

function cleanLine(line: string): string {
  let s = line;
  s = s.replace(LINK, '$1');
  s = s.replace(URL, '');
  s = s.replace(HEADING, '');
  s = s.replace(BULLET, '');
  for (const token of ['**', '__', '`', '*', '|']) s = s.replaceAll(token, '');
  s = Array.from(s)
    .filter((ch) => !(EMOJI_PRESENTATION.test(ch) || (EMOJI.test(ch) && (ch.codePointAt(0) ?? 0) > 0x2000)))
    .join('');
  return s.replace(/^[ \t]+|[ \t]+$/g, '');
}
