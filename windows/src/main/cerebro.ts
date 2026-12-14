// Sets up Mónica's brain through the `openclaw` command: installs OpenClaw, does its first setup,
// saves a provider key and picks the model. Everything goes through OpenClaw's own commands, so its
// configuration stays OpenClaw's: Mónica never edits openclaw.json.
import { spawn } from 'node:child_process';
import type { ApplyRequest, ApplyResult, CerebroStatus } from '../shared/cerebroBridge';
import {
  type Brain,
  brainForModel,
  claudeArgs,
  credentialOf,
  findBrain,
  gatewayState,
  modelIds,
  ollamaArgs,
  onboardArgs,
  parseJsonTail,
  serviceProblem,
  pickModel,
} from './brains';
import path from 'node:path';
import { claudeInstaller, claudeSignedIn, locateClaude } from './claudeCode';
import { type CliResult, OpenClawCli, type Runner, invocation, spawnRunner } from './openclawCli';
import { SignInError, openRouterSignIn, terminalLines, terminalRun, urlIn } from './signIn';
import { type OpenClawLaunch, cmdQuote } from './openclawLocate';
import { shellLine } from './shell';

export { shellLine };

const INSTALL_SH = 'https://openclaw.ai/install-cli.sh';
const INSTALL_PS1 = 'https://openclaw.ai/install.ps1';

/** The official installer for this system: rootless on macOS and Linux, PowerShell on Windows. */
export function installerCommand(platform: NodeJS.Platform): { command: string; args: string[] } {
  if (platform === 'win32') {
    return {
      command: 'powershell.exe',
      args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', `& ([scriptblock]::Create((iwr -useb ${INSTALL_PS1}))) -NoOnboard`],
    };
  }
  // install-cli.sh puts Node and OpenClaw in ~/.openclaw, without sudo, and never starts onboarding.
  return { command: '/bin/bash', args: ['-c', `curl -fsSL --proto '=https' --tlsv1.2 ${INSTALL_SH} | bash`] };
}


/** How to show an interactive `openclaw …` command in a terminal window on each system. */
export function terminalCommands(platform: NodeJS.Platform, line: string): { command: string; args: string[]; verbatim?: boolean }[] {
  if (platform === 'darwin') {
    const script = `tell application "Terminal"\nactivate\ndo script "${line.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"\nend tell`;
    return [{ command: 'osascript', args: ['-e', script] }];
  }
  if (platform === 'win32') {
    // `start` opens a new console; `cmd /k` keeps it open so the user can read the result.
    return [{ command: process.env.ComSpec ?? 'cmd.exe', args: ['/d', '/c', `start "OpenClaw" cmd /k ${line}`], verbatim: true }];
  }
  const held = `${line}; echo; read -r -p 'Pulsa Intro para cerrar' _`;
  return [
    { command: 'x-terminal-emulator', args: ['-e', 'bash', '-c', held] },
    { command: 'gnome-terminal', args: ['--', 'bash', '-c', held] },
    { command: 'konsole', args: ['-e', 'bash', '-c', held] },
    { command: 'xfce4-terminal', args: ['-x', 'bash', '-c', held] },
    { command: 'xterm', args: ['-e', 'bash', '-c', held] },
  ];
}

export interface CerebroOptions {
  locate: () => Promise<OpenClawLaunch | null>;
  log: (message: string) => void;
  platform?: NodeJS.Platform;
  runner?: Runner;
  /** Opens a program without waiting for it; resolves false when it could not start. */
  detach?: (command: string, args: string[], verbatim: boolean) => Promise<boolean>;
  /** Opens a web page in the user's browser (the OpenRouter sign-in). */
  openUrl?: (url: string) => Promise<void> | void;
  /** For OpenRouter's key exchange; tests replace it. */
  fetch?: typeof fetch;
  /** How long to wait between checks for a Gateway that was just installed (tests use 0). */
  gatewayWaitMs?: number;
  /** Finds Claude Code. */
  locateClaude?: () => Promise<OpenClawLaunch | null>;
  /** Anthropic's installer for Claude Code; tests replace it. */
  claudeInstaller?: { command: string; args: string[] };
}

/** Lines of progress and, for sign-ins, the page to open again if the browser did not open. */
export interface CerebroEvents {
  line: (line: string) => void;
  url?: (url: string) => void;
}

