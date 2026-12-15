import { type ChildProcessWithoutNullStreams, spawn as nodeSpawn, spawnSync } from 'node:child_process';
import { ACPCodec, type ACPInbound, type ACPUpdate, type JSONObject } from '../core';
import { invocation } from './openclawCli';
import type { OpenClawLaunch } from './openclawLocate';
import { isArchivedError } from './sessionRestore';

export interface BridgeOptions {
  sessionKey: string;
  /** Extra arguments for `openclaw acp`, such as `--url` and `--token-file` for a remote Gateway. */
  extraArgs?: string[];
  /** Finds the program each time it (re)launches, so installing OpenClaw later just works. */
  locate: () => Promise<OpenClawLaunch | null>;
  log: (message: string) => void;
  /** Brings an archived conversation back; resolves true when it can be used again. */
  restoreSession?: (sessionKey: string) => Promise<boolean>;
  spawn?: typeof nodeSpawn;
  platform?: NodeJS.Platform;
  /** First retry delay in ms; doubles up to `maxBackoff`. */
  backoff?: number;
  maxBackoff?: number;
}

type Handler = (inbound: ACPInbound) => void;

/** Keeps one `openclaw acp` process alive and speaks ACP with it. */
export class OpenClawBridge {
  onUp: () => void = () => {};
  onDown: () => void = () => {};
  onUpdate: (update: ACPUpdate) => void = () => {};
  onPromptDone: (promptId: number, stopReason: string) => void = () => {};
  onPromptError: (promptId: number, message: string) => void = () => {};

  isUp = false;
  private child: ChildProcessWithoutNullStreams | null = null;
  private pending = Buffer.alloc(0);
  private nextId = 1;
  private handlers = new Map<number, Handler>();
  private sessionId: string | null = null;
  private activePrompt: number | null = null;
  /** A cancelled prompt whose late updates must be dropped until its response arrives. */
  private cancelledPrompt: number | null = null;
  /** The prompt waiting for its conversation to come back from the archive. */
  private restoringPrompt: number | null = null;
  private delay: number;
  private stopped = false;
  private relaunchTimer: NodeJS.Timeout | null = null;
  private launching = false;

  private readonly spawn: typeof nodeSpawn;
  private readonly platform: NodeJS.Platform;

  constructor(private options: BridgeOptions) {
    this.spawn = options.spawn ?? nodeSpawn;
    this.platform = options.platform ?? process.platform;
    this.delay = options.backoff ?? 1000;
  }

  start(): void {
    this.stopped = false;
    void this.launch();
  }

  /** New session key or arguments; they take effect at the next launch (call restart). */
  configure(sessionKey: string, extraArgs: string[]): void {
    this.options.sessionKey = sessionKey;
    this.options.extraArgs = extraArgs;
  }

  restart(): void {
    this.options.log('acp restart requested');
    if (this.child) this.kill(this.child);
    else this.relaunchNow();
  }

  shutdown(): void {
    this.stopped = true;
    if (this.relaunchTimer) clearTimeout(this.relaunchTimer);
    this.relaunchTimer = null;
    if (this.child) this.kill(this.child);
  }

  /** Returns the prompt id, or null when there is no session yet. */
  prompt(text: string): number | null {
    if (!this.sessionId || !this.isUp) return null;
    const id: number = this.request('session/prompt', ACPCodec.textPrompt(this.sessionId, text), (inbound) => {
      if (inbound.type !== 'response') return;
      const reason = inbound.error ? ACPCodec.errorReason(inbound.error) : '';
      if (this.activePrompt === id && this.options.restoreSession && isArchivedError(reason)) {
        void this.retryRestored(id, text, reason);
      } else {
        this.settle(id, inbound);
      }
    });
    this.activePrompt = id;
    return id;
  }

  /** The conversation was archived: brings it back and asks again, once, under the same prompt id. */
  private async retryRestored(id: number, text: string, reason: string): Promise<void> {
    this.options.log(`acp prompt refused: ${reason}`);
    this.restoringPrompt = id;
    const restored = (await this.options.restoreSession?.(this.options.sessionKey).catch(() => false)) ?? false;
    if (this.restoringPrompt === id) this.restoringPrompt = null;
    // Cancelled meanwhile, or the process went away and already reported it.
    if (this.activePrompt !== id) return;
    if (!restored || !this.sessionId) {
      this.activePrompt = null;
      this.onPromptError(id, reason);
      return;
    }
    this.request('session/prompt', ACPCodec.textPrompt(this.sessionId, text), (inbound) => this.settle(id, inbound));
  }

  /** The agent finished with a prompt, well or badly. */
  private settle(id: number, inbound: ACPInbound): void {
    if (inbound.type !== 'response') return;
    if (this.activePrompt === id) this.activePrompt = null;
    if (this.cancelledPrompt === id) this.cancelledPrompt = null;
    if (inbound.error) {
      this.onPromptError(id, ACPCodec.errorReason(inbound.error));
    } else {
      const reason = inbound.result?.stopReason;
      this.onPromptDone(id, typeof reason === 'string' ? reason : 'end_turn');
    }
  }

  cancel(): void {
    if (!this.sessionId || this.activePrompt === null) return;
    if (this.activePrompt === this.restoringPrompt) {
      // Nothing is running yet: forgetting it is enough.
      this.activePrompt = null;
      return;
    }
    this.cancelledPrompt = this.activePrompt;
    this.activePrompt = null;
    this.write(ACPCodec.notification('session/cancel', { sessionId: this.sessionId }));
  }

  // MARK: - Process

