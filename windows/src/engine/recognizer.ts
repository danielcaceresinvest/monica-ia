import type { TranscriptSegment } from '../core';

export const ASR_SAMPLE_RATE = 16_000;

/** The parts of sherpa-onnx's OnlineRecognizer this file uses. */
export interface OnlineRecognizerLike {
  createStream(): OnlineStreamLike;
  isReady(stream: OnlineStreamLike): boolean;
  decode(stream: OnlineStreamLike): void;
  getResult(stream: OnlineStreamLike): { text: string; timestamps?: number[] };
  isEndpoint(stream: OnlineStreamLike): boolean;
  reset(stream: OnlineStreamLike): void;
}

export interface OnlineStreamLike {
  acceptWaveform(wave: { samples: Float32Array; sampleRate: number }): void;
}

/** Streaming zipformer config for a transducer model folder (encoder/decoder/joiner/tokens). */
export function recognizerConfig(dir: string, threads = 2) {
  return {
    featConfig: { sampleRate: ASR_SAMPLE_RATE, featureDim: 80 },
    modelConfig: {
      transducer: { encoder: `${dir}/encoder.onnx`, decoder: `${dir}/decoder.onnx`, joiner: `${dir}/joiner.onnx` },
      tokens: `${dir}/tokens.txt`,
      numThreads: threads,
      provider: 'cpu',
      debug: 0,
    },
    decodingMethod: 'greedy_search',
    enableEndpoint: true,
    // No speech for 2.4 s, or 0.8 s of silence after speech, or 20 s of talking closes a phrase.
    rule1MinTrailingSilence: 2.4,
    rule2MinTrailingSilence: 0.8,
    rule3MinUtteranceLength: 20,
  };
}

/** How long the last token lasts, roughly; timestamps mark where tokens start. */
const TOKEN_TAIL = 0.25;

/**
 * Feeds 16 kHz mono audio to a streaming recognizer and reports phrases on the app clock, like
 * Apple's SpeechAnalyzer: a volatile result whenever the text changes, a final one at each endpoint.
 */
export class StreamingTranscriber {
  private stream: OnlineStreamLike;
  private fed = 0;
  /** Seconds of stream time where the current phrase started (the stream restarts its timestamps at each reset). */
  private phraseOffset = 0;
  private lastText = '';
  /** App-clock time of stream sample 0, smoothed: audio and system clocks drift apart slowly. */
  private anchor: number | null = null;

  constructor(private readonly recognizer: OnlineRecognizerLike) {
    this.stream = recognizer.createStream();
  }

  /** `endClock` is the app-clock time of the last sample in `samples`. */
  feed(samples: Float32Array, endClock: number): TranscriptSegment[] {
    this.fed += samples.length;
    const streamEnd = this.fed / ASR_SAMPLE_RATE;
    const anchor = endClock - streamEnd;
    this.anchor = this.anchor === null ? anchor : this.anchor + (anchor - this.anchor) * 0.01;

    this.stream.acceptWaveform({ samples, sampleRate: ASR_SAMPLE_RATE });
    while (this.recognizer.isReady(this.stream)) this.recognizer.decode(this.stream);

    const out: TranscriptSegment[] = [];
    const result = this.recognizer.getResult(this.stream);
    const text = result.text.trim();
    if (text !== this.lastText) {
      this.lastText = text;
      if (text) out.push(this.segment(text, result.timestamps, streamEnd, false));
    }
    if (this.recognizer.isEndpoint(this.stream)) {
      if (text) out.push(this.segment(text, result.timestamps, streamEnd, true));
      this.recognizer.reset(this.stream);
      this.phraseOffset = streamEnd;
      this.lastText = '';
    }
    return out;
  }

  private segment(text: string, timestamps: number[] | undefined, streamEnd: number, isFinal: boolean): TranscriptSegment {
    const anchor = this.anchor ?? 0;
    const first = timestamps && timestamps.length > 0 ? timestamps[0] : 0;
    const last = timestamps && timestamps.length > 0 ? timestamps[timestamps.length - 1] + TOKEN_TAIL : streamEnd - this.phraseOffset;
    const start = this.phraseOffset + first;
    const end = Math.min(streamEnd, Math.max(start, this.phraseOffset + last));
    return { start: anchor + start, end: anchor + end, text, isFinal };
  }
}