const detachSpawn = (command: string, args: string[], verbatim: boolean) =>
  new Promise<boolean>((resolve) => {
    try {
      const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: verbatim });
      child.once('error', () => resolve(false));
      child.once('spawn', () => {
        child.unref();
        resolve(true);
      });
    } catch {
      resolve(false);
    }
  });

export class Cerebro {
  private readonly cli: OpenClawCli;
  private readonly platform: NodeJS.Platform;
  private readonly runner: Runner;
  private readonly detach: NonNullable<CerebroOptions['detach']>;
  /** Only one setup command at a time: OpenClaw locks its own state. */
  private busy = false;
  /** Stops the setup in progress (a sign-in waiting for the browser, mostly). */
  private abort: AbortController | null = null;

  constructor(private readonly options: CerebroOptions) {
    this.runner = options.runner ?? spawnRunner;
    this.cli = new OpenClawCli(options.locate, this.runner);
    this.platform = options.platform ?? process.platform;
    this.detach = options.detach ?? detachSpawn;
  }

  async status(): Promise<CerebroStatus> {
    const launch = await this.cli.launch();
    if (!launch) return { found: false, configured: false, running: false, service: false, model: null, brain: null, ready: false, providers: [] };
    const [version, gateway, models] = await Promise.all([
      this.cli.run(['--version'], { timeoutMs: 30_000 }),
      this.cli.run(['gateway', 'status', '--json'], { timeoutMs: 30_000 }),
      this.cli.run(['models', 'status', '--json'], { timeoutMs: 30_000 }),
    ]);
    const state = gatewayState(parseJsonTail(gateway?.stdout ?? ''));
    const info = parseJsonTail<{ resolvedDefault?: string | null; auth?: { providers?: { provider?: string }[] } }>(models?.stdout ?? '');
    const model = info?.resolvedDefault ?? null;
    const providers = (info?.auth?.providers ?? []).map((p) => p.provider ?? '').filter(Boolean);
    let ready = false;
    if (model && state.configured) {
      const check = await this.cli.run(['models', 'status', '--check'], { timeoutMs: 60_000 });
      ready = check?.code === 0;
    }
    return {
      found: true,
      label: launch.label,
      version: version?.stdout.trim().split('\n').pop()?.replace(/^OpenClaw\s+/, '') || undefined,
      configured: state.configured,
      running: state.running,
      service: state.service,
      model,
      brain: brainForModel(model, providers)?.id ?? null,
      ready,
      providers,
    };
  }

  /** Runs OpenClaw's official installer, reporting its output line by line. */
  async install(onLine: (line: string) => void): Promise<ApplyResult> {
    if (this.busy) return { ok: false, message: 'Ya hay una instalación en marcha.' };
    this.busy = true;
    try {
      const { command, args } = installerCommand(this.platform);
      this.options.log(`openclaw install: ${command} ${args.join(' ')}`);
      const result = await this.runner(command, args, false, { onLine, timeoutMs: 20 * 60_000 });
      this.options.log(`openclaw install exited ${result.code}`);
      if (result.code !== 0) return { ok: false, message: failure('No se pudo instalar OpenClaw', result) };
      if (!(await this.cli.launch())) {
        return { ok: false, message: 'OpenClaw se instaló, pero Mónica no lo encuentra. Reinicia Mónica o indica el comando en Ajustes › OpenClaw.' };
      }
      return { ok: true, message: 'OpenClaw está instalado.' };
    } finally {
      this.busy = false;
    }
  }

  /** The models a provider offers, once OpenClaw has its credentials. */
  async models(brainId: string): Promise<string[]> {
    const brain = findBrain(brainId);
    if (!brain?.provider) return [];
    const result = await this.cli.run(['models', 'list', '--all', '--provider', brain.provider, '--json'], { timeoutMs: 60_000 });
    const ids = modelIds(parseJsonTail(result?.stdout ?? ''), brain.provider);
    return brain.freeOnly ? ids.filter((m) => m.endsWith(':free')) : ids;
  }

  /** Stops the setup in progress, if any. */
  cancel(): void {
    this.abort?.abort();
  }

