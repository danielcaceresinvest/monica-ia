import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TranscriptSegment } from '../../src/core';
import { ASR_SAMPLE_RATE, StreamingTranscriber, recognizerConfig } from '../../src/engine/recognizer';

const require = createRequire(import.meta.url);
const models = process.env.VOLM_MODELS_DIR ?? path.resolve(__dirname, '../../models');
const kroko = path.join(models, 'sherpa-onnx-streaming-zipformer-es-kroko-2025-08-06');
const fixture = path.resolve(__dirname, '../fixtures/monica-tiempo-sevilla.wav');

// Needs the Kroko model on disk (npm run models); skipped otherwise.
describe.skipIf(!fs.existsSync(path.join(kroko, 'encoder.onnx')))('streaming recognizer (Kroko)', () => {
  it('hears the wake word and the request, on the app clock', () => {
    const sherpa = require('sherpa-onnx-node');
    const transcriber = new StreamingTranscriber(new sherpa.OnlineRecognizer(recognizerConfig(kroko)));
    const wave = sherpa.readWave(fixture) as { samples: Float32Array; sampleRate: number };
    expect(wave.sampleRate).toBe(ASR_SAMPLE_RATE);
    const audio = new Float32Array(wave.samples.length + ASR_SAMPLE_RATE * 2);
    audio.set(wave.samples);
    const clockStart = 1000;
    const segments: TranscriptSegment[] = [];
    for (let i = 0; i < audio.length; i += 512) {
      const chunk = audio.subarray(i, i + 512);
      segments.push(...transcriber.feed(chunk, clockStart + (i + chunk.length) / ASR_SAMPLE_RATE));
    }
    const final = segments.find((s) => s.isFinal);
    expect(final?.text).toBe('Mónica, ¿qué tiempo hace en Sevilla?');
    expect(segments.filter((s) => !s.isFinal).length).toBeGreaterThan(0);
    // Speech starts about 0.15 s into the file and lasts about 2.5 s.
    expect(final!.start).toBeGreaterThan(clockStart);
    expect(final!.start).toBeLessThan(clockStart + 0.5);
    expect(final!.end).toBeGreaterThan(clockStart + 2);
    expect(final!.end).toBeLessThan(clockStart + 3.2);
    // Loading the 155 MB model takes about 2 s, but well over 5 s on a busy machine.
  }, 60_000);
});
