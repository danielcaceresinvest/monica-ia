import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Cerebro } from '../../src/main/cerebro';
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
  new Cerebro({ locate: async () => (found ? launch : null), log: () => {}, platform: 'linux', detach: async () => true });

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

  it('lets OpenClaw test the free OpenRouter models and keep the best', async () => {
    const result = await cerebro().apply({ brain: 'openrouter-free', key: 'sk-or', acceptRisk: true }, () => {});
    expect(result.ok, result.message).toBe(true);
    expect(result.status?.model).toBe('openrouter/z-ai/glm-5.3:free');
    expect(state().calls).toContainEqual(expect.stringMatching(/^models scan .*--set-default/));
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

  it('asks to sign in first for subscriptions', async () => {
    const result = await cerebro().apply({ brain: 'claude-plan', acceptRisk: true }, () => {});
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/sesión/);
  });
});

describe('cerebro with a configured OpenClaw', () => {
  beforeEach(() => {
    fs.writeFileSync(stateFile, JSON.stringify({ configured: true, model: 'groq/openai/gpt-oss-20b', providers: ['groq', 'anthropic'], calls: [] }));
  });

  it('switches model without onboarding again or a new key', async () => {
    const result = await cerebro().apply({ brain: 'claude-plan' }, () => {});
    expect(result.ok, result.message).toBe(true);
    expect(result.status?.model).toBe('anthropic/claude-sonnet-5-5');
    expect(state().calls.some((c: string) => c.startsWith('onboard'))).toBe(false);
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
    expect((await ok.openTerminal({ brain: 'claude-plan' })).ok).toBe(true);
    expect(opened[0].join(' ')).toContain('models auth login --provider anthropic');
    const none = new Cerebro({ locate: async () => launch, log: () => {}, platform: 'linux', detach: async () => false });
    const result = await none.openTerminal({ wizard: true });
    expect(result.ok).toBe(false);
    expect(result.message).toContain('onboard');
  });
});
