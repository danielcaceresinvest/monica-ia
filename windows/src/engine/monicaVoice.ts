// Mónica's own voice: a blend of the Supertonic 3 voices that belongs to nobody. The same numbers are in
// the Mac app (Resources/monica-voice.swift), so she sounds the same everywhere.
import fs from 'node:fs';
import path from 'node:path';

/** How much of each Supertonic voice goes into hers. */
export const RECIPE: { voice: number; weight: number }[] = [
  { voice: 0, weight: 0.5 },
  { voice: 4, weight: 0.3 },
  { voice: 1, weight: 0.2 },
];

const HEADER = 48;

/** voice.bin: six int64 (voices, 50, 256, voices, 8, 16), then every voice's first block and every voice's second, in float32. */
export function blendedVoice(original: Buffer, recipe = RECIPE): Buffer {
  if (original.length < HEADER) throw new Error('unexpected voice.bin');
  const dims = Array.from({ length: 6 }, (_, i) => Number(original.readBigInt64LE(i * 8)));
  const voices = dims[0];
  const first = dims[1] * dims[2];
  const second = dims[4] * dims[5];
  if (dims[3] !== voices || original.length !== HEADER + 4 * voices * (first + second) || recipe.some((r) => r.voice >= voices)) throw new Error('unexpected voice.bin');
  const value = (index: number) => original.readFloatLE(HEADER + index * 4);
  const out = Buffer.alloc(HEADER + 4 * (first + second));
  [1, dims[1], dims[2], 1, dims[4], dims[5]].forEach((size, i) => out.writeBigInt64LE(BigInt(size), i * 8));
  for (let i = 0; i < first + second; i++) {
    const at = (voice: number) => (i < first ? voice * first + i : voices * first + voice * second + (i - first));
    out.writeFloatLE(recipe.reduce((sum, r) => sum + r.weight * value(at(r.voice)), 0), HEADER + i * 4);
  }
  return out;
}

/** Writes her voice next to the model it comes from and says where. */
export function writeVoice(dir: string): string {
  const file = path.join(dir, 'monica.bin');
  fs.writeFileSync(file, blendedVoice(fs.readFileSync(path.join(dir, 'voice.bin'))));
  return file;
}

/** sherpa-onnx's configuration for a Supertonic 3 folder. */
export function supertonicConfig(dir: string, voiceStyle: string, threads = 2) {
  return {
    model: {
      supertonic: {
        durationPredictor: `${dir}/duration_predictor.int8.onnx`,
        textEncoder: `${dir}/text_encoder.int8.onnx`,
        vectorEstimator: `${dir}/vector_estimator.int8.onnx`,
        vocoder: `${dir}/vocoder.int8.onnx`,
        ttsJson: `${dir}/tts.json`,
        unicodeIndexer: `${dir}/unicode_indexer.bin`,
        voiceStyle,
      },
      numThreads: threads,
      provider: 'cpu',
      debug: 0,
    },
    maxNumSentences: 1,
  };
}
