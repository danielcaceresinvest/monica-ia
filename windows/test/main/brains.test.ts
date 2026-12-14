import { describe, expect, it } from 'vitest';
import {
  BRAINS,
  brainForModel,
  findBrain,
  gatewayState,
  modelIds,
  ollamaArgs,
  onboardArgs,
  parseJsonTail,
  pickModel,
} from '../../src/main/brains';
import { installerCommand, shellLine, terminalCommands } from '../../src/main/cerebro';

describe('brain catalog', () => {
  it('has unique ids, both groups and what each access needs', () => {
    expect(new Set(BRAINS.map((b) => b.id)).size).toBe(BRAINS.length);
    expect(BRAINS.some((b) => b.group === 'free')).toBe(true);
    expect(BRAINS.some((b) => b.group === 'paid')).toBe(true);
    for (const b of BRAINS) {
      if (b.access === 'key') expect(b.keyUrl, b.id).toMatch(/^https:\/\//);
      if (b.access === 'login') expect(b.login?.length, b.id).toBeGreaterThan(0);
      if (b.access === 'local') expect(b.downloadUrl, b.id).toMatch(/^https:\/\//);
      for (const m of b.suggested) expect(m.startsWith(`${b.provider}/`), m).toBe(true);
    }
  });

  it('finds the brain of a model', () => {
    expect(brainForModel('groq/openai/gpt-oss-120b')?.id).toBe('groq');
    expect(brainForModel('openrouter/z-ai/glm-5.3:free')?.id).toBe('openrouter-free');
    expect(brainForModel('openrouter/auto')?.id).toBe('other');
    expect(brainForModel('anthropic/claude-opus-5')?.id).toBe('claude-key');
    expect(brainForModel('ollama/gemma4:e4b')?.id).toBe('ollama');
    expect(brainForModel('mistral/large')).toBeUndefined();
    expect(brainForModel(null)).toBeUndefined();
  });

  it('picks a suggested model, else the first one that fits', () => {
    const groq = findBrain('groq')!;
    expect(pickModel(groq, ['groq/a', 'groq/openai/gpt-oss-20b', 'groq/openai/gpt-oss-120b'])).toBe('groq/openai/gpt-oss-120b');
    expect(pickModel(groq, ['groq/a', 'groq/b'])).toBe('groq/a');
    expect(pickModel(groq, [])).toBeNull();
    const free = findBrain('openrouter-free')!;
    expect(pickModel(free, ['openrouter/auto', 'openrouter/x/y:free'])).toBe('openrouter/x/y:free');
  });
});

describe('openclaw commands', () => {
  it('onboards without a key on the command line', () => {
    const args = onboardArgs({ installDaemon: true });
    expect(args).toContain('--non-interactive');
    expect(args).toContain('--accept-risk');
    expect(args).toContain('--install-daemon');
    expect(args.slice(args.indexOf('--auth-choice'), args.indexOf('--auth-choice') + 2)).toEqual(['--auth-choice', 'skip']);
    expect(args.join(' ')).not.toMatch(/api-key/);
    expect(onboardArgs({ installDaemon: false })).toContain('--skip-daemon');
  });

  it('connects Ollama with or without a model, first time or not', () => {
    expect(ollamaArgs('ollama/gemma4:e4b', true)).toEqual(expect.arrayContaining(['--auth-choice', 'ollama', '--custom-model-id', 'gemma4:e4b', '--install-daemon']));
    const again = ollamaArgs(null, false);
    expect(again).not.toContain('--custom-model-id');
    expect(again).toContain('--skip-daemon');
  });

  it('reads the JSON after the log lines', () => {
    expect(parseJsonTail('[info] starting\nUpdated config\n{\n  "ok": true\n}\n')).toEqual({ ok: true });
    expect(parseJsonTail('line\n[\n  {"id": "a"}\n]')).toEqual([{ id: 'a' }]);
    expect(parseJsonTail('[sqlite] slow\n{"a": 1}')).toEqual({ a: 1 });
    expect(parseJsonTail('no json here')).toBeNull();
  });

  it('lists model ids from list and scan output', () => {
    expect(modelIds({ count: 2, models: [{ key: 'groq/a' }, { key: 'groq/b' }] })).toEqual(['groq/a', 'groq/b']);
    expect(modelIds([{ id: '~z-ai/glm-latest:free' }, { id: 'z-ai/glm-5.3:free' }], 'openrouter')).toEqual([
      'openrouter/z-ai/glm-latest:free',
      'openrouter/z-ai/glm-5.3:free',
    ]);
    expect(modelIds(null)).toEqual([]);
  });

  it('reads the gateway state', () => {
    expect(gatewayState({ config: { cli: { exists: true } }, rpc: { ok: true }, service: { loaded: true } })).toEqual({
      configured: true,
      running: true,
      service: true,
    });
    expect(gatewayState(null)).toEqual({ configured: false, running: false, service: false });
  });

  it('uses the official installers', () => {
    expect(installerCommand('darwin').args.join(' ')).toContain('https://openclaw.ai/install-cli.sh');
    expect(installerCommand('linux').command).toBe('/bin/bash');
    const win = installerCommand('win32');
    expect(win.command).toBe('powershell.exe');
    expect(win.args.join(' ')).toContain('https://openclaw.ai/install.ps1');
    expect(win.args.join(' ')).toContain('-NoOnboard');
  });

  it('quotes terminal commands for each system', () => {
    expect(shellLine(['/Users/ana/.openclaw/bin/openclaw', 'models', 'auth', 'add'])).toBe('/Users/ana/.openclaw/bin/openclaw models auth add');
    expect(shellLine(['/Users/Ana María/bin/openclaw', "it's"])).toBe(`'/Users/Ana María/bin/openclaw' 'it'\\''s'`);
    const mac = terminalCommands('darwin', 'openclaw onboard');
    expect(mac[0].command).toBe('osascript');
    expect(mac[0].args[1]).toContain('do script "openclaw onboard"');
    const win = terminalCommands('win32', '"C:\\Users\\Ana\\npm\\openclaw.cmd" onboard');
    expect(win[0].args[2]).toBe('start "OpenClaw" cmd /k "C:\\Users\\Ana\\npm\\openclaw.cmd" onboard');
    expect(win[0].verbatim).toBe(true);
    expect(terminalCommands('linux', 'openclaw onboard').length).toBeGreaterThan(2);
  });
});

describe('openclaw output', () => {
  it('keeps real messages and drops JSON fragments', async () => {
    const { readable, failure } = await import('../../src/main/cerebro');
    expect(readable('[openclaw] Reason: something')).toBe(true);
    expect(readable('Updated config: ~/.openclaw/openclaw.json')).toBe(true);
    expect(readable('{')).toBe(false);
    expect(readable('"ok": true,')).toBe(false);
    expect(readable('[')).toBe(false);
    expect(readable('],')).toBe(false);
    expect(readable('[{"id": 1}]')).toBe(false);
    expect(readable('[sqlite/transaction] slow')).toBe(false);
    const stderr = '[openclaw] Reason: No credentials were written.\n[openclaw] Debug: set OPENCLAW_DEBUG=1\n[openclaw] Try: openclaw doctor';
    expect(failure('No se pudo guardar la clave', { code: 1, stdout: '', stderr })).toBe('No se pudo guardar la clave: No credentials were written.');
    expect(failure('Falló', { code: 1, stdout: '{\n"ok": false\n}', stderr: 'boom\n[openclaw] Help: openclaw --help' })).toBe('Falló: boom');
    expect(failure('Falló', { code: 1, stdout: '', stderr: '' })).toBe('Falló.');
  });
});