  /** Connects a brain and makes it OpenClaw's default model. */
  async apply(request: ApplyRequest, events: CerebroEvents | ((line: string) => void)): Promise<ApplyResult> {
    const on: CerebroEvents = typeof events === 'function' ? { line: events } : events;
    const onLine = on.line;
    const brain = findBrain(request.brain);
    if (!brain) return { ok: false, message: 'Ese cerebro no existe.' };
    if (this.busy) return { ok: false, message: 'Espera a que termine lo anterior.' };
    this.busy = true;
    const abort = new AbortController();
    this.abort = abort;
    const signal = abort.signal;
    try {
      const before = await this.status();
      if (!before.found) return { ok: false, message: 'Primero hay que instalar OpenClaw.' };
      const hasCredentials = before.providers.includes(credentialOf(brain));
      const step = async (label: string, args: string[], input?: string, timeoutMs = 180_000, env?: Record<string, string>) => {
        onLine(label);
        this.options.log(`cerebro: openclaw ${redact(args).join(' ')}`);
        const result = await this.cli.run(args, { input, env, signal, onLine: (line) => readable(line) && onLine(line), timeoutMs });
        return result ?? { code: -1, stdout: '', stderr: 'openclaw not found' };
      };
      const stopped = () => (signal.aborted ? { ok: false, message: 'Cancelado.' } : null);

      // A first setup that stopped at the service (or a service removed since) leaves OpenClaw
      // configured with no Gateway to answer Mónica: install it before anything else.
      if (before.configured && !before.running && !before.service) {
        const result = await step('Instalando el servicio de OpenClaw (el Gateway)…', ['gateway', 'install', '--json'], undefined, 5 * 60_000);
        if (result.code !== 0) return stopped() ?? { ok: false, message: serviceProblem(result) ?? failure('No se pudo instalar el Gateway de OpenClaw', result) };
      }

      if (brain.access === 'local') {
        const result = await step('Conectando con Ollama…', ollamaArgs(request.model ?? null, !before.configured), undefined, 15 * 60_000);
        if (result.code !== 0) {
          return stopped() ?? { ok: false, message: serviceProblem(result) ?? failure('No se pudo conectar con Ollama. ¿Está abierto y con algún modelo descargado?', result) };
        }
        return this.done(onLine);
      }

      if (!before.configured && !request.acceptRisk) {
        return { ok: false, message: 'Para la primera configuración tienes que aceptar el aviso de seguridad.' };
      }

      if (brain.id === 'claude-plan') {
        // Claude Code signs in first; then OpenClaw's onboarding takes the Claude plan, and does its own
        // first setup too when there is none.
        const claude = await this.claudeReady(on, signal);
        if (!claude.ok) return stopped() ?? claude;
        const env = claude.dir ? { PATH: `${claude.dir}${path.delimiter}${process.env.PATH ?? ''}` } : undefined;
        const result = await step('Conectando Claude con OpenClaw…', claudeArgs(!before.configured), undefined, 10 * 60_000, env);
        if (result.code !== 0) return stopped() ?? { ok: false, message: serviceProblem(result) ?? failure('No se pudo conectar Claude', result) };
        if (request.model) {
          const set = await step(`Eligiendo ${request.model}…`, ['models', 'set', request.model]);
          if (set.code !== 0) return { ok: false, message: failure(`No se pudo elegir ${request.model}`, set) };
        }
        return this.done(onLine);
      }

      if (!before.configured) {
        const result = await step('Preparando OpenClaw por primera vez…', onboardArgs({ installDaemon: true }), undefined, 10 * 60_000);
        if (result.code !== 0) return stopped() ?? { ok: false, message: serviceProblem(result) ?? failure('No se pudo preparar OpenClaw', result) };
      }

      if (brain.id === 'openrouter-free' && (!hasCredentials || request.signInAgain)) {
        onLine('Abriendo OpenRouter en el navegador…');
        let key: string;
        try {
          key = await openRouterSignIn({
            openUrl: async (url) => {
              on.url?.(url);
              await (this.options.openUrl ?? (() => {}))(url);
            },
            fetch: this.options.fetch,
            signal,
          });
        } catch (error) {
          return { ok: false, message: error instanceof SignInError ? error.message : `No se pudo entrar en OpenRouter: ${String(error)}` };
        }
        onLine('Sesión iniciada en OpenRouter.');
        const saved = await step('Guardando el acceso en OpenClaw…', ['models', 'auth', 'paste-api-key', '--provider', 'openrouter'], `${key}\n`);
        if (saved.code !== 0) return { ok: false, message: failure('No se pudo guardar el acceso', saved) };
      } else if (brain.id === 'chatgpt-plan' && (!hasCredentials || request.signInAgain)) {
        onLine('Abriendo ChatGPT en el navegador…');
        const launch = await this.cli.launch();
        const result = launch ? await this.inTerminal(launch, brain.login ?? [], on, signal) : null;
        if (!result || result.code !== 0) {
          return stopped() ?? { ok: false, message: result ? failure('No se pudo iniciar sesión en ChatGPT', result) : 'Primero hay que instalar OpenClaw.' };
        }
        // --set-default already picked OpenAI's recommended model, unless the user chose one.
        if (!request.model) return this.done(onLine);
      } else if (brain.access === 'key') {
        const key = request.key?.trim() ?? '';
        if (key) {
          const saved = await step('Guardando la clave…', ['models', 'auth', 'paste-api-key', '--provider', brain.provider], `${key}\n`);
          if (saved.code !== 0) return { ok: false, message: failure('No se pudo guardar la clave', saved) };
        } else if (!hasCredentials) {
          return { ok: false, message: 'Pega la clave del proveedor.' };
        }
      } else if (!hasCredentials) {
        return { ok: false, message: 'Todavía no hay sesión iniciada. Pulsa «Iniciar sesión» y sigue los pasos de la terminal.' };
      }

      if (brain.freeOnly && !request.model) {
        // OpenClaw tries the free models with real calls and keeps the best one that can use tools.
        const scan = await step('Probando los modelos gratis…', ['models', 'scan', '--json', '--no-input', '--yes', '--set-default'], undefined, 10 * 60_000);
        if (scan.code !== 0) return stopped() ?? { ok: false, message: failure('Ningún modelo gratis respondió bien', scan) };
        return this.done(onLine);
      }

      const model = request.model ?? pickModel(brain, await this.models(brain.id)) ?? brain.suggested[0] ?? null;
      if (!model) return { ok: false, message: 'El proveedor no ofrece ningún modelo. Revisa la clave o la cuenta.' };
      const set = await step(`Eligiendo ${model}…`, ['models', 'set', model]);
      if (set.code !== 0) return { ok: false, message: failure(`No se pudo elegir ${model}`, set) };
      return this.done(onLine);
    } finally {
      this.busy = false;
      if (this.abort === abort) this.abort = null;
    }
  }

