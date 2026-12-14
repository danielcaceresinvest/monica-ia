import { subtitles } from '../core';
import type { ViewState } from '../shared/view';

const YOU = 'mónica, ¿qué tiempo hace en sevilla?';
const HER = 'En Sevilla hace sol, 33 grados y muy poca humedad. La mínima de esta noche ronda los 19.';

/**
 * `--demo`: the island and the stage cycle through every state with canned text, every 22 s.
 * No mic, no OpenClaw. `t` is seconds since the demo started.
 */
export function demoFrame(t: number): ViewState {
  const s = t % 22;
  const view = (state: ViewState['state'], partial: Parameters<typeof subtitles>[0], followUpProgress = 0): ViewState => ({
    state,
    subtitles: subtitles(partial),
    followUpProgress,
    notice: null,
  });
  if (s < 2.5) return view('idle', { status: 'Di «Mónica»' });
  if (s < 5.5) return view('listening', { you: Array.from(YOU).slice(0, Math.floor((s - 2.5) * 14)).join(''), status: 'Escuchando' });
  if (s < 7.5) return view('thinking', { you: YOU, status: 'Consultando la web', flavor: 'web' });
  if (s < 12) {
    const words = HER.split(' ');
    return view('speaking', { you: YOU, her: words.slice(0, 1 + Math.floor((s - 7.5) * 4)).join(' '), status: 'Hablando' });
  }
  if (s < 16) {
    const left = 16 - s;
    return view('followUp', { her: HER, status: `Te escucho · ${Math.ceil(left)} s` }, left / 4);
  }
  if (s < 18) return view('thinking', { you: 'mándale a Pablo el resumen de hoy', status: 'Con tu correo', flavor: 'mail' });
  const left = 22 - s;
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

/** A wobbling level so the orb moves in the demo. */
export function demoLevel(t: number): number {
  return 0.5 + 0.5 * Math.sin(t * 9) * Math.sin(t * 3.7);
}
