import { describe, expect, it } from 'vitest';
import {
  BRAINS,
  accountProblem,
  agentOf,
  brainForModel,
  findBrain,
  gatewayState,
  modelIds,
  ollamaArgs,
  onboardArgs,
  parseJsonTail,
  pickModel,
  tryModelArgs,
} from '../../src/main/brains';
import { installerCommand, shellLine, terminalCommands } from '../../src/main/cerebro';
import { openRouterAuthorizeUrl, pkcePair } from '../../src/main/signIn';

describe('brain catalog', () => {
  it('has unique ids and what each access needs', () => {
    expect(new Set(BRAINS.map((b) => b.id)).size).toBe(BRAINS.length);
    for (const b of BRAINS) {
      if (b.access === 'key') expect(b.keyUrl, b.id).toMatch(/^https:\/\//);
      if (b.featured) expect(b.button, b.id).toMatch(/^Entrar con /);
      if (b.access === 'local') expect(b.downloadUrl, b.id).toMatch(/^https:\/\//);
      for (const m of b.suggested) expect(m.startsWith(`${b.provider}/`), m).toBe(true);
    }
  });

  it('puts only sign-ins on the main screen: no keys there', () => {
    expect(BRAINS.filter((b) => b.featured).map((b) => b.id)).toEqual(['openrouter-free']);
    for (const b of BRAINS.filter((b) => b.featured)) {
      expect(b.access, b.id).toBe('login');
      expect(b.keyUrl, b.id).toBeUndefined();
    }
  });

  it('only offers free brains, and only free OpenRouter models', () => {
    for (const b of BRAINS) expect(b.cost, b.id).toMatch(/gratis/i);
    for (const m of findBrain('openrouter-free')!.suggested) expect(m === 'openrouter/free' || m.endsWith(':free'), m).toBe(true);
  });

  it('finds the brain of a model', () => {
    expect(brainForModel('groq/openai/gpt-oss-120b')?.id).toBe('groq');
    expect(brainForModel('openrouter/z-ai/glm-5.3:free')?.id).toBe('openrouter-free');
    expect(brainForModel('openrouter/free')?.id).toBe('openrouter-free');
    // Paid models set up outside Mónica belong to no brain of hers.
    expect(brainForModel('openrouter/auto')).toBeUndefined();
    expect(brainForModel('anthropic/claude-opus-5')).toBeUndefined();
    expect(brainForModel('openai/gpt-6-astra')).toBeUndefined();
    expect(brainForModel('ollama/gemma4:e4b')?.id).toBe('ollama');
    expect(brainForModel('mistral/large')).toBeUndefined();
    expect(brainForModel(null)).toBeUndefined();
  });

  it('knows the agent of a session', () => {
    expect(agentOf('agent:main:voz')).toBe('main');
    expect(agentOf('agent:casa:voz')).toBe('casa');
    expect(agentOf('voz')).toBe('main');
  });

  it('picks a suggested model, else the first one that fits', () => {
    const groq = findBrain('groq')!;
    expect(pickModel(groq, ['groq/a', 'groq/openai/gpt-oss-20b', 'groq/openai/gpt-oss-120b'])).toBe('groq/openai/gpt-oss-120b');
    expect(pickModel(groq, ['groq/a', 'groq/b'])).toBe('groq/a');
    expect(pickModel(groq, [])).toBeNull();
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

  // The output of issue #21, from a Linux whose systemd unit folder was group-writable.
  it('explains why the Gateway service did not install', async () => {
    const { serviceProblem } = await import('../../src/main/brains');
    const stderr =
      'Gateway service install failed: SERVICE_DEFINITION_UNKNOWN: [unsafe-permissions] The service directory (~/.config/systemd/user) or its nearest existing ancestor "/home/insider/.config/systemd/user" is group/world-writable. Inspect ownership and permissions locally.\nTip: rerun `openclaw gateway install` after fixing the error.';
    const stdout = 'Updated ~/.openclaw/openclaw.json\nBackup: ~/.openclaw/openclaw.json.bak\n{"ok":false,"phase":"daemon-install"}';
    expect(serviceProblem({ stdout, stderr })).toBe(
      'OpenClaw no instala su servicio porque otros usuarios pueden escribir en /home/insider/.config/systemd/user. ' +
        'Si esa carpeta es tuya, quítales el permiso con chmod go-w "/home/insider/.config/systemd/user" (sin -R ni sudo) y vuelve a pulsar el botón.',
    );
    expect(serviceProblem({ stdout: '', stderr: 'Gateway service install failed: systemctl --user unavailable' })).toBe(
      'OpenClaw no ha podido instalar su servicio, el Gateway: systemctl --user unavailable',
    );
    expect(serviceProblem({ stdout: '{"ok":false,"phase":"daemon-install"}', stderr: '' })).toBe('OpenClaw no ha podido instalar su servicio, el Gateway.');
    expect(serviceProblem({ stdout: '', stderr: '[openclaw] Reason: No credentials were written.' })).toBeNull();
  });
});

describe('signing in without keys', () => {
  it('tries a model with one request, and tells the account from the model when it fails', () => {
    expect(tryModelArgs('openrouter/free').join(' ')).toMatch(/^infer model run --local --thinking low --model openrouter\/free --prompt /);
    // What OpenClaw 2026.9.4 says for a key OpenRouter does not know.
    const said = (reason: string) => accountProblem({ stdout: '', stderr: `No text output returned for provider "openrouter" model "x": ${reason}` });
    expect(said('401 User not found..')).toBe('unauthorized');
    expect(said('429 Rate limit exceeded: free-models-per-day')).toBe('limit');
    // Seen with Gemma: that model is busy, and the account still has requests left.
    expect(said('429 Provider returned error\ngoogle/gemma-4-31b-it:free is temporarily rate-limited upstream.')).toBeNull();
    expect(said('503 Provider returned error')).toBeNull();
  });

  it('builds a PKCE pair and the OpenRouter sign-in address', () => {
    const { verifier, challenge } = pkcePair();
    expect(verifier).toMatch(/^[\w-]{43}$/);
    expect(challenge).toMatch(/^[\w-]{43}$/);
    expect(pkcePair().verifier).not.toBe(verifier);
    const url = new URL(openRouterAuthorizeUrl('http://127.0.0.1:5000/openrouter?state=abc', challenge));
    expect(url.origin + url.pathname).toBe('https://openrouter.ai/auth');
    expect(url.searchParams.get('callback_url')).toBe('http://127.0.0.1:5000/openrouter?state=abc');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  });
});