  /** Claude Code installed and signed in, installing it and opening the sign-in when needed. */
  private async claudeReady(on: CerebroEvents, signal: AbortSignal): Promise<{ ok: boolean; message: string; dir?: string }> {
    const find = this.options.locateClaude ?? (() => locateClaude(this.platform));
    let claude = await find();
    if (!claude) {
      on.line('Instalando Claude Code, el programa oficial de Anthropic…');
      const { command, args } = this.options.claudeInstaller ?? claudeInstaller(this.platform);
      this.options.log(`claude install: ${command} ${args.join(' ')}`);
      const result = await this.runner(command, args, false, { onLine: on.line, signal, timeoutMs: 15 * 60_000 });
      this.options.log(`claude install exited ${result.code}`);
      if (result.code !== 0) return { ok: false, message: failure('No se pudo instalar Claude Code', result) };
      claude = await find();
      if (!claude) return { ok: false, message: 'Claude Code se instaló, pero Mónica no lo encuentra. Reinicia Mónica y vuelve a intentarlo.' };
    }
    const dir = path.isAbsolute(claude.command) ? path.dirname(claude.command) : undefined;
    const signedIn = async () => {
      const call = invocation(claude, ['auth', 'status', '--json']);
      return claudeSignedIn((await this.runner(call.command, call.args, call.verbatim, { timeoutMs: 30_000, signal })).stdout);
    };
    if (await signedIn()) return { ok: true, message: '', dir };
    on.line('Abriendo Claude en el navegador…');
    const login = await this.inTerminal(claude, ['auth', 'login', '--claudeai'], on, signal);
    if (login.code !== 0 || !(await signedIn())) {
      return { ok: false, message: failure('No se pudo iniciar sesión en Claude', login) };
    }
    on.line('Sesión iniciada en Claude.');
    return { ok: true, message: '', dir };
  }

