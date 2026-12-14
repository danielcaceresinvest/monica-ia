import { describe, expect, it } from 'vitest';
import { linkFromArgv, parseLink } from '../../src/main/links';

const key = 'abc123';

describe('volm-voice:// links', () => {
  it('runs the simple actions without a key', () => {
    expect(parseLink('volm-voice://listen', key)).toEqual({ action: 'listen' });
    expect(parseLink('volm-voice://stop/', key)).toEqual({ action: 'stop' });
    expect(parseLink('volm-voice:stage', key)).toEqual({ action: 'stage' });
  });

  it('needs the key to ask or say something', () => {
    expect(parseLink('volm-voice://ask?key=abc123&q=%C2%BFqu%C3%A9%20hora%20es%3F', key)).toEqual({ action: 'ask', text: '¿qué hora es?' });
    expect(parseLink('volm-voice://say?key=abc123&text=Listo', key)).toEqual({ action: 'say', text: 'Listo' });
    expect(parseLink('volm-voice://ask?key=nope&q=hola', key)?.action).toBe('refused');
    expect(parseLink('volm-voice://ask?q=hola', '')?.action).toBe('refused');
    expect(parseLink(`volm-voice://say?key=abc123&text=${'a'.repeat(2001)}`, key)?.action).toBe('refused');
  });

  it('ignores other schemes and finds links in argv', () => {
    expect(parseLink('https://volm.studio', key)).toBeNull();
    expect(parseLink('no es una url', key)).toBeNull();
    expect(linkFromArgv(['C:\\VOLM Voice.exe', '--flag', 'volm-voice://listen'])).toBe('volm-voice://listen');
    expect(linkFromArgv(['C:\\VOLM Voice.exe'])).toBeNull();
  });
});
