import { describe, expect, it } from 'vitest';
import { cmdQuote, locateOpenClaw, type LocateEnv } from '../../src/main/openclawLocate';

function windows(files: string[], wslOutput: string | null = null, env: Record<string, string> = {}): LocateEnv {
  const set = new Set(files.map((f) => f.toLowerCase()));
  return {
    platform: 'win32',
    env: { APPDATA: 'C:\\Users\\ana\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\ana\\AppData\\Local', SystemRoot: 'C:\\Windows', PATH: 'C:\\Windows\\System32', ...env },
    home: 'C:\\Users\\ana',
    exists: (f) => set.has(f.toLowerCase()),
    run: async () => wslOutput,
  };
}

describe('locating OpenClaw', () => {
  it('uses the configured command first', async () => {
    const found = await locateOpenClaw(['D:\\tools\\openclaw.cmd', '--profile', 'casa'], windows([]));
    expect(found).toMatchObject({ command: 'D:\\tools\\openclaw.cmd', prefix: ['--profile', 'casa'], viaCmd: true });
  });

  it('finds the npm shim on Windows', async () => {
    const found = await locateOpenClaw(undefined, windows(['C:\\Users\\ana\\AppData\\Roaming\\npm\\openclaw.cmd']));
    expect(found).toMatchObject({ command: 'C:\\Users\\ana\\AppData\\Roaming\\npm\\openclaw.cmd', viaCmd: true, sessionCwd: 'C:\\Users\\ana' });
  });

  it('prefers PATH and a real executable', async () => {
    const found = await locateOpenClaw(
      undefined,
      windows(['C:\\bin\\openclaw.exe', 'C:\\Users\\ana\\AppData\\Roaming\\npm\\openclaw.cmd'], null, { PATH: 'C:\\bin;C:\\Windows' }),
    );
    expect(found).toMatchObject({ command: 'C:\\bin\\openclaw.exe', viaCmd: false });
  });

  it('falls back to OpenClaw inside WSL', async () => {
    const found = await locateOpenClaw(undefined, windows(['C:\\Windows\\System32\\wsl.exe'], '/home/ana/.local/bin/openclaw\n/home/ana\n'));
    expect(found).toMatchObject({
      command: 'C:\\Windows\\System32\\wsl.exe',
      prefix: ['-e', 'bash', '-lc', 'exec openclaw "$@"', 'openclaw'],
      sessionCwd: '/home/ana',
    });
  });

  it('gives up when there is nothing', async () => {
    expect(await locateOpenClaw(undefined, windows(['C:\\Windows\\System32\\wsl.exe'], ''))).toBeNull();
    expect(await locateOpenClaw(undefined, windows([]))).toBeNull();
  });

  it('finds Homebrew on macOS', async () => {
    const found = await locateOpenClaw(undefined, {
      platform: 'darwin',
      env: { PATH: '/usr/bin' },
      home: '/Users/ana',
      exists: (f) => f === '/opt/homebrew/bin/openclaw',
      run: async () => null,
    });
    expect(found?.command).toBe('/opt/homebrew/bin/openclaw');
  });

  it('quotes for cmd.exe', () => {
    expect(cmdQuote('agent:main:voz')).toBe('agent:main:voz');
    expect(cmdQuote('C:\\Program Files\\x.cmd')).toBe('"C:\\Program Files\\x.cmd"');
    expect(cmdQuote('a"b')).toBe('"a""b"');
  });
});
