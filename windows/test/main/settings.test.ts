import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SettingsStore, defaultSettings, mergeSettings } from '../../src/main/settings';

describe('settings', () => {
  it('keeps valid fields and drops mistyped ones', () => {
    const s = mergeSettings({ followUpSeconds: 12, wakeWords: ['hola monica'], cut: 'yes', voiceSpeed: Number.NaN, openclawArgs: ['--url', 3] });
    expect(s.followUpSeconds).toBe(12);
    expect(s.wakeWords).toEqual(['hola monica']);
    expect(s.cut).toBe(false);
    expect(s.voiceSpeed).toBe(1);
    expect(s.openclawArgs).toEqual([]);
  });

  it('starts from the defaults for garbage', () => {
    expect(mergeSettings(null)).toEqual(defaultSettings());
    expect(mergeSettings([1, 2])).toEqual(defaultSettings());
  });

  it('moves to her own voice once, and respects the one you chose', () => {
    expect(mergeSettings({ voice: 'sharvard-f' }).voice).toBe('monica');
    expect(mergeSettings({ voice: 'davefx' }).voice).toBe('davefx');
    expect(mergeSettings({ voice: 'sharvard-f', shape: 'notch' })).toMatchObject({ voice: 'sharvard-f', shape: 'notch' });
    expect(mergeSettings({ shape: 'triangle' }).shape).toBe('island');
    expect(mergeSettings({ persona: 'pirata' }).persona).toBe('normal');
    expect(mergeSettings({ persona: 'paisa' }).persona).toBe('paisa');
  });

  it('creates the file with a link secret and keeps fields it does not know', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'volm-settings-'));
    fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ sessionKey: 'agent:casa:voz', voiceId: 'com.apple.siri.natural.Luisa' }));
    const store = new SettingsStore(dir);
    const s = store.load();
    expect(s.sessionKey).toBe('agent:casa:voz');
    expect(s.urlKey).toMatch(/^[0-9a-f]{32}$/);
    store.save({ ...s, followUpSeconds: 10 });
    const written = JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'));
    expect(written.voiceId).toBe('com.apple.siri.natural.Luisa');
    expect(written.followUpSeconds).toBe(10);
    expect(new SettingsStore(dir).load().urlKey).toBe(s.urlKey);
  });
});
