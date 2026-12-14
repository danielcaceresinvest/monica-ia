import { spawn } from 'node:child_process';
import { type OpenClawLaunch, cmdQuote } from './openclawLocate';

/** How to start one `openclaw …` command with a launch from locateOpenClaw. */
export function invocation(launch: OpenClawLaunch, args: string[]): { command: string; args: string[]; verbatim: boolean } {
  const all = [...launch.prefix, ...args];
  if (!launch.viaCmd) return { command: launch.command, args: all, verbatim: false };
  // Node refuses to spawn .cmd shims directly; cmd.exe runs them, with every argument quoted.
  const line = [launch.command, ...all].map(cmdQuote).join(' ');
  return { command: process.env.ComSpec ?? 'cmd.exe', args: ['/d', '/s', '/c', `"${line}"`], verbatim: true };
}

export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface RunOptions {
  /** Written to standard input, which is then closed (keys go this way, never on the command line). */
  input?: string;
  timeoutMs?: number;
  /** Each line of output as it arrives, for progress. */
  onLine?: (line: string) => void;
  /** Added to the environment. */
  env?: Record<string, string>;
  /** Stops the program. */
  signal?: AbortSignal;
  /**
   * Keeps standard input open, and empty, until the program exits: a sign-in in a hidden terminal
   * must never see an end of input, which it would take as Ctrl-D.
   */
  holdStdin?: boolean;
}

export type Runner = (command: string, args: string[], verbatim: boolean, options: RunOptions) => Promise<CliResult>;

/** Runs a program to the end and collects its output. Never rejects: a failure to start is code -1. */
export const spawnRunner: Runner = (command, args, verbatim, options) =>
  new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let partial = '';
    let settled = false;
    const done = (code: number) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (partial.trim()) options.onLine?.(partial.trim());
      resolve({ code, stdout, stderr });
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command, args, {
        windowsHide: true,
        windowsVerbatimArguments: verbatim,
        stdio: [options.input === undefined && !options.holdStdin ? 'ignore' : 'pipe', 'pipe', 'pipe'],
        env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', ...options.env },
      });
    } catch (error) {
      resolve({ code: -1, stdout: '', stderr: String(error) });
      return;
    }
    const timer = setTimeout(() => {
      child.kill();
      stderr += `\ntimed out after ${Math.round((options.timeoutMs ?? 0) / 1000)} s`;
      done(-1);
    }, options.timeoutMs ?? 120_000);
    const abort = () => {
      child.kill();
      stderr += '\ncancelled';
      done(-1);
    };
    if (options.signal?.aborted) abort();
    options.signal?.addEventListener('abort', abort, { once: true });
    child.on('close', () => options.signal?.removeEventListener('abort', abort));
    const lines = (text: string) => {
      if (!options.onLine) return;
      partial += text;
      const parts = partial.split(/\r?\n/);
      partial = parts.pop() ?? '';
      for (const line of parts) if (line.trim()) options.onLine(line.trim());
    };
    child.stdout?.on('data', (d: Buffer) => {
      stdout += d.toString('utf8');
      lines(d.toString('utf8'));
    });
    child.stderr?.on('data', (d: Buffer) => {
      stderr += d.toString('utf8');
      lines(d.toString('utf8'));
    });
    child.on('error', (error) => {
      stderr += String(error);
      done(-1);
    });
    // Helpers the program started may still hold its stdin; ending it lets them go too.
    child.on('exit', () => child.stdin?.end());
    child.on('close', (code) => done(code ?? -1));
    child.stdin?.on('error', () => {});
    if (options.input !== undefined) child.stdin?.end(options.input);
  });

/** `openclaw` as a command-line tool, found the same way the bridge finds it. */
export class OpenClawCli {
  constructor(
    private readonly locate: () => Promise<OpenClawLaunch | null>,
    private readonly runner: Runner = spawnRunner,
  ) {}

  /** Runs `openclaw <args>`; null when OpenClaw is not installed. */
  async run(args: string[], options: RunOptions = {}): Promise<CliResult | null> {
    const launch = await this.locate();
    if (!launch) return null;
    const call = invocation(launch, args);
    return this.runner(call.command, call.args, call.verbatim, options);
  }

  async launch(): Promise<OpenClawLaunch | null> {
    return this.locate();
  }
}
