import { describe, expect, it } from 'vitest';
import { WordTrack } from '../../src/core/wordTrack';

const starts = (t: WordTrack) => t.words.map((w) => +w.start.toFixed(3));

describe('word track', () => {
  it('lights your words as they are heard, and a corrected one does not light again', () => {
    const track = new WordTrack('heard');
    track.update('qué tiempo', 10);
    expect(starts(track)).toEqual([10, 10.045]);
    track.update('¿qué tiempo hace', 11);
    expect(track.words.map((w) => w.text)).toEqual(['¿qué', 'tiempo', 'hace']);
    expect(starts(track)).toEqual([10, 10.045, 11]);
    track.update('¿qué', 12);
    expect(starts(track)).toEqual([10]);
  });

  it('lights her words one after another, with a breath at the commas', () => {
    const track = new WordTrack('spoken');
    track.update('En Sevilla, sol.', 0);
    const [a, b, c] = track.words.map((w) => w.start);
    expect(a).toBe(0);
    expect(b).toBeCloseTo(3 / 15);
    expect(c - b).toBeCloseTo(9 / 15 + 0.16);
  });

  it('gives a figure the time it takes to say', () => {
    const track = new WordTrack('spoken');
    track.update('Son las 17:30 ya.', 0);
    const [, , c, d] = track.words.map((w) => w.start);
    expect(d - c).toBeCloseTo('diecisiete treinta '.length / 15);
  });

  it('catches up when the next sentence begins or she stops', () => {
    const track = new WordTrack('spoken');
    track.update('Una frase bastante larga.', 0);
    track.update('Una frase bastante larga. Y otra más.', 0.5);
    expect(Math.max(...starts(track).slice(0, 4))).toBeLessThanOrEqual(0.5);
    expect(track.words[4].start).toBe(0.5);
    expect(track.words[6].start).toBeGreaterThan(0.5);
    track.finish(0.6);
    expect(Math.max(...starts(track))).toBeLessThanOrEqual(0.6);
  });

  it('starts over with another answer', () => {
    const track = new WordTrack('spoken');
    track.update('Hola, Ana.', 0);
    track.update('Son las tres.', 5);
    expect(track.words[0]).toEqual({ text: 'Son', start: 5 });
    track.update('', 6);
    expect(track.words).toEqual([]);
  });
});
