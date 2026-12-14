import { describe, expect, it } from 'vitest';
import {
  BRAINS,
  SIGN_IN_BRAINS,
  brainForModel,
  claudeArgs,
  findBrain,
  gatewayState,
  modelIds,
  ollamaArgs,
  onboardArgs,
  parseJsonTail,
  pickModel,
} from '../../src/main/brains';
import { installerCommand, shellLine, terminalCommands } from '../../src/main/cerebro';
import { claudeCandidates, claudeInstaller, claudeSignedIn, locateClaude } from '../../src/main/claudeCode';
import { openRouterAuthorizeUrl, pkcePair, terminalLines, terminalRun, urlIn } from '../../src/main/signIn';

describe('brain catalog', () => {
  it('has unique ids, both groups and what each access needs', () => {
    expect(new Set(BRAINS.map((b) => b.id)).size).toBe(BRAINS.length);
    expect(BRAINS.some((b) => b.group === 'free')).toBe(true);
    expect(BRAINS.some((b) => b.group === 'paid')).toBe(true);
    for (const b of BRAINS) {
      if (b.access === 'key') expect(b.keyUrl, b.id).toMatch(/^https:\/\//);
      // Featured brains sign in in the browser, with their own flow; the rest need a terminal command.
      if (b.access === 'login' && !b.featured) expect(b.login?.length, b.id).toBeGreaterThan(0);
      if (b.featured) expect(b.button, b.id).toMatch(/^Entrar con /);
      if (b.access === 'local') expect(b.downloadUrl, b.id).toMatch(/^https:\/\//);
      for (const m of b.suggested) expect(m.startsWith(`${b.provider}/`), m).toBe(true);
    }
  });

  it('puts only sign-ins on the main screen: no keys there', () => {
    expect(BRAINS.filter((b) => b.featured).map((b) => b.id).sort()).toEqual([...SIGN_IN_BRAINS].sort());
    for (const b of BRAINS.filter((b) => b.featured)) {
      expect(b.access, b.id).toBe('login');
      expect(b.keyUrl, b.id).toBeUndefined();
    }
  });

  it('finds the brain of a model', () => {
    expect(brainForModel('groq/openai/gpt-oss-120b')?.id).toBe('groq');
    expect(brainForModel('openrouter/z-ai/glm-5.3:free')?.id).toBe('openrouter-free');
    expect(brainForModel('openrouter/auto')?.id).toBe('other');
    expect(brainForModel('anthropic/claude-opus-5')?.id).toBe('claude-key');
    expect(brainForModel('anthropic/claude-opus-5', ['claude-cli'])?.id).toBe('claude-plan');
    expect(brainForModel('openai/gpt-6-astra', ['openai'])?.id).toBe('chatgpt-plan');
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
  it('connects a Claude plan, with the first setup of OpenClaw only the first time', () => {
    expect(claudeArgs(true)).toEqual(expect.arrayContaining(['--non-interactive', '--accept-risk', '--auth-choice', 'anthropic-cli', '--install-daemon']));
    expect(claudeArgs(false)).toContain('--skip-daemon');
    expect(claudeArgs(false)).not.toContain('--flow');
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

  it('runs a terminal sign-in hidden on macOS and Linux, in a console window on Windows', () => {
    const mac = terminalRun('darwin', ['/Users/ana/.openclaw/bin/openclaw', 'models', 'auth', 'login']);
    expect(mac).toMatchObject({ command: '/bin/bash', visible: false });
    expect(mac.args.slice(-4)).toEqual(['/Users/ana/.openclaw/bin/openclaw', 'models', 'auth', 'login']);
    const linux = terminalRun('linux', ['/home/ana/bin/open claw', 'models']);
    expect(linux).toMatchObject({ command: 'script', visible: false });
    expect(linux.args).toEqual(['-q', '-e', '-c', "'/home/ana/bin/open claw' models", '/dev/null']);
    const win = terminalRun('win32', ['C:\\Users\\Ana María\\AppData\\Roaming\\npm\\openclaw.cmd', 'models', 'auth', 'login'], 'C:\\Windows\\system32\\cmd.exe');
    expect(win).toMatchObject({ command: 'C:\\Windows\\system32\\cmd.exe', verbatim: true, visible: true });
    expect(win.args.slice(0, 3)).toEqual(['/d', '/s', '/c']);
    expect(win.args[3]).toBe(
      '"start "Mónica: iniciar sesión" /wait C:\\Windows\\system32\\cmd.exe /d /s /c ""C:\\Users\\Ana María\\AppData\\Roaming\\npm\\openclaw.cmd" models auth login""',
    );
  });

  it('reads terminal output without colours, spinners or box drawing', () => {
    const raw = '\x1b[2m│\x1b[0m\n\x1b[32m◇\x1b[0m  Browser will open.\r\n\x1b]8;;https://x\x07link\x1b]8;;\x07\r◒  Waiting…\r◐  Waiting…\n^D';
    expect(terminalLines(raw)).toEqual(['Browser will open.', 'link', 'Waiting…', 'Waiting…']);
    expect(urlIn('Open: https://auth.openai.com/oauth/authorize?a=1&b=2 now')).toBe('https://auth.openai.com/oauth/authorize?a=1&b=2');
    expect(urlIn('no address here')).toBeNull();
  });

  it('finds, installs and checks Claude Code', async () => {
    expect(claudeCandidates('darwin', '/Users/ana', { PATH: '/usr/bin' })).toEqual([
      '/Users/ana/.local/bin/claude',
      '/Users/ana/.claude/local/claude',
      '/opt/homebrew/bin/claude',
      '/usr/local/bin/claude',
      '/usr/bin/claude',
    ]);
    expect(claudeCandidates('win32', 'C:\\Users\\Ana', { APPDATA: 'C:\\Users\\Ana\\AppData\\Roaming' }).slice(0, 2)).toEqual([
      'C:\\Users\\Ana\\.local\\bin\\claude.exe',
      'C:\\Users\\Ana\\AppData\\Roaming\\npm\\claude.cmd',
    ]);
    const cmd = await locateClaude('win32', 'C:\\Users\\Ana', { APPDATA: 'C:\\Users\\Ana\\AppData\\Roaming' }, (f) => f.endsWith('claude.cmd'));
    expect(cmd).toMatchObject({ viaCmd: true, command: 'C:\\Users\\Ana\\AppData\\Roaming\\npm\\claude.cmd' });
    expect(await locateClaude('linux', '/home/ana', {}, () => false)).toBeNull();
    expect(claudeInstaller('darwin').args[1]).toContain('https://claude.ai/install.sh');
    expect(claudeInstaller('win32').args.at(-1)).toBe('irm https://claude.ai/install.ps1 | iex');
    expect(claudeSignedIn('{\n  "loggedIn": true,\n  "authMethod": "claude.ai"\n}')).toBe(true);
    expect(claudeSignedIn('{"loggedIn": false}')).toBe(false);
    expect(claudeSignedIn('not json')).toBe(false);
  });
});
