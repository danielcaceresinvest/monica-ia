import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ACPUpdate } from '../../src/core';
import { OpenClawBridge } from '../../src/main/openclawBridge';
import { OpenClawCli } from '../../src/main/openclawCli';
import type { OpenClawLaunch } from '../../src/main/openclawLocate';
import { restoreSession } from '../../src/main/sessionRestore';

const fake = path.resolve(__dirname, '../../scripts/fake-openclaw.mjs');
const launch: OpenClawLaunch = { command: process.execPath, prefix: [fake], sessionCwd: process.cwd(), viaCmd: false, label: 'fake' };

function waitFor(check: () => boolean, ms = 3000): Promise<void> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const poll = () => {
      if (check()) return resolve();
      if (Date.now() - started > ms) return reject(new Error('timed out'));
      setTimeout(poll, 10);
    };
    poll();
  });
}

class Rig {
  logs: string[] = [];
  updates: ACPUpdate[] = [];
  done: [number, string][] = [];
  errors: [number, string][] = [];
  ups = 0;
  downs = 0;
  restores = 0;
  bridge: OpenClawBridge;

  constructor(locate: () => Promise<OpenClawLaunch | null> = async () => launch) {
    const log = (m: string) => this.logs.push(m);
    const cli = new OpenClawCli(locate);
    const restore = (key: string) => {
      this.restores++;
      return restoreSession((args, options) => cli.run(args, options), key, log);
    };
    this.bridge = new OpenClawBridge({ sessionKey: 'agent:main:voz', locate, log, restoreSession: restore, backoff: 50, maxBackoff: 200 });
    this.bridge.onUp = () => this.ups++;
    this.bridge.onDown = () => this.downs++;
    this.bridge.onUpdate = (u) => this.updates.push(u);
    this.bridge.onPromptDone = (id, reason) => this.done.push([id, reason]);
    this.bridge.onPromptError = (id, message) => this.errors.push([id, message]);
  }

  text(): string {
    return this.updates.map((u) => (u.type === 'agentChunk' ? u.text : '')).join('');
  }
}

let rigs: Rig[] = [];
function rig(locate?: () => Promise<OpenClawLaunch | null>): Rig {
  const r = new Rig(locate);
  rigs.push(r);
  return r;
}

afterEach(() => {
  for (const r of rigs) r.bridge.shutdown();
  rigs = [];
});

describe('OpenClaw bridge', () => {
  it('opens a session and streams an answer', async () => {
    const r = rig();
    r.bridge.start();
    await waitFor(() => r.ups === 1);
    expect(r.bridge.isUp).toBe(true);
    const id = r.bridge.prompt('¿qué tiempo hace?');
    expect(id).not.toBeNull();
    await waitFor(() => r.done.length === 1);
    expect(r.done[0]).toEqual([id, 'end_turn']);
    expect(r.updates.some((u) => u.type === 'toolCall' && u.kind === 'fetch')).toBe(true);
    expect(r.text()).toBe('En Sevilla hace sol, 33 grados y muy poca humedad. La mínima de esta noche ronda los 19.');
    expect(r.logs.some((l) => l.includes('fake openclaw ready: acp --session agent:main:voz --no-prefix-cwd'))).toBe(true);
  });

  it('refuses to prompt before the session is up', () => {
    const r = rig();
    expect(r.bridge.prompt('hola')).toBeNull();
  });

  it('drops late chunks after a cancel', async () => {
    const r = rig();
    r.bridge.start();
    await waitFor(() => r.ups === 1);
    r.bridge.prompt('algo lento');
    await waitFor(() => r.updates.length >= 2);
    r.bridge.cancel();
    const seen = r.updates.length;
    await waitFor(() => r.done.length === 1);
    expect(r.done[0][1]).toBe('cancelled');
    expect(r.updates.length).toBeLessThanOrEqual(seen + 1);
  });

  it('declines permission requests', async () => {
    const r = rig();
    r.bridge.start();
    await waitFor(() => r.ups === 1);
    r.bridge.prompt('pide permiso');
    await waitFor(() => r.done.length === 1);
    expect(r.text()).toBe('Permiso: cancelled.');
    expect(r.logs.some((l) => l.startsWith('acp request session/request_permission declined'))).toBe(true);
  });

  it('reports a crash, then reconnects', async () => {
    const r = rig();
    r.bridge.start();
    await waitFor(() => r.ups === 1);
    const id = r.bridge.prompt('muere');
    await waitFor(() => r.downs === 1);
    expect(r.errors).toEqual([[id, 'OpenClaw se ha desconectado']]);
    await waitFor(() => r.ups === 2);
    expect(r.bridge.isUp).toBe(true);
  });

  it('keeps retrying until OpenClaw appears', async () => {
    let installed = false;
    const r = rig(async () => (installed ? launch : null));
    r.bridge.start();
    await waitFor(() => r.logs.filter((l) => l === 'openclaw not found').length >= 2);
    installed = true;
    await waitFor(() => r.ups === 1, 5000);
  });

  describe('with the conversation archived', () => {
    const file = path.join(os.tmpdir(), `volm-bridge-${process.pid}.json`);
    const archive = (extra: object = {}) => {
      fs.writeFileSync(file, JSON.stringify({ configured: true, model: 'fake/eco', providers: ['fake'], calls: [], archived: true, ...extra }));
      process.env.FAKE_OPENCLAW_STATE = file;
    };
    afterEach(() => {
      delete process.env.FAKE_OPENCLAW_STATE;
      fs.rmSync(file, { force: true });
    });

    it('brings it back and answers the same prompt', async () => {
      archive();
      const r = rig();
      r.bridge.start();
      await waitFor(() => r.ups === 1);
      const id = r.bridge.prompt('hola');
      await waitFor(() => r.done.length === 1, 8000);
      expect(r.done).toEqual([[id, 'end_turn']]);
      expect(r.errors).toEqual([]);
      expect(r.text()).toContain('Has dicho: hola.');
      // The next one goes straight through.
      r.bridge.prompt('otra');
      await waitFor(() => r.done.length === 2);
      expect(r.restores).toBe(1);
    });

    it('reports the real reason, once, when it cannot', async () => {
      archive({ archiveStuck: true });
      const r = rig();
      r.bridge.start();
      await waitFor(() => r.ups === 1);
      const id = r.bridge.prompt('hola');
      await waitFor(() => r.errors.length === 1, 8000);
      expect(r.errors).toEqual([[id, 'Session "agent:main:voz" is archived. Restore it before starting new work.']]);
      expect(r.restores).toBe(1);
    });

    it('forgets a prompt cancelled while it comes back', async () => {
      archive();
      const r = rig();
      r.bridge.start();
      await waitFor(() => r.ups === 1);
      r.bridge.prompt('hola');
      await waitFor(() => r.restores === 1);
      r.bridge.cancel();
      await waitFor(() => r.logs.some((l) => l.includes('is back from the archive')), 8000);
      const id = r.bridge.prompt('otra');
      await waitFor(() => r.done.length === 1);
      expect(r.done).toEqual([[id, 'end_turn']]);
      expect(r.text()).not.toContain('hola');
      expect(r.text()).toContain('Has dicho: otra.');
    });
  });

  it('restarts on request', async () => {
    const r = rig();
    r.bridge.start();
    await waitFor(() => r.ups === 1);
    r.bridge.restart();
    await waitFor(() => r.downs === 1);
    await waitFor(() => r.ups === 2);
  });
});
