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

const BEST = 'openrouter/nvidia/nemotron-3.5-super-vl:free';
const SECOND = 'openrouter/meta/muse-ember-1.1:free';
/** The models Mónica asked a question to, in order. */
const asked = (s: { calls: string[] }) => s.calls.filter((c) => c.startsWith('infer ')).map((c) => /--model (\S+)/.exec(c)![1]);

let dir: string;
let stateFile: string;
const state = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'));
const lines: string[] = [];
/** No network in tests: OpenRouter's list of models cannot be read unless a test gives one. */
const offline = (async () => {
  throw new Error('offline');
}) as unknown as typeof fetch;
const listing = (...ids: string[]) =>
  (async () =>
    new Response(
      JSON.stringify({ data: ids.map((id) => ({ id, name: `Maker: ${id}`, context_length: 1e6, pricing: { prompt: '0', completion: '0' }, supported_parameters: ['tools'] })) }),
    )) as unknown as typeof fetch;
const cerebro = (found = true) =>
  new Cerebro({ locate: async () => (found ? launch : null), log: () => {}, platform: 'linux', detach: async () => true, gatewayWaitMs: 0, fetch: offline });

/** A Cerebro with a browser and an OpenRouter to sign in to. */
const signingIn = (extra: Partial<CerebroOptions> = {}) =>
  new Cerebro({ locate: async () => launch, log: () => {}, gatewayWaitMs: 0, fetch: offline, ...extra });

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

  it('signs in to OpenRouter in the browser, stores the key it issues and keeps the first free model that answers', async () => {
    const router = fakeOpenRouter();
    const urls: string[] = [];
    const result = await signingIn({ openUrl: router.openUrl, fetch: router.fetch }).apply(
      { brain: 'openrouter-free', acceptRisk: true },
      { line: (l) => lines.push(l), url: (u) => urls.push(u) },
    );
    expect(result.ok, result.message).toBe(true);
    expect(result.status).toMatchObject({ model: BEST, brain: 'openrouter-free', ready: true });
    expect(router.opened[0]).toMatch(/^https:\/\/openrouter\.ai\/auth\?callback_url=http%3A%2F%2F127\.0\.0\.1%3A\d+/);
    expect(urls).toEqual(router.opened);
    const s = state();
    expect(s.lastKey).toBe('sk-or-v1-fake');
    expect(s.calls.join('\n')).not.toContain('sk-or-v1-fake');
    // One question is enough: the free plan has 50 requests a day, and a scan would spend a good part.
    expect(asked(s)).toEqual([BEST]);
    expect(s.calls.some((c: string) => c.startsWith('models scan'))).toBe(false);
    expect(s.fallbacks).toEqual([SECOND, 'openrouter/free']);
  });

  it('moves on to the next free model when one is down', async () => {
    fs.writeFileSync(stateFile, JSON.stringify({ configured: true, model: null, providers: ['openrouter'], calls: [], down: [BEST], fallbacks: ['anthropic/claude-opus-5'] }));
    const result = await signingIn().apply({ brain: 'openrouter-free' }, (l) => lines.push(l));
    expect(result.ok, result.message).toBe(true);
    expect(result.status?.model).toBe(SECOND);
    expect(asked(state())).toEqual([BEST, SECOND]);
    // The paid model that was there as a fallback is gone.
    expect(state().fallbacks).toEqual([BEST, 'openrouter/free']);
  });

  it('says so when the free requests of the day are used up', async () => {
    fs.writeFileSync(stateFile, JSON.stringify({ configured: true, model: 'groq/openai/gpt-oss-20b', providers: ['openrouter', 'groq'], calls: [], limited: true }));
    const result = await signingIn().apply({ brain: 'openrouter-free' }, () => {});
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/50 peticiones al día/);
    // The other models would say the same.
    expect(asked(state())).toEqual([BEST]);
    // The brain that worked stays.
    expect(state().model).toBe('groq/openai/gpt-oss-20b');
  });

  it('changes to the free model the user picks in the menu, and leaves free fallbacks as they are', async () => {
    const ultra = 'openrouter/nvidia/nemotron-3-ultra-550b-a55b:free';
    fs.writeFileSync(stateFile, JSON.stringify({ configured: true, model: BEST, providers: ['openrouter'], calls: [], fallbacks: [SECOND, 'openrouter/free'] }));
    expect(await signingIn().current()).toEqual({ model: BEST, connected: true });
    const result = await signingIn().apply({ brain: 'openrouter-free', model: ultra }, () => {});
    expect(result.ok, result.message).toBe(true);
    expect(result.status?.model).toBe(ultra);
    expect(asked(state())).toEqual([ultra]);
    expect(state().calls.some((c: string) => c.startsWith('models fallbacks'))).toBe(false);
  });

  it('stays with the model in use when the one picked is busy, without blaming the quota', async () => {
    fs.writeFileSync(stateFile, JSON.stringify({ configured: true, model: BEST, providers: ['openrouter'], calls: [], down: [SECOND] }));
    const result = await signingIn().apply({ brain: 'openrouter-free', model: SECOND }, () => {});
    expect(result).toMatchObject({ ok: false, message: 'Muse Ember 1.1 no contesta ahora mismo. Prueba otro modelo, o este más tarde.' });
    expect(state().model).toBe(BEST);
  });

  it('refuses a paid model', async () => {
    fs.writeFileSync(stateFile, JSON.stringify({ configured: true, model: BEST, providers: ['openrouter'], calls: [] }));
    expect((await signingIn().apply({ brain: 'openrouter-free', model: 'openrouter/deepseek/deepseek-v4.1-flash' }, () => {})).ok).toBe(false);
    expect(state().model).toBe(BEST);
  });

  it('starts with a free DeepSeek when OpenRouter has one, and skips models it no longer has', async () => {
    fs.writeFileSync(stateFile, JSON.stringify({ configured: true, model: null, providers: ['openrouter'], calls: [], down: ['openrouter/deepseek/deepseek-v4.1-flash:free'] }));
    const fetch = listing('meta/muse-ember-1.1:free', 'deepseek/deepseek-v4.1-flash:free');
    const result = await signingIn({ fetch }).apply({ brain: 'openrouter-free' }, () => {});
    expect(result.ok, result.message).toBe(true);
    expect(asked(state())).toEqual(['openrouter/deepseek/deepseek-v4.1-flash:free', SECOND]);
  });

  it('signs in again when the saved access no longer works', async () => {
    fs.writeFileSync(stateFile, JSON.stringify({ configured: true, model: null, providers: ['openrouter'], calls: [], lastKey: 'old', staleKey: 'old' }));
    const router = fakeOpenRouter();
    const result = await signingIn({ openUrl: router.openUrl, fetch: router.fetch }).apply({ brain: 'openrouter-free' }, () => {});
    expect(result.ok, result.message).toBe(true);
    expect(router.opened).toHaveLength(1);
    expect(state().lastKey).toBe('sk-or-v1-fake');
    expect(asked(state())).toEqual([BEST, BEST]);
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

  it('connects a local Ollama, and explains when it is not running', async () => {
    const off = await cerebro().apply({ brain: 'ollama' }, () => {});
    expect(off.ok).toBe(false);
    expect(off.message).toMatch(/Ollama/);
    process.env.FAKE_OLLAMA = '1';
    const on = await cerebro().apply({ brain: 'ollama' }, () => {});
    expect(on.ok, on.message).toBe(true);
    expect(on.status?.model).toBe('ollama/gemma4:e4b');
    // Nothing leaves the computer: no online model is left to step in.
    expect(state().calls).toContain('models fallbacks clear');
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
    fs.writeFileSync(stateFile, JSON.stringify({ configured: true, model: 'groq/openai/gpt-oss-20b', providers: ['groq', 'google'], calls: [] }));
  });

  it('switches model without onboarding again or a new key', async () => {
    const result = await cerebro().apply({ brain: 'gemini' }, () => {});
    expect(result.ok, result.message).toBe(true);
    expect(result.status?.model).toBe('google/gemini-3.8-flash');
    expect(state().calls.some((c: string) => c.startsWith('onboard'))).toBe(false);
  });

  // Found on a real Mac: every brain chosen was ignored, because the agent had a model of its own.
  it('sees the model set on the agent, and removes it when another brain is chosen', async () => {
    fs.writeFileSync(stateFile, JSON.stringify({ configured: true, model: 'groq/openai/gpt-oss-20b', agentModel: 'anthropic/claude-sonnet-5', providers: ['openrouter', 'groq'], calls: [] }));
    expect(await cerebro().status()).toMatchObject({ model: 'anthropic/claude-sonnet-5', brain: null, pinned: true });
    const result = await signingIn().apply({ brain: 'openrouter-free' }, () => {});
    expect(result.ok, result.message).toBe(true);
    expect(result.status).toMatchObject({ model: BEST, brain: 'openrouter-free', pinned: false, ready: true });
    expect(state().agentModel).toBeUndefined();
  });

  it('leaves the configuration alone when no model is set on the agent, or the agent is unknown', async () => {
    const other = new Cerebro({ locate: async () => launch, log: () => {}, gatewayWaitMs: 0, agent: () => 'otro' });
    expect(await other.status()).toMatchObject({ model: 'groq/openai/gpt-oss-20b', pinned: false, ready: true });
    expect((await other.apply({ brain: 'gemini' }, () => {})).ok).toBe(true);
    expect(state().calls.some((c: string) => c.startsWith('config '))).toBe(false);
  });

  it('needs a key for a provider without one', async () => {
    fs.writeFileSync(stateFile, JSON.stringify({ configured: true, model: null, providers: [], calls: [] }));
    const result = await cerebro().apply({ brain: 'groq' }, () => {});
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/clave/);
  });

  it('lists the models of a provider that has credentials', async () => {
    expect(await cerebro().models('groq')).toContain('groq/openai/gpt-oss-120b');
    expect(await cerebro().models('no-existe')).toEqual([]);
  });

  it('opens the OpenClaw assistant in a terminal, and says what to run when none opens', async () => {
    const opened: string[][] = [];
    const ok = new Cerebro({ locate: async () => launch, log: () => {}, platform: 'linux', detach: async (c, a) => (opened.push([c, ...a]), true) });
    expect((await ok.openTerminal()).ok).toBe(true);
    expect(opened[0].join(' ')).toContain('onboard');
    const none = new Cerebro({ locate: async () => launch, log: () => {}, platform: 'linux', detach: async () => false });
    const result = await none.openTerminal();
    expect(result.ok).toBe(false);
    expect(result.message).toContain('onboard');
  });
});
