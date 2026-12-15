import { describe, expect, it } from 'vitest';
import { demoFrame, demoLevel } from '../../src/main/demo';
import { joinArgs, splitArgs } from '../../src/shared/argv';

describe('command lines in the settings', () => {
  it('splits on spaces and keeps quoted Windows paths', () => {
    expect(splitArgs('--url wss://mac.local:18789 --token-file "C:\\Users\\Ana López\\token.txt"')).toEqual([
      '--url',
      'wss://mac.local:18789',
      '--token-file',
      'C:\\Users\\Ana López\\token.txt',
    ]);
    expect(splitArgs('   ')).toEqual([]);
    expect(splitArgs('wsl.exe -e openclaw')).toEqual(['wsl.exe', '-e', 'openclaw']);
  });

  it('joins back what it split', () => {
    const args = ['C:\\Program Files\\OpenClaw\\openclaw.exe', '--profile', 'casa'];
    expect(splitArgs(joinArgs(args))).toEqual(args);
  });
});

describe('demo', () => {
  it('goes through every state in 22 seconds', () => {
    const states = new Set<string>();
    for (let t = 0; t < 24; t += 0.25) states.add(demoFrame(t).state);
    expect([...states].sort()).toEqual(['followUp', 'idle', 'listening', 'speaking', 'thinking']);
    expect(demoFrame(21).subtitles.card?.kind).toBe('confirm');
    expect(demoFrame(24).state).toBe('idle');
  });

  it('wobbles between 0 and 1', () => {
    for (let t = 0; t < 5; t += 0.1) {
      expect(demoLevel(t)).toBeGreaterThanOrEqual(0);
      expect(demoLevel(t)).toBeLessThanOrEqual(1);
    }
  });
});
