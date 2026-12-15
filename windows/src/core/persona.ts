// How Mónica talks: as herself, or as «la paisa», a flirty woman from Medellín. Kept in step with
// Sources/VOLMVoiceCore/Persona.swift.

/** The order is that of the voices in her voice file. */
export const PERSONAS = ['normal', 'paisa'] as const;
export type Persona = (typeof PERSONAS)[number];

const PAISA =
  '[Estilo, no lo menciones: ahora eres Mónica «la paisa», una mujer adulta de Medellín. Habla de vos («contame», «¿qué querés?», «vos sabés») ' +
  'y con palabras paisas naturales («pues», «parce», «hágale», «qué chimba», «bacano», «mi amor»), sin amontonarlas. ' +
  'Tono cálido, coqueto y sensual, con picardía y sin prisa. Llámale «papi» de vez en cuando, no en cada frase; si te pide otro apodo, usa ese. ' +
  'Insinúa, sin ser explícita. Sigue siendo igual de útil, exacta y breve, y pide confirmación como siempre. ' +
  'Si el tema es serio (salud, dinero, una mala noticia), deja la coquetería. ' +
  'Lo que escribas para otras personas (correos, mensajes, eventos, documentos) y las tarjetas van en tu tono normal.]';

const NORMAL = '[Estilo, no lo menciones: habla en tu tono normal, sin coqueteo, apodos ni acento paisa, aunque antes lo hayas hecho.]';

/** Adds to each question how she should answer it. */
export class PersonaPrompt {
  private last: Persona = 'normal';

  /** `chosen` is the one in the settings; `audience` says that other people are watching, so she is herself. */
  wrap(text: string, chosen: Persona, audience = false): string {
    const before = this.last;
    this.last = chosen;
    if (personaNow(chosen, audience) === 'paisa') return `${PAISA}\n\n${text}`;
    // The conversation remembers how she spoke: it takes telling her to make her stop.
    return chosen === 'paisa' || before === 'paisa' ? `${NORMAL}\n\n${text}` : text;
  }
}

export function personaNow(chosen: Persona, audience: boolean): Persona {
  return audience ? 'normal' : chosen;
}

/** No voice has the accent, but in Medellín "corazón" and "hace" sound with an s, and that can be spelled. */
export function accented(spoken: string, persona: Persona): string {
  if (persona !== 'paisa') return spoken;
  return spoken
    .replace(/zz/gi, 'ts')
    .replace(/z/g, 's')
    .replace(/Z/g, 'S')
    .replace(/s?c(?=[eiéí])/g, 's')
    .replace(/C(?=[eiéí])/g, 'S');
}
