import { describe, expect, it } from 'vitest';
import {
  DirectiveFilter,
  SentenceSplitter,
  TranscriptBuffer,
  VoiceActivity,
  WakeDetector,
  classifyTool,
  intentOf,
  isEcho,
  normalize,
  type Card,
} from '../../src/core';

describe('wake word', () => {
  const wake = new WakeDetector();

  it('returns the command after the name', () => {
    expect(wake.match('Mónica, ¿qué tiempo hace en Sevilla?')?.command).toBe('¿qué tiempo hace en Sevilla?');
    expect(wake.match('oye Mónica pon música')?.command).toBe('pon música');
    expect(wake.match('Monica. Dime la hora')?.command).toBe('Dime la hora');
  });

  it('gives an empty command for the name alone', () => {
    expect(wake.match('Mónica')?.command).toBe('');
  });

  it('drops text before the name', () => {
    expect(wake.match('bueno pues Mónica apunta leche')?.command).toBe('apunta leche');
  });

  it('does not wake on similar names', () => {
    expect(wake.match('Verónica, ¿vienes?')).toBeNull();
    expect(wake.match('la armónica suena bien')).toBeNull();
  });

  it('folds accents, case and ñ', () => {
    expect(normalize('¿Qué TAL, Mónica? Mañana…')).toBe('que tal monica manana');
  });
});

describe('intents', () => {
  it('recognizes stop and close', () => {
    expect(intentOf('Para.')).toBe('stop');
    expect(intentOf('Mónica, cállate')).toBe('stop');
    expect(intentOf('Gracias, Mónica')).toBe('close');
    expect(intentOf('nada más')).toBe('close');
  });

  it('does not treat longer phrases as commands', () => {
    expect(intentOf('para mañana a las nueve')).toBe('none');
    expect(intentOf('gracias por el resumen, ahora mándalo')).toBe('none');
  });

  it('spots her own voice in the mic', () => {
    const spoken = ['En Sevilla hace sol, 33 grados y muy poca humedad.'];
    expect(isEcho('hace sol 33 grados y muy poca', spoken)).toBe(true);
    expect(isEcho('y mañana va a llover', spoken)).toBe(false);
  });
});

describe('sentence splitter', () => {
  it('streams sentences as they complete', () => {
    const s = new SentenceSplitter();
    expect(s.feed('En Sevilla h')).toEqual([]);
    expect(s.feed('ace sol y calor, unos 33°C con muy poca humedad. La máxima d')).toEqual([
      'En Sevilla hace sol y calor, unos 33°C con muy poca humedad.',
    ]);
    expect(s.feed('e ronda los 33°C y')).toEqual([]);
    expect(s.feed(' la mínima nocturna 19°C.')).toEqual([]);
    expect(s.flush()).toEqual(['La máxima de ronda los 33°C y la mínima nocturna 19°C.']);
  });

  it('does not split decimals', () => {
    const s = new SentenceSplitter();
    expect(s.feed('Cuesta 12.50 euros en total, más envío. ')).toEqual(['Cuesta 12.50 euros en total, más envío.']);
  });

  it('merges short sentences', () => {
    const s = new SentenceSplitter();
    expect(s.feed('Vale. Ya está hecho y guardado. ')).toEqual(['Vale. Ya está hecho y guardado.']);
  });

  it('cleans markdown', () => {
    const s = new SentenceSplitter();
    const out = [...s.feed('**Tres opciones:**\n- Pan integral\n- Leche\n'), ...s.flush()];
    expect(out.join(' ')).toBe('Tres opciones: Pan integral, Leche');
    expect(SentenceSplitter.clean('Mira [la web](https://volm.studio) y https://x.com/abc ahora')).toBe('Mira la web y ahora');
  });

  it('removes emoji but keeps digits', () => {
    expect(SentenceSplitter.clean('Listo 🎉 son 3 tareas ✅')).toBe('Listo son 3 tareas');
  });

  it('does not read code aloud', () => {
    const s = new SentenceSplitter();
    const out = [
      ...s.feed('Aquí tienes el script para copiar:\n```bash\necho hola\n```\nEjecútalo en la terminal.'),
      ...s.flush(),
    ];
    expect(out).toEqual(['Aquí tienes el script para copiar:', SentenceSplitter.codeNotice, 'Ejecútalo en la terminal.']);
  });

  it('cuts a long run-on sentence at a comma', () => {
    const s = new SentenceSplitter();
    const long = 'Primero mira el correo de Ana, ' + 'después revisa la agenda de la semana que viene con calma '.repeat(4) + ', y luego';
    const out = s.feed(long);
    expect(out.length).toBe(1);
    expect(out[0].endsWith(',')).toBe(true);
  });
});

