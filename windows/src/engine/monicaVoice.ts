// Mónica's own voice: a blend of the Supertonic 3 voices that belongs to nobody. The same numbers are in
// the Mac app (Resources/monica-voice.swift), so she sounds the same everywhere.
import fs from 'node:fs';
import path from 'node:path';
import { PERSONAS, type Persona } from '../core/persona';

export type Recipe = { voice: number; weight: number }[];

/** How much of each Supertonic voice goes into hers, for each way she talks. «La paisa» is lower and breathier. */
export const RECIPES: Record<Persona, Recipe> = {
  normal: [
    { voice: 0, weight: 0.5 },
    { voice: 4, weight: 0.3 },
    { voice: 1, weight: 0.2 },
  ],
  paisa: [
    { voice: 4, weight: 0.8 },
    { voice: 1, weight: 0.2 },
  ],
};

const HEADER = 48;

/** voice.bin: six int64 (voices, 50, 256, voices, 8, 16), then every voice's first block and every voice's second, in float32. */
export function blendedVoices(original: Buffer, recipes: Recipe[]): Buffer {
  if (original.length < HEADER) throw new Error('unexpected voice.bin');
  const dims = Array.from({ length: 6 }, (_, i) => Number(original.readBigInt64LE(i * 8)));
  const voices = dims[0];
  const first = dims[1] * dims[2];
  const second = dims[4] * dims[5];
  if (dims[3] !== voices || original.length !== HEADER + 4 * voices * (first + second) || recipes.flat().some((r) => r.voice >= voices)) throw new Error('unexpected voice.bin');
  const value = (index: number) => original.readFloatLE(HEADER + index * 4);
  const count = recipes.length;
  const out = Buffer.alloc(HEADER + 4 * count * (first + second));
  [count, dims[1], dims[2], count, dims[4], dims[5]].forEach((size, i) => out.writeBigInt64LE(BigInt(size), i * 8));
  /** Where a value of a voice is, in a file with `total` voices. */
  const at = (i: number, voice: number, total: number) => (i < first ? voice * first + i : total * first + voice * second + (i - first));
  recipes.forEach((recipe, v) => {
    for (let i = 0; i < first + second; i++) {
      out.writeFloatLE(recipe.reduce((sum, r) => sum + r.weight * value(at(i, r.voice, voices)), 0), HEADER + at(i, v, count) * 4);
    }
  });
  return out;
}

/** Writes her voices next to the model they come from and says where. */
export function writeVoice(dir: string): string {
  const file = path.join(dir, 'monica.bin');
  fs.writeFileSync(file, blendedVoices(fs.readFileSync(path.join(dir, 'voice.bin')), PERSONAS.map((p) => RECIPES[p])));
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
