import { describe, expect, it } from 'vitest';
import { PersonaPrompt, accented, personaNow } from '../../src/core/persona';

describe('persona', () => {
  it('leaves the question alone while she is herself', () => {
    expect(new PersonaPrompt().wrap('¿Qué hora es?', 'normal')).toBe('¿Qué hora es?');
  });

  it('tells her how to talk with each question, and once to stop', () => {
    const prompt = new PersonaPrompt();
    for (let i = 0; i < 2; i++) {
      const text = prompt.wrap('¿Qué hora es?', 'paisa');
      expect(text).toMatch(/Medellín/);
      expect(text.endsWith('\n\n¿Qué hora es?')).toBe(true);
    }
    expect(prompt.wrap('¿Y mañana?', 'normal')).toMatch(/tono normal[^]*¿Y mañana\?$/);
    expect(prompt.wrap('Gracias.', 'normal')).toBe('Gracias.');
  });

  it('is herself in front of other people', () => {
    expect(personaNow('paisa', true)).toBe('normal');
    const prompt = new PersonaPrompt();
    for (let i = 0; i < 2; i++) expect(prompt.wrap('Hola.', 'paisa', true)).toMatch(/sin coqueteo/);
  });

  it('spells the accent', () => {
    expect(accented('El corazón hace cosas en la piscina, Cecilia.', 'paisa')).toBe('El corasón hase cosas en la pisina, Sesilia.');
    expect(accented('Una pizza, una acción y mucho calor.', 'paisa')).toBe('Una pitsa, una acsión y mucho calor.');
    expect(accented('El corazón.', 'normal')).toBe('El corazón.');
  });
});