  /** Runs a sign-in that wants a terminal: hidden on macOS and Linux, a console window on Windows. */
  private async inTerminal(launch: OpenClawLaunch, args: string[], on: CerebroEvents, signal: AbortSignal): Promise<CliResult> {
    const run = terminalRun(this.platform, [launch.command, ...launch.prefix, ...args]);
    if (run.visible) on.line('Sigue los pasos en la ventana que se ha abierto y en el navegador.');
    this.options.log(`cerebro: sign-in ${launch.label} ${args.join(' ')}`);
    let last = '';
    const result = await this.runner(run.command, run.args, run.verbatim, {
      holdStdin: !run.visible,
      signal,
      timeoutMs: 10 * 60_000,
      onLine: (raw) => {
        for (const line of terminalLines(raw)) {
          const url = urlIn(line);
          if (url) on.url?.(url);
          if (line !== last && readable(line)) on.line(line);
          last = line;
        }
      },
    });
    this.options.log(`cerebro: sign-in exited ${result.code}`);
    // The terminal's output carries colours and box drawing; failure() reads the clean lines.
    return { ...result, stdout: terminalLines(result.stdout).join('\n'), stderr: terminalLines(result.stderr).join('\n') };
  }

  /** Opens a terminal with OpenClaw's own sign-in (for subscriptions) or its full setup assistant. */
  async openTerminal(what: { brain?: string; wizard?: boolean }): Promise<ApplyResult> {
    const launch = await this.cli.launch();
    if (!launch) return { ok: false, message: 'Primero hay que instalar OpenClaw.' };
    const args = what.wizard ? ['onboard'] : (findBrain(what.brain ?? '')?.login ?? ['models', 'auth', 'add']);
    // The terminal's own shell runs it, so a Windows .cmd shim needs no cmd.exe wrapper here.
    const parts = [launch.command, ...launch.prefix, ...args];
    const line = this.platform === 'win32' ? parts.map(cmdQuote).join(' ') : shellLine(parts);
    for (const term of terminalCommands(this.platform, line)) {
      if (await this.detach(term.command, term.args, term.verbatim ?? false)) return { ok: true, message: 'Sigue los pasos en la terminal.' };
    }
    return { ok: false, message: `No encuentro una terminal. Ejecuta tú: ${line}` };
  }

  private async done(onLine: (line: string) => void): Promise<ApplyResult> {
    let after = await this.status();
    // A Gateway installed a moment ago takes a few seconds to answer.
    for (let i = 0; i < 3 && after.configured && !after.running; i++) {
      await new Promise((resolve) => setTimeout(resolve, this.options.gatewayWaitMs ?? 3000));
      after = await this.status();
    }
    onLine(after.model ? `Modelo: ${after.model}` : 'Sin modelo');
    if (!after.model) return { ok: false, message: 'OpenClaw no tiene modelo después de configurarlo.', status: after };
    if (!after.running) {
      return {
        ok: false,
        message: `Mónica usará ${after.model}, pero el Gateway de OpenClaw no responde y no podrá contestarte. Comprueba con openclaw gateway status.`,
        status: after,
      };
    }
    return {
      ok: true,
      message: after.ready ? `Listo. Mónica piensa con ${after.model}.` : `Mónica usará ${after.model}, pero OpenClaw no ha podido comprobar el acceso todavía.`,
      status: after,
    };
  }
}

/** JSON fragments, which OpenClaw prints as command summaries; real messages like "[openclaw] …" are kept. */
export function isJsonish(line: string): boolean {
  return /^([{}"]|\[\s*$|\]\s*,?$|\[\s*[{"])/.test(line);
}

/** Progress lines worth showing: not the JSON summaries or OpenClaw's internal diagnostics. */
export function readable(line: string): boolean {
  return line.length > 0 && !isJsonish(line) && !/sqlite/i.test(line);
}

function redact(args: string[]): string[] {
  return args.map((a, i) => (/^--.*(key|token|password)$/i.test(args[i - 1] ?? '') ? '***' : a));
}

/** A short, readable reason from a failed command: OpenClaw's "Reason:" line, else its last lines. */
export function failure(title: string, result: CliResult): string {
  const lines = `${result.stderr}\n${result.stdout}`
    .split('\n')
    .map((l) => l.replace(/\x1b\[[0-9;]*m/g, '').trim())
    .filter(readable)
    .map((l) => l.replace(/^\[openclaw\]\s*/, ''));
  const reason = lines.find((l) => l.startsWith('Reason:'));
  if (reason) return `${title}: ${reason.slice('Reason:'.length).trim()}`;
  const tail = lines.filter((l) => !/^(Debug|Try|Help):/.test(l)).slice(-3);
  return tail.length ? `${title}: ${tail.join(' · ')}` : `${title}.`;
}

export type { Brain };
