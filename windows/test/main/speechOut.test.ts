import { describe, expect, it } from 'vitest';
import type { SpeakJob, SpeechPCM } from '../../src/engine/synthesizer';
import { SpeechOut } from '../../src/main/speechOut';

function rig() {
  const jobs: SpeakJob[] = [];
  const played: SpeechPCM[] = [];
  const stops: number[] = [];
  const events: string[] = [];
  const speech = new SpeechOut(
    { speak: (j) => jobs.push(j), stop: (g) => stops.push(g) },
    { play: (p) => played.push(p), stop: (g) => stops.push(g) },
  );
  speech.onSentenceStarted = () => events.push('start');
  speech.onSentenceFinished = () => events.push('end');
  const pcm = (job: SpeakJob, n = 100): SpeechPCM => ({ id: job.id, gen: job.gen, sampleRate: 22050, samples: new Float32Array(n) });
  return { speech, jobs, played, stops, events, pcm };
}

describe('speech out', () => {
  it('plays sentences in order and reports start and end', () => {
    const r = rig();
    r.speech.speak('Hola.');
    r.speech.speak('¿Qué tal?');
    r.speech.handlePCM(r.pcm(r.jobs[0]));
    r.speech.handlePCM(r.pcm(r.jobs[1]));
    expect(r.played.map((p) => p.id)).toEqual([1, 2]);
    r.speech.playerStarted(1, 0);
    r.speech.playerFinished(1, 0);
    r.speech.playerStarted(2, 0);
    r.speech.playerFinished(2, 0);
    expect(r.events).toEqual(['start', 'end', 'start', 'end']);
  });

  it('drops audio and reports nothing after a stop', () => {
    const r = rig();
    r.speech.speak('Una frase larga.');
    r.speech.stop();
    r.speech.handlePCM(r.pcm(r.jobs[0]));
    r.speech.playerStarted(1, 0);
    r.speech.playerFinished(1, 0);
    expect(r.played).toEqual([]);
    expect(r.events).toEqual([]);
    expect(r.stops).toEqual([1, 1]);
    r.speech.speak('Otra.');
    expect(r.jobs[1].gen).toBe(1);
  });

  it('closes skipped sentences when a later one ends', () => {
    const r = rig();
    r.speech.speak('Uno.');
    r.speech.speak('Dos.');
    r.speech.playerFinished(2, 0);
    expect(r.events).toEqual(['start', 'end', 'start', 'end']);
  });

  it('finishes what was pending when the engine is lost', () => {
    const r = rig();
    r.speech.speak('Uno.');
    r.speech.speak('Dos.');
    r.speech.playerStarted(1, 0);
    r.speech.lost();
    expect(r.events).toEqual(['start', 'end', 'end']);
  });
});
