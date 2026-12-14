import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { Cerebro, type CerebroOptions } from '../../src/main/cerebro';
import type { OpenClawLaunch } from '../../src/main/openclawLocate';

// Each setup runs the fake OpenClaw several times, a Node start each: slow on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

const fake = path.join(__dirname, '..', '..', 'scripts', 'fake-openclaw.mjs');
const launch: OpenClawLaunch = { command: process.execPath, prefix: [fake], sessionCwd: os.tmpdir(), viaCmd: false, label: 'fake' };

let dir: string;
let stateFile: string;
const state = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'));
const lines: string[] = [];
const cerebro = (found = true) =>
  new Cerebro({ locate: async () => (found ? launch : null), log: () => {}, platform: 'linux', detach: async () => true, gatewayWaitMs: 0 });

const fakeClaude = path.join(__dirname, '..', '..', 'scripts', 'fake-claude.mjs');
const claudeLaunch: OpenClawLaunch = { command: process.execPath, prefix: [fakeClaude], sessionCwd: os.tmpdir(), viaCmd: false, label: 'fake claude' };

/** A Cerebro whose sign-ins run for real on this system: a hidden terminal through `script`. */
const signingIn = (extra: Partial<CerebroOptions> = {}) =>
  new Cerebro({ locate: async () => launch, log: () => {}, locateClaude: async () => claudeLaunch, gatewayWaitMs: 0, ...extra });

/**
 * Plays the browser and OpenRouter: «signs in» by calling the callback with a code, and swaps that code
 * for a key only when the PKCE verifier matches the challenge in the sign-in address.
 */
function fakeOpenRouter(options: { state?: string } = {}) {
  let challenge = '';
  const opened: string[] = [];
  const openUrl = async (url: string) => {
    opened.push(url);
    const auth = new URL(url);
    challenge = auth.searchParams.get('code_challenge') ?? '';
    const callback = new URL(auth.searchParams.get('callback_url')!);
    if (options.state !== undefined) callback.searchParams.set('state', options.state);
    callback.searchParams.set('code', 'the-code');
    setTimeout(() => void fetch(callback).catch(() => {}), 10);
  };
  const exchange = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    const ok =
      url === 'https://openrouter.ai/api/v1/auth/keys' &&
      body.code === 'the-code' &&
      createHash('sha256').update(body.code_verifier).digest('base64url') === challenge;
    return new Response(JSON.stringify(ok ? { key: 'sk-or-v1-fake' } : { error: { message: 'bad verifier' } }), { status: ok ? 200 : 403 });
  }) as unknown as typeof fetch;
  return { openUrl, fetch: exchange, opened };
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'volm-cerebro-'));
  stateFile = path.join(dir, 'state.json');
  process.env.FAKE_OPENCLAW_STATE = stateFile;
  delete process.env.FAKE_OLLAMA;
  delete process.env.FAKE_LOGIN;
  lines.length = 0;
});

afterEach(() => {
  delete process.env.FAKE_OPENCLAW_STATE;
  delete process.env.FAKE_OLLAMA;
  delete process.env.FAKE_DAEMON;
});

