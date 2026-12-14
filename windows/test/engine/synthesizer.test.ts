import { describe, expect, it, vi } from 'vitest';
import { type OfflineTtsLike, SentenceSynthesizer, type SpeechPCM } from '../../src/engine/synthesizer';

function fakeTts(fail = false) {
  const texts: string[] = [];
  const tts: OfflineTtsLike = {
    sampleRate: 22050,
    numSpeakers: 2,
    async generateAsync({ text, enableExternalBuffer }) {
      expect(enableExternalBuffer).toBe(false);
      texts.push(text);
      await new Promise((r) => setTimeout(r, 5));
      if (fail) throw new Error('boom');
      return { samples: new Float32Array(text.length * 10), sampleRate: 22050 };
    },
  };
  return { tts, texts };
}

// Waits for the synthesizer's output instead of a fixed time, which a busy machine can overrun.
const until = (check: () => void) => vi.waitFor(check, { timeout: 5000, interval: 5 });

describe('sentence synthesizer', () => {
  it('makes audio for each sentence in order', async () => {
    const { tts, texts } = fakeTts();
    const out: SpeechPCM[] = [];
    const s = new SentenceSynthesizer(tts, 1, 1, (p) => out.push(p), () => {});
    s.speak({ id: 1, gen: 0, text: 'Hola.' });
    s.speak({ id: 2, gen: 0, text: 'Adiós, amigo.' });
    await until(() => expect(out).toHaveLength(2));
    expect(texts).toEqual(['Hola.', 'Adiós, amigo.']);
    expect(out.map((p) => [p.id, p.samples.length])).toEqual([
      [1, 50],
      [2, 130],
    ]);
  });

  it('drops queued sentences on stop and silences the one in progress', async () => {
    const { tts, texts } = fakeTts();
    const out: SpeechPCM[] = [];
    const s = new SentenceSynthesizer(tts, 1, 1, (p) => out.push(p), () => {});
    s.speak({ id: 1, gen: 0, text: 'Primera.' });
    s.speak({ id: 2, gen: 0, text: 'Segunda.' });
    s.stop(1);
    s.speak({ id: 3, gen: 0, text: 'Vieja.' });
    s.speak({ id: 4, gen: 1, text: 'Nueva.' });
    await until(() => expect(out).toHaveLength(2));
    expect(texts).toEqual(['Primera.', 'Nueva.']);
    expect(out.map((p) => [p.id, p.samples.length])).toEqual([
      [1, 0],
      [4, 60],
    ]);
  });

  it('still ends a sentence when synthesis fails', async () => {
    const { tts } = fakeTts(true);
    const out: SpeechPCM[] = [];
    const logs: string[] = [];
    const s = new SentenceSynthesizer(tts, 1, 1, (p) => out.push(p), (m) => logs.push(m));
    s.speak({ id: 1, gen: 0, text: 'Hola.' });
    await until(() => expect(out).toHaveLength(1));
    expect(out[0].samples.length).toBe(0);
    expect(logs[0]).toMatch(/tts failed/);
  });
});
