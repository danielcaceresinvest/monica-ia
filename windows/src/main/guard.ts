// Puts Mónica's guard (the `guard` folder of the repository) in OpenClaw and keeps it up to date: the
// plugin that stops every deletion until the person says yes. Without it, asking first is only
// something the model has been told to do.
import fs from 'node:fs';
import path from 'node:path';
import { parseJsonTail } from './brains';
import type { CliResult, RunOptions } from './openclawCli';

const ID = 'monica-guard';

export interface GuardOptions {
  run: (args: string[], options?: RunOptions) => Promise<CliResult | null>;
  /** The folder with the plugin this version of the app carries. */
  source: string;
  /** Mónica's conversation; the guard leaves the others alone. */
  session: string;
  /** OpenClaw runs inside WSL, where the Windows disks are under /mnt. */
  wsl?: boolean;
  /** How long the Gateway has to come back with the guard in it. It first finishes what it is doing. */
  patienceMs?: number;
  log: (message: string) => void;
}

/** `off` is the person's own decision: they turned the plugin off in OpenClaw, and it stays so. */
export type GuardState = 'on' | 'off' | 'failed' | 'no-openclaw';

interface Entry {
  enabled?: boolean;
  config?: { sessions?: string[] };
}

export async function ensureGuard({ run, source, session, wsl = false, patienceMs = 120_000, log }: GuardOptions): Promise<GuardState> {
  const wanted = JSON.parse(fs.readFileSync(path.join(source, 'package.json'), 'utf8')).version as string;
  const entry = parseJsonTail<Entry>((await run(['config', 'get', `plugins.entries.${ID}`, '--json'], { timeoutMs: 30_000 }))?.stdout ?? '');
  if (entry?.enabled === false) {
    log('guard: turned off in OpenClaw; leaving it so');
    return 'off';
  }
  // The guard itself answers, from inside the Gateway that is running: the only proof that it is in force.
  const inForce = async () => {
    const result = await run(['gateway', 'call', `${ID}.status`, '--json'], { timeoutMs: 30_000 });
    const status = parseJsonTail<{ version?: string; sessions?: string[] }>(result?.stdout ?? '');
    return status?.version === wanted && status.sessions?.includes(session) === true;
  };
  if (await inForce()) return 'on';

  const found = await run(['plugins', 'inspect', ID, '--json'], { timeoutMs: 60_000 });
  if (!found) return 'no-openclaw';
  const plugin = parseJsonTail<{ plugin?: { version?: string; status?: string } }>(found.stdout)?.plugin;
  const step = async (args: string[]) => {
    const result = await run(args, { timeoutMs: 120_000 });
    if (result?.code !== 0) log(`guard: openclaw ${args[0]} ${args[1]} failed: ${`${result?.stdout ?? ''}\n${result?.stderr ?? ''}`.trim().slice(-400)}`);
    return result?.code === 0;
  };
  if (plugin?.version !== wanted || plugin.status !== 'loaded') {
    // --force: it comes from this app and not from OpenClaw's catalogue, and it may be replacing an older one.
    if (!(await step(['plugins', 'install', wsl ? wslPath(source) : source, '--force', '--accept-capabilities']))) return 'failed';
  }
  // Until this is saved it protects every conversation, which is the safe way round.
  const listens = entry?.config?.sessions?.includes(session) === true;
  if (!listens && !(await step(['config', 'set', `plugins.entries.${ID}.config.sessions`, JSON.stringify([session]), '--json']))) return 'failed';
  // A Gateway loads its plugins when it starts; --safe waits for whatever it is doing.
  log('guard: restarting the Gateway to put it in force');
  if (!(await step(['gateway', 'restart', '--safe']))) return 'failed';
  for (const until = Date.now() + patienceMs; ; await new Promise((resolve) => setTimeout(resolve, Math.min(3000, patienceMs / 4)))) {
    if (await inForce()) break;
    if (Date.now() < until) continue;
    log('guard: installed, but the Gateway does not run it');
    return 'failed';
  }
  log(`guard: ${wanted} protects ${session}`);
  return 'on';
}

/** `C:\Program Files\x` as WSL sees it. */
export function wslPath(file: string): string {
  const match = /^([a-z]):[\\/](.*)$/i.exec(file);
  return match ? `/mnt/${match[1].toLowerCase()}/${match[2].replace(/\\/g, '/')}` : file;
}
