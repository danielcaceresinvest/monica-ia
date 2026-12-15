import { subtitles } from '../core';
import type { ViewState } from '../shared/view';

const YOU = 'mónica, ¿qué tiempo hace en sevilla?';
const FIRST = 'En Sevilla hace sol, 33 grados y muy poca humedad.';
const HER = `${FIRST} La mínima de esta noche ronda los 19.`;

/**
 * `--demo`: the island and the stage cycle through every state with canned text, every 24 s.
 * No mic, no OpenClaw. `t` is seconds since the demo started.
 */
export function demoFrame(t: number): ViewState {
  const s = t % 24;
  const view = (state: ViewState['state'], partial: Parameters<typeof subtitles>[0], followUpProgress = 0): ViewState => ({
    state,
    subtitles: subtitles(partial),
    followUpProgress,
    notice: null,
  });
  if (s < 2.5) return view('idle', { status: 'Di «Mónica»' });
  if (s < 5.5) return view('listening', { you: YOU.split(' ').slice(0, Math.floor((s - 2.5) * 3)).join(' '), status: 'Escuchando' });
  if (s < 7.5) return view('thinking', { you: YOU, status: 'Consultando la web', flavor: 'web' });
  if (s < 14) return view('speaking', { you: YOU, her: s < 11 ? FIRST : HER, status: 'Hablando' });
  if (s < 18) {
    const left = 18 - s;
    return view('followUp', { her: HER, status: `Te escucho · ${Math.ceil(left)} s` }, left / 4);
  }
  if (s < 20) return view('thinking', { you: 'mándale a Pablo el resumen de hoy', status: 'Con tu correo', flavor: 'mail' });
  const left = 24 - s;
  return view(
    'followUp',
    {
      her: 'Lo tengo listo para Pablo. ¿Lo envío?',
      status: `¿Lo hago? · ${Math.ceil(left)} s`,
      card: { kind: 'confirm', title: 'Enviar correo a Pablo', detail: 'Asunto: Resumen de hoy · Hola Pablo, te paso lo que hemos visto…' },
    },
    left / 4,
  );
}

/** A wobbling level so the light moves in the demo. */
export function demoLevel(t: number): number {
  return 0.5 + 0.5 * Math.sin(t * 9) * Math.sin(t * 3.7);
}
