import { hasLetterOrNumber } from './voiceText';

/** One recognizer result on the app clock (seconds). */
export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
  isFinal: boolean;
}

/** Finalized phrases plus the one volatile phrase still being recognized. */
export class TranscriptBuffer {
  finals: TranscriptSegment[] = [];
  volatile: TranscriptSegment | null = null;

  apply(segment: TranscriptSegment): void {
    if (segment.isFinal) {
      this.finals.push(segment);
      if (this.volatile && this.volatile.start < segment.end) this.volatile = null;
    } else {
      this.volatile = segment;
    }
  }

  /** Text of every phrase that still had speech after `mark`. */
  textSince(mark: number): string {
    const parts = this.finals.filter((s) => s.end > mark + 0.05).map((s) => s.text);
    if (this.volatile && this.volatile.end > mark + 0.05) parts.push(this.volatile.text);
    return parts
      .map((p) => p.trim())
      .filter((p) => p.length > 0)
      .join(' ');
  }

  /** A lone "." or an empty result is not pending speech. */
  get hasPendingVolatile(): boolean {
    return this.volatile ? hasLetterOrNumber(this.volatile.text) : false;
  }

  prune(before: number): void {
    this.finals = this.finals.filter((s) => s.end >= before);
  }
}

/** Energy-based voice activity with an adaptive noise floor. */
export class VoiceActivity {
  noiseFloor = -55;
  lastSpeechTime = -1_000;
  isSpeaking = false;

  feed(db: number, time: number): void {
    if (db < this.noiseFloor) {
      this.noiseFloor += (db - this.noiseFloor) * 0.2;
    } else {
      this.noiseFloor += (db - this.noiseFloor) * 0.002;
    }
    this.noiseFloor = Math.min(Math.max(this.noiseFloor, -80), -30);
    const threshold = this.noiseFloor + (this.isSpeaking ? 6 : 10);
    if (db > threshold) {
      this.isSpeaking = true;
      this.lastSpeechTime = time;
    } else if (time - this.lastSpeechTime > 0.3) {
      this.isSpeaking = false;
    }
  }

  silence(time: number): number {
    return time - this.lastSpeechTime;
  }
}