  private async launch(): Promise<void> {
    if (this.stopped || this.launching || this.child) return;
    this.launching = true;
    let launch: OpenClawLaunch | null = null;
    try {
      launch = await this.options.locate();
    } catch (error) {
      this.options.log(`openclaw lookup failed: ${String(error)}`);
    }
    this.launching = false;
    if (this.stopped || this.child) return;
    if (!launch) {
      this.options.log('openclaw not found');
      this.scheduleRelaunch();
      return;
    }

    const acpArgs = ['acp', '--session', this.options.sessionKey, '--no-prefix-cwd', ...(this.options.extraArgs ?? [])];
    const { command, args, verbatim } = invocation(launch, acpArgs);

    let child: ChildProcessWithoutNullStreams;
    try {
      child = this.spawn(command, args, {
        cwd: launch.sessionCwd.startsWith('/') && this.platform === 'win32' ? undefined : launch.sessionCwd,
        env: process.env,
        stdio: 'pipe',
        windowsHide: true,
        windowsVerbatimArguments: verbatim,
      });
    } catch (error) {
      this.options.log(`acp launch failed: ${String(error)}`);
      this.scheduleRelaunch();
      return;
    }
    this.child = child;
    this.pending = Buffer.alloc(0);
    child.stdout.on('data', (data: Buffer) => this.consume(data));
    child.stderr.on('data', (data: Buffer) => {
      const text = data.toString('utf8').trim();
      if (text) this.options.log(`acp stderr: ${text}`);
    });
    child.stdin.on('error', (error) => this.options.log(`acp stdin: ${error.message}`));
    child.on('error', (error) => {
      this.options.log(`acp process error: ${error.message}`);
      if (child.exitCode === null && child.pid === undefined) this.exited(child, -1);
    });
    child.on('exit', (code, signal) => this.exited(child, code ?? (signal ? -1 : 0)));
    this.options.log(`acp launched (${this.options.sessionKey}) via ${launch.label}`);

    const sessionCwd = launch.sessionCwd;
    this.request('initialize', { protocolVersion: 1, clientCapabilities: {} }, () => {
      this.request('session/new', { cwd: sessionCwd, mcpServers: [] }, (inbound) => {
        if (inbound.type !== 'response' || inbound.error || typeof inbound.result?.sessionId !== 'string') {
          this.options.log('acp session/new failed');
          if (this.child === child) this.kill(child);
          return;
        }
        this.sessionId = inbound.result.sessionId;
        this.isUp = true;
        this.delay = this.options.backoff ?? 1000;
        this.options.log(`acp session ${this.sessionId}`);
        this.onUp();
      });
    });
  }

  private exited(child: ChildProcessWithoutNullStreams, status: number): void {
    if (this.child !== child) return;
    this.options.log(`acp exited (${status})`);
    const wasUp = this.isUp;
    this.isUp = false;
    this.sessionId = null;
    this.child = null;
    this.cancelledPrompt = null;
    const prompt = this.activePrompt;
    this.activePrompt = null;
    this.handlers.clear();
    if (prompt !== null) this.onPromptError(prompt, 'OpenClaw se ha desconectado');
    if (wasUp) this.onDown();
    this.scheduleRelaunch();
  }

  private scheduleRelaunch(): void {
    if (this.stopped || this.relaunchTimer) return;
    const delay = this.delay;
    this.delay = Math.min(this.delay * 2, this.options.maxBackoff ?? 30_000);
    this.relaunchTimer = setTimeout(() => {
      this.relaunchTimer = null;
      void this.launch();
    }, delay);
  }

  private relaunchNow(): void {
    if (this.relaunchTimer) clearTimeout(this.relaunchTimer);
    this.relaunchTimer = null;
    this.delay = this.options.backoff ?? 1000;
    void this.launch();
  }

  /** Closing stdin lets the agent exit cleanly; the whole tree goes if it does not (cmd.exe → node). */
  private kill(child: ChildProcessWithoutNullStreams): void {
    child.stdin.end();
    const pid = child.pid;
    setTimeout(() => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      if (this.platform === 'win32' && pid !== undefined) {
        spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
      } else {
        child.kill('SIGTERM');
      }
    }, 800);
  }

  // MARK: - JSON-RPC

  private request(method: string, params: JSONObject, handler: Handler): number {
    const id = this.nextId++;
    this.handlers.set(id, handler);
    this.write(ACPCodec.request(id, method, params));
    return id;
  }

  private write(line: string): void {
    const stdin = this.child?.stdin;
    if (stdin && stdin.writable) stdin.write(line);
  }

  private consume(data: Buffer): void {
    this.pending = Buffer.concat([this.pending, data]);
    for (;;) {
      const newline = this.pending.indexOf(0x0a);
      if (newline < 0) break;
      const raw = this.pending.subarray(0, newline).toString('utf8');
      this.pending = this.pending.subarray(newline + 1);
      const inbound = ACPCodec.decode(raw);
      if (!inbound) continue;
      switch (inbound.type) {
        case 'response': {
          const handler = this.handlers.get(inbound.id);
          this.handlers.delete(inbound.id);
          handler?.(inbound);
          break;
        }
        case 'update':
          if (this.cancelledPrompt === null) this.onUpdate(inbound.update);
          break;
        case 'request':
          // Tools run directly under the agent runtime, so this should not happen. Never approve silently.
          this.options.log(`acp request ${inbound.method} declined: ${JSON.stringify(inbound.params)}`);
          this.write(ACPCodec.response(inbound.id, { outcome: { outcome: 'cancelled' } }));
          break;
        case 'notification':
          break;
      }
    }
  }
}