describe('cerebro with a fresh OpenClaw', () => {
  it('reports a missing OpenClaw', async () => {
    const status = await cerebro(false).status();
    expect(status.found).toBe(false);
    expect((await cerebro(false).apply({ brain: 'groq', key: 'k' }, () => {})).ok).toBe(false);
  });

  it('reports an installed but unconfigured OpenClaw', async () => {
    const status = await cerebro().status();
    expect(status).toMatchObject({ found: true, version: '2026.0.0-fake', configured: false, model: null, ready: false });
  });

  it('refuses the first setup until the risk is accepted', async () => {
    const result = await cerebro().apply({ brain: 'groq', key: 'gsk_secret' }, () => {});
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/aviso/);
  });

  it('sets up OpenClaw, saves the key through stdin and picks the suggested model', async () => {
    const result = await cerebro().apply({ brain: 'groq', key: 'gsk_secret', acceptRisk: true }, (l) => lines.push(l));
    expect(result.ok, result.message).toBe(true);
    expect(result.status).toMatchObject({ configured: true, model: 'groq/openai/gpt-oss-120b', brain: 'groq', ready: true });
    const s = state();
    expect(s.lastKey).toBe('gsk_secret');
    // The key never appears in any command line.
    expect(s.calls.join('\n')).not.toContain('gsk_secret');
    expect(s.calls).toContainEqual(expect.stringMatching(/^onboard .*--auth-choice skip/));
    expect(lines).toContain('Guardando la clave…');
  });

  it('uses the model the user chose', async () => {
    const result = await cerebro().apply({ brain: 'gemini', key: 'AIza', model: 'google/gemini-4-argon', acceptRisk: true }, () => {});
    expect(result.ok, result.message).toBe(true);
    expect(result.status?.model).toBe('google/gemini-4-argon');
  });

  it('signs in to OpenRouter in the browser, stores the key it issues and keeps the best free model', async () => {
    const router = fakeOpenRouter();
    const urls: string[] = [];
    const result = await signingIn({ openUrl: router.openUrl, fetch: router.fetch }).apply(
      { brain: 'openrouter-free', acceptRisk: true },
      { line: (l) => lines.push(l), url: (u) => urls.push(u) },
    );
    expect(result.ok, result.message).toBe(true);
    expect(result.status).toMatchObject({ model: 'openrouter/z-ai/glm-5.3:free', brain: 'openrouter-free' });
    expect(router.opened[0]).toMatch(/^https:\/\/openrouter\.ai\/auth\?callback_url=http%3A%2F%2F127\.0\.0\.1%3A\d+/);
    expect(urls).toEqual(router.opened);
    const s = state();
    expect(s.lastKey).toBe('sk-or-v1-fake');
    expect(s.calls.join('\n')).not.toContain('sk-or-v1-fake');
    expect(s.calls).toContainEqual(expect.stringMatching(/^models scan .*--set-default/));
  });

  it('stops when OpenRouter comes back with something else', async () => {
    const router = fakeOpenRouter({ state: 'forged' });
    const result = await signingIn({ openUrl: router.openUrl, fetch: router.fetch }).apply({ brain: 'openrouter-free', acceptRisk: true }, () => {});
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/OpenRouter/);
    expect(state().providers).not.toContain('openrouter');
  });

  it('cancels a sign-in that waits for the browser', async () => {
    const c = signingIn({ openUrl: () => {} });
    const pending = c.apply({ brain: 'openrouter-free', acceptRisk: true }, (l) => lines.push(l));
    await vi.waitFor(() => expect(lines).toContain('Abriendo OpenRouter en el navegador…'), { timeout: 30_000 });
    c.cancel();
    expect(await pending).toEqual({ ok: false, message: 'Cancelado.' });
  });

  it('signs in to ChatGPT through OpenClaw in a hidden terminal', async () => {
    const urls: string[] = [];
    const result = await signingIn().apply({ brain: 'chatgpt-plan', acceptRisk: true }, { line: (l) => lines.push(l), url: (u) => urls.push(u) });
    expect(result.ok, result.message).toBe(true);
    expect(result.status).toMatchObject({ model: 'openai/gpt-6-astra', brain: 'chatgpt-plan', ready: true });
    expect(state().calls).toContainEqual('models auth login --provider openai --set-default');
    // Colours and box drawing are gone; the sign-in page is offered again.
    expect(lines).toContain('Browser will open for OpenAI authentication.');
    expect(urls).toEqual(['https://auth.openai.com/oauth/authorize?client=fake']);
  });

  it('cancels a ChatGPT sign-in that never comes back', async () => {
    process.env.FAKE_LOGIN = 'hang';
    try {
      const c = signingIn();
      const pending = c.apply({ brain: 'chatgpt-plan', acceptRisk: true }, (l) => lines.push(l));
      await vi.waitFor(() => expect(lines).toContain('Browser will open for OpenAI authentication.'), { timeout: 30_000 });
      c.cancel();
      expect(await pending).toEqual({ ok: false, message: 'Cancelado.' });
    } finally {
      delete process.env.FAKE_LOGIN;
    }
  });

  it('signs in to Claude Code and lets OpenClaw use the Claude plan from the first setup', async () => {
    const result = await signingIn().apply({ brain: 'claude-plan', acceptRisk: true }, (l) => lines.push(l));
    expect(result.ok, result.message).toBe(true);
    expect(result.status).toMatchObject({ configured: true, model: 'anthropic/claude-opus-5-5', brain: 'claude-plan', ready: true });
    const s = state();
    expect(s.claudeCalls).toEqual(['auth status --json', 'auth login --claudeai', 'auth status --json']);
    expect(s.calls).toContainEqual(expect.stringMatching(/^onboard .*--auth-choice anthropic-cli .*--install-daemon/));
    expect(s.calls.some((c: string) => c.includes('--auth-choice skip'))).toBe(false);
    expect(lines).toContain('Sesión iniciada en Claude.');
  });

  it('installs Claude Code first when it is missing', async () => {
    const marker = path.join(dir, 'claude-installed');
    const c = signingIn({
      locateClaude: async () => (fs.existsSync(marker) ? claudeLaunch : null),
      claudeInstaller: { command: process.execPath, args: ['-e', `require('fs').writeFileSync(${JSON.stringify(marker)}, ''); console.log('Claude Code installed')`] },
    });
    const result = await c.apply({ brain: 'claude-plan', acceptRisk: true }, (l) => lines.push(l));
    expect(result.ok, result.message).toBe(true);
    expect(lines).toContain('Instalando Claude Code, el programa oficial de Anthropic…');
    expect(lines).toContain('Claude Code installed');
  });

  it('connects a local Ollama, and explains when it is not running', async () => {
    const off = await cerebro().apply({ brain: 'ollama' }, () => {});
    expect(off.ok).toBe(false);
    expect(off.message).toMatch(/Ollama/);
    process.env.FAKE_OLLAMA = '1';
    const on = await cerebro().apply({ brain: 'ollama' }, () => {});
    expect(on.ok, on.message).toBe(true);
    expect(on.status?.model).toBe('ollama/gemma4:e4b');
  });

  it('asks to sign in first for other providers', async () => {
    const result = await cerebro().apply({ brain: 'other', acceptRisk: true }, () => {});
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/sesión/);
  });

  // Issue #21: systemd refuses a unit folder others can write to.
  it('says how to fix a folder that keeps the Gateway service from installing, before opening any browser', async () => {
    process.env.FAKE_DAEMON = 'unsafe';
    const router = fakeOpenRouter();
    const result = await signingIn({ openUrl: router.openUrl, fetch: router.fetch }).apply({ brain: 'openrouter-free', acceptRisk: true }, () => {});
    expect(result.ok).toBe(false);
    expect(result.message).toContain('/home/ana/.config/systemd/user');
    expect(result.message).toContain('chmod go-w "/home/ana/.config/systemd/user"');
    expect(result.message).not.toContain('Backup');
    expect(router.opened).toEqual([]);
    expect(state().configured).toBe(true);
  });

  it('installs the Gateway service a failed first setup left out, then signs in', async () => {
    process.env.FAKE_DAEMON = 'unsafe';
    await cerebro().apply({ brain: 'openrouter-free', acceptRisk: true }, () => {});
    expect((await cerebro().status()).running).toBe(false);
    delete process.env.FAKE_DAEMON;
    const router = fakeOpenRouter();
    const result = await signingIn({ openUrl: router.openUrl, fetch: router.fetch }).apply({ brain: 'openrouter-free', acceptRisk: true }, () => {});
    expect(result.ok, result.message).toBe(true);
    expect(result.message).toMatch(/^Listo/);
    expect(result.status).toMatchObject({ running: true, service: true });
    const s = state();
    expect(s.calls).toContain('gateway install --json');
    expect(s.calls.filter((c: string) => c.startsWith('onboard'))).toHaveLength(1);
    expect(s.lastKey).toBe('sk-or-v1-fake');
  });

  it('does not say it is ready while the Gateway cannot be installed', async () => {
    fs.writeFileSync(stateFile, JSON.stringify({ configured: true, service: false, model: 'groq/openai/gpt-oss-20b', providers: ['groq'], calls: [] }));
    process.env.FAKE_DAEMON = 'unsafe';
    const result = await cerebro().apply({ brain: 'groq' }, () => {});
    expect(result.ok).toBe(false);
    expect(result.message).toContain('chmod go-w');
    expect(state().calls).not.toContainEqual(expect.stringMatching(/^models set/));
  });

  it('does not say it is ready when the Gateway does not answer', async () => {
    fs.writeFileSync(stateFile, JSON.stringify({ configured: true, gatewayDown: true, model: 'groq/openai/gpt-oss-20b', providers: ['groq'], calls: [] }));
    const result = await cerebro().apply({ brain: 'groq' }, () => {});
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/Gateway de OpenClaw no responde/);
    expect(result.message).not.toMatch(/^Listo/);
    expect(state().calls).not.toContain('gateway install --json');
  });
});

