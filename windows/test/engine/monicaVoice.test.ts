import { describe, expect, it } from 'vitest';
import { RECIPES, blendedVoices } from '../../src/engine/monicaVoice';

/** Three voices with a first block of 2×2 and a second of 1×2, every value different. */
function voices(): Buffer {
  const b = Buffer.alloc(48 + 4 * 3 * 6);
  [3, 2, 2, 3, 1, 2].forEach((n, i) => b.writeBigInt64LE(BigInt(n), i * 8));
  for (let i = 0; i < 18; i++) b.writeFloatLE(i, 48 + i * 4);
  return b;
}

describe("Mónica's voice", () => {
  it('mixes both blocks of each voice by its weight', () => {
    const out = blendedVoices(voices(), [
      [
        { voice: 0, weight: 0.75 },
        { voice: 2, weight: 0.25 },
      ],
      [{ voice: 1, weight: 1 }],
    ]);
    expect(Array.from({ length: 6 }, (_, i) => Number(out.readBigInt64LE(i * 8)))).toEqual([2, 2, 2, 2, 1, 2]);
    // First block: voice 0 is 0…3, voice 1 is 4…7 and voice 2 is 8…11. Second: 12 and 13, 14 and 15, 16 and 17.
    expect(Array.from({ length: 12 }, (_, i) => out.readFloatLE(48 + i * 4))).toEqual([2, 3, 4, 5, 4, 5, 6, 7, 13, 14, 14, 15]);
    expect(out.length).toBe(48 + 48);
  });

  it('has recipes that add up to one voice each', () => {
    for (const recipe of Object.values(RECIPES)) expect(recipe.reduce((sum, r) => sum + r.weight, 0)).toBeCloseTo(1);
  });

  it('refuses a file it does not understand', () => {
    expect(() => blendedVoices(voices().subarray(0, 60), [])).toThrow(/voice\.bin/);
    expect(() => blendedVoices(voices(), [[{ voice: 7, weight: 1 }]])).toThrow(/voice\.bin/);
  });
});
