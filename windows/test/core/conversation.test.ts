import { describe, expect, it } from 'vitest';
import { Harness } from './harness';

describe('conversation', () => {
  it('keeps out of the log what is not meant for her', () => {
    const h = new Harness();
    h.say('le he dicho a Pablo que la reunión es el martes');
    h.silence(4);
    h.say('Mónica, ¿qué tiempo hace en Sevilla?');
    h.silence(2);
    expect(h.fx.prompts).toEqual(['¿qué tiempo hace en Sevilla?']);
    const log = h.fx.logs.join('\n');
    expect(log).not.toContain('Pablo');
    expect(h.fx.logs).toContain('wake');
    expect(log).toContain('prompt: ¿qué tiempo hace en Sevilla?');
  });

  it('wakes, sends the command, answers and closes the follow-up', () => {
    const h = new Harness();
    expect(h.controller.state).toBe('idle');
    h.say('Mónica, ¿qué tiempo hace en Sevilla?');
    expect(h.controller.state).toBe('listening');
    h.silence(2);
    expect(h.fx.prompts).toEqual(['¿qué tiempo hace en Sevilla?']);
    expect(h.controller.state).toBe('thinking');
    h.answer(['En Sevilla hace sol. ', 'Unos 33 grados y poca humedad.']);
    expect(h.fx.states).toContain('speaking');
    expect(h.controller.state).toBe('followUp');
    h.silence(9);
    expect(h.controller.state).toBe('idle');
  });

  it('needs no name during the follow-up', () => {
    const h = new Harness();
    h.say('Mónica, apunta una idea');
    h.silence(2);
    h.answer(['Claro, ¿cuál es la idea?']);
    expect(h.controller.state).toBe('followUp');
    h.silence(3);
    expect(h.controller.state, 'a question keeps the mic open for 15 s').toBe('followUp');
    h.say('un pódcast sobre diseño');
    expect(h.controller.state).toBe('listening');
    h.silence(2);
    expect(h.fx.prompts[h.fx.prompts.length - 1]).toBe('un pódcast sobre diseño');
  });

  it('takes the name alone, then the command after a pause', () => {
    const h = new Harness();
    h.say('Mónica', 0.5);
    h.silence(1);
    expect(h.controller.state).toBe('listening');
    h.say('Mónica, dime la hora');
    h.silence(2);
    expect(h.fx.prompts).toEqual(['dime la hora']);
  });

  it('times out after the name alone', () => {
    const h = new Harness();
    h.say('Mónica', 0.5);
    h.silence(8);
    expect(h.controller.state).toBe('idle');
    expect(h.fx.prompts).toEqual([]);
  });

  it('cancels when told to stop while speaking', () => {
    const h = new Harness();
    h.say('Mónica, cuéntame la historia de Sevilla');
    h.silence(2);
    h.controller.agentChunk('Sevilla fue fundada hace muchísimo tiempo por los tartesios. ');
    h.controller.sentenceStarted(h.t);
    expect(h.controller.state).toBe('speaking');
    h.say('Para', 0.4);
    expect(h.controller.state).toBe('idle');
    expect(h.fx.cancels).toBe(1);
    expect(h.fx.stops).toBeGreaterThanOrEqual(1);
  });

  it('is not interrupted by her own voice', () => {
    const h = new Harness();
    h.say('Mónica, preséntate');
    h.silence(2);
    h.controller.agentChunk('Soy Mónica, tu asistente de voz en VOLM Studio. ');
    h.controller.sentenceStarted(h.t);
    h.say('soy Mónica tu asistente de voz en volm studio', 1.5);
    expect(h.controller.state).toBe('speaking');
    expect(h.fx.cancels).toBe(0);
  });

  it('ends the follow-up on closing words', () => {
    const h = new Harness();
    h.say('Mónica, ¿qué hora es?');
    h.silence(2);
    h.answer(['Son las seis y cuarto.']);
    h.say('Gracias, Mónica', 0.6);
    h.silence(0.5);
    expect(h.controller.state).toBe('idle');
    expect(h.fx.prompts.length).toBe(1);
  });

  it('still submits in a noisy room', () => {
    const h = new Harness();
    h.say('Mónica, ¿qué tiempo hace en Dos Hermanas?');
    h.audio(-24, 4);
    expect(h.fx.prompts, 'a stable transcript ends the utterance even when the mic never goes quiet').toEqual([
      '¿qué tiempo hace en Dos Hermanas?',
    ]);
  });

  it('does not reopen the follow-up on stray punctuation', () => {
    const h = new Harness();
    h.say('Mónica, ¿qué hora es?');
    h.silence(2);
    h.answer(['Son las seis y cuarto.']);
    h.controller.transcript({ start: h.t + 0.5, end: h.t + 1, text: '.', isFinal: false }, h.t + 1);
    expect(h.controller.state).toBe('followUp');
    h.silence(10);
    expect(h.controller.state).toBe('idle');
  });

  it('does not send her name during the follow-up as a request', () => {
    const h = new Harness();
    h.say('Mónica, ¿qué hora es?');
    h.silence(2);
    h.answer(['Son las seis y cuarto, ¿algo más?']);
    h.say('Mónica.', 0.5);
    h.silence(3);
    expect(h.fx.prompts.length, 'her name alone is not a prompt').toBe(1);
    h.say('Mónica, y mañana qué tiempo hace .');
    h.silence(2);
    expect(h.fx.prompts[h.fx.prompts.length - 1]).toBe('y mañana qué tiempo hace');
  });

  it('is not delayed by late punctuation', () => {
    const h = new Harness();
    h.say('Mónica, qué tiempo hacen dos hermanas');
    h.silence(1);
    h.controller.transcript({ start: h.t - 0.2, end: h.t, text: '.', isFinal: false }, h.t);
    h.silence(0.7);
    expect(h.fx.prompts).toEqual(['qué tiempo hacen dos hermanas']);
  });

  it('shows the tool status while thinking', () => {
    const h = new Harness();
    h.say('Mónica, ¿qué tiempo hace?');
    h.silence(2);
    h.controller.agentTool('fetch');
    expect(h.fx.lastSubtitles.status).toBe('Consultando la web');
  });

  it('names what she is doing from the tool title', () => {
    const h = new Harness();
    h.say('Mónica, ¿tengo correo nuevo?');
    h.silence(2);
    h.controller.agentTool('execute', "mcp__openclaw__exec: command: gog gmail search 'is:unread'");
    expect(h.fx.lastSubtitles.status).toBe('Con tu correo');
    expect(h.fx.lastSubtitles.flavor).toBe('mail');
  });

  it('puts cards on screen and never in the voice', () => {
    const h = new Harness();
    h.say('Mónica, crea una reunión mañana a las diez');
    h.silence(2);
    h.answer(['Hecho, te la he puesto mañana a las diez. [[tarjeta: evento | Reunión ', '| Mañana, 10:00]]']);
    expect(h.fx.spoken).toEqual(['Hecho, te la he puesto mañana a las diez.']);
    expect(h.fx.lastSubtitles.card).toEqual({ kind: 'event', title: 'Reunión', detail: 'Mañana, 10:00' });
  });

  it('waits for a yes on a confirm card', () => {
    const h = new Harness();
    h.say('Mónica, mándale a Pablo el resumen');
    h.silence(2);
    h.answer(['[[tarjeta: confirmar | Enviar correo a Pablo | Asunto: Resumen]]', 'Lo tengo listo para Pablo. ¿Lo envío?']);
    expect(h.controller.state).toBe('followUp');
    expect(h.fx.lastSubtitles.status.startsWith('¿Lo hago?')).toBe(true);
    h.silence(17);
    expect(h.controller.state, 'a confirmation waits 20 s').toBe('followUp');
    h.say('Sí, envíalo', 0.6);
    expect(h.fx.lastSubtitles.card?.kind, 'the card stays while the answer is said').toBe('confirm');
    h.silence(2);
    expect(h.fx.prompts[h.fx.prompts.length - 1]).toBe('Sí, envíalo');
    expect(h.fx.lastSubtitles.card).toBeNull();
  });

  it('shows what the guard stopped, asks even if the model says nothing, and waits', () => {
    const refusal = '[[tarjeta: confirmar | Mandar a la papelera | a.txt · en ~/Downloads]]\nTODAVÍA NO SE HA HECHO NADA: falta el permiso del usuario.';
    const h = new Harness();
    h.say('Mónica, borra a.txt');
    h.silence(2);
    h.controller.toolRefused('command not found: rmm');
    expect(h.fx.lastSubtitles.card).toBeNull();
    h.controller.toolRefused(refusal);
    expect(h.fx.lastSubtitles.card).toEqual({ kind: 'confirm', title: 'Mandar a la papelera', detail: 'a.txt · en ~/Downloads' });
    h.controller.agentFinished('end_turn', h.t);
    expect(h.fx.spoken).toEqual(['¿Lo hago?']);
    h.playAll();
    expect(h.controller.state).toBe('followUp');
    h.controller.manualPrompt('Sí, hazlo.', h.t);
    expect(h.fx.prompts[h.fx.prompts.length - 1]).toBe('Sí, hazlo.');
  });

  it('sends the answer from the card button', () => {
    const h = new Harness();
    h.say('Mónica, borra el borrador');
    h.silence(2);
    h.answer(['[[tarjeta: confirmar | Borrar borrador]] ¿Lo borro?']);
    h.controller.manualPrompt('No, cancélalo.', h.t);
    expect(h.fx.prompts[h.fx.prompts.length - 1]).toBe('No, cancélalo.');
    expect(h.controller.state).toBe('thinking');
  });

  it('announces only when free', () => {
    const h = new Harness();
    expect(h.controller.announce('He terminado los veinte correos.', h.t)).toBe(true);
    expect(h.fx.spoken).toEqual(['He terminado los veinte correos.']);
    expect(h.fx.prompts).toEqual([]);
    h.playAll();
    expect(h.controller.state).toBe('followUp');
    h.silence(9);
    h.say('Mónica, cuéntame algo largo');
    h.silence(2);
    expect(h.controller.announce('Otra cosa.', h.t), 'never talks over a turn in progress').toBe(false);
  });

  it('goes offline when the bridge drops and back when it returns', () => {
    const h = new Harness();
    h.controller.bridgeChanged(false, h.t);
    expect(h.controller.state).toBe('offline');
    h.controller.bridgeChanged(true, h.t);
    expect(h.controller.state).toBe('idle');
  });

  it('push-to-talk sends what was said on release', () => {
    const h = new Harness();
    h.controller.manualListen(h.t);
    expect(h.controller.state).toBe('listening');
    h.say('pon un temporizador de cinco minutos', 1);
    h.controller.manualRelease(h.t);
    expect(h.fx.prompts).toEqual(['pon un temporizador de cinco minutos']);
  });

  it('a failed turn still says something', () => {
    const h = new Harness();
    h.say('Mónica, ¿qué hay en mi agenda?');
    h.silence(2);
    h.controller.agentFailed('sin conexión', h.t);
    expect(h.fx.spoken).toEqual(['No he podido completarlo. Inténtalo otra vez.']);
    h.playAll();
    expect(h.controller.state).toBe('followUp');
  });

  it('a turn that ends with nothing to say is not silence: the model failed', () => {
    const h = new Harness();
    h.say('Mónica, ¿qué hay en mi agenda?');
    h.silence(2);
    h.controller.agentFinished('end_turn', h.t);
    expect(h.fx.spoken).toHaveLength(1);
    expect(h.fx.spoken[0]).toMatch(/^No me ha llegado respuesta/);
    h.playAll();
    expect(h.controller.state).toBe('followUp');
  });

  it('stays quiet when the empty turn was cancelled or left a card', () => {
    for (const [chunk, reason] of [['', 'cancelled'], ['[[tarjeta: nota | Lista de la compra | Pan y leche]]', 'end_turn']]) {
      const h = new Harness();
      h.say('Mónica, ¿qué hay en mi agenda?');
      h.silence(2);
      if (chunk) h.controller.agentChunk(chunk);
      h.controller.agentFinished(reason, h.t);
      expect(h.fx.spoken, reason).toEqual([]);
      expect(h.controller.state, reason).toBe('idle');
    }
  });
});