describe('cerebro with a configured OpenClaw', () => {
  beforeEach(() => {
    fs.writeFileSync(stateFile, JSON.stringify({ configured: true, model: 'groq/openai/gpt-oss-20b', providers: ['groq', 'anthropic'], calls: [] }));
  });

  it('switches model without onboarding again or a new key', async () => {
    const result = await cerebro().apply({ brain: 'claude-key' }, () => {});
    expect(result.ok, result.message).toBe(true);
    expect(result.status?.model).toBe('anthropic/claude-sonnet-5-5');
    expect(state().calls.some((c: string) => c.startsWith('onboard'))).toBe(false);
  });

  it('moves to the Claude plan when Claude Code is already signed in, keeping the Gateway service', async () => {
    fs.writeFileSync(stateFile, JSON.stringify({ configured: true, model: 'groq/openai/gpt-oss-20b', providers: ['groq'], claudeLoggedIn: true, calls: [] }));
    const result = await signingIn().apply({ brain: 'claude-plan' }, () => {});
    expect(result.ok, result.message).toBe(true);
    expect(result.status).toMatchObject({ model: 'anthropic/claude-opus-5-5', brain: 'claude-plan' });
    const s = state();
    expect(s.claudeCalls).toEqual(['auth status --json']);
    expect(s.calls).toContainEqual(expect.stringMatching(/^onboard .*--auth-choice anthropic-cli .*--skip-daemon/));
  });

  it('needs a key for a provider without one', async () => {
    const result = await cerebro().apply({ brain: 'openai-key' }, () => {});
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/clave/);
  });

  it('lists the models of a provider that has credentials', async () => {
    expect(await cerebro().models('groq')).toContain('groq/openai/gpt-oss-120b');
    expect(await cerebro().models('openai-key')).toEqual([]);
  });

  it('opens a terminal for signing in, and says what to run when none opens', async () => {
    const opened: string[][] = [];
    const ok = new Cerebro({ locate: async () => launch, log: () => {}, platform: 'linux', detach: async (c, a) => (opened.push([c, ...a]), true) });
    expect((await ok.openTerminal({ brain: 'chatgpt-plan' })).ok).toBe(true);
    expect(opened[0].join(' ')).toContain('models auth login --provider openai');
    const none = new Cerebro({ locate: async () => launch, log: () => {}, platform: 'linux', detach: async () => false });
    const result = await none.openTerminal({ wizard: true });
    expect(result.ok).toBe(false);
    expect(result.message).toContain('onboard');
  });
});
