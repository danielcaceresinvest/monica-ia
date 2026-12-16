import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { ensureGuard, wslPath } from '../../src/main/guard';

const source = path.resolve(__dirname, '../../../guard');
const session = 'agent:main:voz';

const wanted = JSON.parse(readFileSync(path.join(source, 'package.json'), 'utf8')).version as string;

interface Claw {
  version?: string;
  enabled?: boolean;
  sessions?: string[];
  /** What the Gateway loaded when it started; what is installed later waits for a restart. */
  running?: { version: string; sessions: string[] };
  breaks?: string;
  /** The Gateway comes back without the guard. */
  stubborn?: boolean;
}

/** An OpenClaw that remembers what it is told, with the answers of the real one (2026.9.4). */
function openclaw(state: Claw = {}) {
  const calls: string[][] = [];
  const run = async (args: string[]) => {
    calls.push(args);
    const name = args.slice(0, 2).join(' ');
    const reply = (code: number, body: unknown) => ({ code, stdout: JSON.stringify(body, null, 2), stderr: '' });
    if (state.breaks === name) return { code: 1, stdout: '', stderr: 'Reason: no' };
    if (name === 'plugins inspect')
      return state.version ? reply(0, { plugin: { id: 'monica-guard', version: state.version, status: 'loaded' } }) : reply(1, { ok: false, error: { message: 'Plugin not found: monica-guard.' } });
    if (name === 'config get') return state.enabled === undefined ? reply(1, { ok: false, error: { message: 'unset' } }) : reply(0, { enabled: state.enabled, config: { sessions: state.sessions } });
    if (name === 'gateway call') return state.running ? reply(0, state.running) : reply(1, { ok: false, error: { code: 'INVALID_REQUEST', message: 'unknown method: monica-guard.status' } });
    if (name === 'plugins install') Object.assign(state, { version: wanted, enabled: true });
    if (name === 'config set') state.sessions = JSON.parse(args[3]);
    if (name === 'gateway restart' && !state.stubborn) state.running = { version: state.version!, sessions: state.sessions ?? [] };
    return reply(0, {});
  };
  return { run, calls, state, did: () => calls.map((c) => c.slice(0, 2).join(' ')).filter((c) => !/inspect|get|call/.test(c)) };
}
const ensure = (claw: ReturnType<typeof openclaw>) => ensureGuard({ run: claw.run, source, session, patienceMs: 20, log: () => {} });

it('installs it, says which conversation is hers and restarts the Gateway', async () => {
  const claw = openclaw();
  expect(await ensure(claw)).toBe('on');
  expect(claw.did()).toEqual(['plugins install', 'config set', 'gateway restart']);
  expect(claw.calls.find((c) => c[1] === 'install')).toEqual(['plugins', 'install', source, '--force', '--accept-capabilities']);
  expect(claw.state.sessions).toEqual([session]);
  // The next time there is nothing to do.
  claw.calls.length = 0;
  expect(await ensure(claw)).toBe('on');
  expect(claw.did()).toEqual([]);
});

it('does not take installed for in force: a Gateway from before needs a restart', async () => {
  const claw = openclaw({ version: wanted, enabled: true, sessions: [session] });
  expect(await ensure(claw)).toBe('on');
  expect(claw.did()).toEqual(['gateway restart']);
  expect(await ensure(openclaw({ version: wanted, enabled: true, sessions: [session], stubborn: true }))).toBe('failed');
});

it('updates an older one and follows a change of conversation', async () => {
  const older = openclaw({ version: '0.9.0', enabled: true, sessions: [session], running: { version: '0.9.0', sessions: [session] } });
  expect(await ensure(older)).toBe('on');
  expect(older.did()).toEqual(['plugins install', 'gateway restart']);
  const moved = openclaw({ version: wanted, enabled: true, sessions: ['agent:main:otra'], running: { version: wanted, sessions: ['agent:main:otra'] } });
  expect(await ensure(moved)).toBe('on');
  expect(moved.did()).toEqual(['config set', 'gateway restart']);
});

it('respects the person who turned it off, and tells when it cannot', async () => {
  const off = openclaw({ version: wanted, enabled: false });
  expect(await ensure(off)).toBe('off');
  expect(off.did()).toEqual([]);
  for (const breaks of ['plugins install', 'config set', 'gateway restart']) expect(await ensure(openclaw({ breaks })), breaks).toBe('failed');
  expect(await ensureGuard({ run: async () => null, source, session, log: () => {} })).toBe('no-openclaw');
});

it('knows where WSL keeps the Windows disks', () => {
  expect(wslPath('C:\\Program Files\\VOLM Voice\\resources\\guard')).toBe('/mnt/c/Program Files/VOLM Voice/resources/guard');
  expect(wslPath('/opt/guard')).toBe('/opt/guard');
});
