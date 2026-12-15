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
  log: (message: string) => void;
}

/** `off` is the person's own decision: they turned the plugin off in OpenClaw, and it stays so. */
export type GuardState = 'on' | 'off' | 'failed' | 'no-openclaw';

interface Entry {
  enabled?: boolean;
  config?: { sessions?: string[] };
}

export async function ensureGuard({ run, source, session, wsl = false, log }: GuardOptions): Promise<GuardState> {
  const wanted = JSON.parse(fs.readFileSync(path.join(source, 'package.json'), 'utf8')).version as string;
  const loaded = async () => {
    const result = await run(['plugins', 'inspect', ID, '--json'], { timeoutMs: 60_000 });
    const plugin = parseJsonTail<{ plugin?: { version?: string; status?: string } }>(result?.stdout ?? '')?.plugin;
    return { found: result !== null, version: plugin?.status === 'loaded' ? plugin.version : undefined };
  };
  const settings = async () => parseJsonTail<Entry>((await run(['config', 'get', `plugins.entries.${ID}`, '--json'], { timeoutMs: 30_000 }))?.stdout ?? '');

  const entry = await settings();
  if (entry?.enabled === false) {
    log('guard: turned off in OpenClaw; leaving it so');
    return 'off';
  }
  const before = await loaded();
  if (!before.found) return 'no-openclaw';
  const listens = entry?.config?.sessions?.includes(session) === true;
  if (before.version === wanted && listens) return 'on';

  const step = async (args: string[]) => {
    const result = await run(args, { timeoutMs: 120_000 });
    if (result?.code !== 0) log(`guard: openclaw ${args[0]} ${args[1]} failed: ${`${result?.stdout ?? ''}\n${result?.stderr ?? ''}`.trim().slice(-400)}`);
    return result?.code === 0;
  };
  if (before.version !== wanted) {
    // --force: it comes from this app and not from OpenClaw's catalogue, and it may be replacing an older one.
    if (!(await step(['plugins', 'install', wsl ? wslPath(source) : source, '--force', '--accept-capabilities']))) return 'failed';
  }
  // Until this is saved it protects every conversation, which is the safe way round.
  if (!listens && !(await step(['config', 'set', `plugins.entries.${ID}.config.sessions`, JSON.stringify([session]), '--json']))) return 'failed';
  const after = await loaded();
  if (after.version !== wanted) {
    log(`guard: installed, but OpenClaw does not load it (${after.version ?? 'nothing'})`);
    return 'failed';
  }
  // The Gateway that is running loads it when it starts; --safe waits for whatever it is doing.
  if (!(await step(['gateway', 'restart', '--safe']))) return 'failed';
  log(`guard: ${wanted} protects ${session}`);
  return 'on';
}

/** `C:\Program Files\x` as WSL sees it. */
export function wslPath(file: string): string {
  const match = /^([a-z]):[\\/](.*)$/i.exec(file);
  return match ? `/mnt/${match[1].toLowerCase()}/${match[2].replace(/\\/g, '/')}` : file;
}
