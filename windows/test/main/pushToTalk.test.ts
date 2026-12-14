import { describe, expect, it } from 'vitest';
import { PushToTalk, pollScript, pttKey } from '../../src/main/pushToTalk';

describe('push-to-talk', () => {
  it('maps key names to virtual keys', () => {
    expect(pttKey('RCtrl').vk).toBe(0xa3);
    expect(pttKey('ralt').vk).toBe(0xa5);
    expect(pttKey('nada').vk).toBe(0xa3);
  });

  it('polls the key and stops with the app', () => {
    const script = pollScript(0xa3, 4242);
    expect(script).toContain('GetAsyncKeyState(163)');
    expect(script).toContain('Get-Process -Id 4242');
  });

  it('does nothing outside Windows', () => {
    const logs: string[] = [];
    const ptt = new PushToTalk(() => {
      throw new Error('no');
    }, (m) => logs.push(m), 'darwin');
    ptt.start('rctrl');
    ptt.stop();
    expect(logs).toEqual(['push-to-talk: only on Windows']);
  });
});