describe('transcript', () => {
  it('replaces the volatile phrase with the final one', () => {
    const b = new TranscriptBuffer();
    b.apply({ start: 1, end: 2, text: 'Mónica qué', isFinal: false });
    expect(b.textSince(0)).toBe('Mónica qué');
    b.apply({ start: 1, end: 2.5, text: 'Mónica, ¿qué hora es?', isFinal: true });
    expect(b.textSince(0)).toBe('Mónica, ¿qué hora es?');
    expect(b.textSince(3)).toBe('');
  });

  it('tracks speech and silence', () => {
    const v = new VoiceActivity();
    for (let i = 0; i < 50; i++) v.feed(-60, i * 0.02);
    v.feed(-25, 1.0);
    expect(v.isSpeaking).toBe(true);
    for (let i = 1; i <= 40; i++) v.feed(-60, 1.0 + i * 0.05);
    expect(v.isSpeaking).toBe(false);
    expect(v.silence(3.0)).toBeGreaterThan(1.9);
  });
});

describe('directives', () => {
  it('parses a card split across chunks', () => {
    const f = new DirectiveFilter();
    let text = '';
    let cards: Card[] = [];
    for (const chunk of ['Aquí lo tienes. [', '[tarjeta: correo | Para: Pa', 'blo | Asunto: Hola | Te escribo por…]', '] ¿Lo envío?']) {
      const r = f.feed(chunk);
      text += r.text;
      cards = cards.concat(r.cards);
    }
    text += f.flush().text;
    expect(text).toBe('Aquí lo tienes.  ¿Lo envío?');
    expect(cards).toEqual([{ kind: 'mail', title: 'Para: Pablo', detail: 'Asunto: Hola · Te escribo por…' }]);
  });

  it('keeps ordinary brackets', () => {
    const f = new DirectiveFilter();
    const a = f.feed('Mira [esto] y [[esto otro]] también [');
    const b = f.flush();
    expect(a.text + b.text).toBe('Mira [esto] y [[esto otro]] también [');
    expect(a.cards.length + b.cards.length).toBe(0);
  });

  it('releases an unclosed directive at the end', () => {
    const f = new DirectiveFilter();
    expect(f.feed('Vale [[tarjeta: nota | Sin cerrar').text).toBe('Vale ');
    expect(f.flush().text).toBe('[[tarjeta: nota | Sin cerrar');
  });

  it('classifies tools', () => {
    expect(classifyTool('other', 'mcp__openclaw__computer: action: screenshot')).toBe('screen');
    expect(classifyTool('execute', `Bash: command: osascript -e 'tell application "Music" to play'`)).toBe('music');
    expect(classifyTool('fetch', 'mcp__openclaw__web_fetch: url: https://wttr.in/Sevilla')).toBe('web');
    expect(classifyTool('execute', 'Bash: command: gog calendar events --today')).toBe('calendar');
    expect(classifyTool('execute', 'PowerShell: Get-ChildItem C:\\Users\\ana\\Documents')).toBe('files');
    expect(classifyTool('execute', 'exec: start spotify:track:123')).toBe('music');
    expect(classifyTool(null, null)).toBeNull();
  });
});
