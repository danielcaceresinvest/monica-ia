// Sets up Mónica's brain through the `openclaw` command: installs OpenClaw, does its first setup,
// saves a provider key and picks the model. Everything goes through OpenClaw's own commands, so its
// configuration stays OpenClaw's: Mónica never edits openclaw.json.
import { spawn } from 'node:child_process';
import type { ApplyRequest, ApplyResult, CerebroStatus } from '../shared/cerebroBridge';
import {
  type Brain,
  accountProblem,
  brainForModel,
  findBrain,
  gatewayState,
  modelIds,
  ollamaArgs,
  onboardArgs,
  parseJsonTail,
  serviceProblem,
  pickModel,
  tryModelArgs,
} from './brains';
import { type FreeModel, MODELS_URL, OPENROUTER_FREE, modelChoices, modelName, parseFreeModels } from './freeModels';
import { type CliResult, OpenClawCli, type Runner, spawnRunner } from './openclawCli';
import { SignInError, openRouterSignIn } from './signIn';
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
  /** The OpenClaw agent Mónica talks to, which can have a model of its own; `main` by default. */
  agent?: () => string;
  locate: () => Promise<OpenClawLaunch | null>;
  log: (message: string) => void;
  platform?: NodeJS.Platform;
  runner?: Runner;
  /** Opens a program without waiting for it; resolves false when it could not start. */
  detach?: (command: string, args: string[], verbatim: boolean) => Promise<boolean>;
  /** Opens a web page in the user's browser (the OpenRouter sign-in). */
  openUrl?: (url: string) => Promise<void> | void;
  /** For OpenRouter's key exchange and its list of models; tests replace it. */
  fetch?: typeof fetch;
  /** How long to wait between checks for a Gateway that was just installed (tests use 0). */
  gatewayWaitMs?: number;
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
  /** OpenRouter's free models, kept for an hour. */
  private offered: { models: FreeModel[]; at: number } | null = null;

  constructor(private readonly options: CerebroOptions) {
    this.runner = options.runner ?? spawnRunner;
    this.cli = new OpenClawCli(options.locate, this.runner);
    this.platform = options.platform ?? process.platform;
    this.detach = options.detach ?? detachSpawn;
  }

  async status(): Promise<CerebroStatus> {
    const launch = await this.cli.launch();
    if (!launch) return { found: false, configured: false, running: false, service: false, model: null, brain: null, ready: false, pinned: false, fallbacks: [], providers: [] };
    const [version, gateway, info] = await Promise.all([
      this.cli.run(['--version'], { timeoutMs: 30_000 }),
      this.cli.run(['gateway', 'status', '--json'], { timeoutMs: 30_000 }),
      this.modelInfo(),
    ]);
    const state = gatewayState(parseJsonTail(gateway?.stdout ?? ''));
    const { model, pinned, fallbacks, providers } = info;
    let ready = false;
    if (model && state.configured) {
      const check = await this.cli.run(['models', 'status', ...info.scope, '--check'], { timeoutMs: 60_000 });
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
      brain: brainForModel(model)?.id ?? null,
      ready,
      pinned,
      fallbacks,
      providers,
    };
  }

  /**
   * What OpenClaw says about the model. One set on Mónica's agent wins over OpenClaw's default, so this
   * asks about the agent. A session key with an agent OpenClaw does not know falls back to the default.
   */
  private async modelInfo() {
    let scope = ['--agent', this.agent()];
    let result = await this.cli.run(['models', 'status', ...scope, '--json'], { timeoutMs: 30_000 });
    if (result?.code !== 0) {
      scope = [];
      result = await this.cli.run(['models', 'status', '--json'], { timeoutMs: 30_000 });
    }
    const info = parseJsonTail<{
      resolvedDefault?: string | null;
      fallbacks?: string[];
      modelConfig?: { defaultSource?: string };
      auth?: { providers?: { provider?: string }[] };
    }>(result?.stdout ?? '');
    return {
      scope,
      model: info?.resolvedDefault ?? null,
      pinned: info?.modelConfig?.defaultSource === 'agent',
      fallbacks: info?.fallbacks ?? [],
      providers: (info?.auth?.providers ?? []).map((p) => p.provider ?? '').filter(Boolean),
    };
  }

  /** The model in use and whether there is an OpenRouter account, without the rest of `status`. */
  async current(): Promise<{ model: string | null; connected: boolean }> {
    const { model, providers } = await this.modelInfo();
    return { model, connected: providers.includes('openrouter') };
  }

  /** OpenRouter's free models right now, from its public list; null when it cannot be read. */
  async freeModels(): Promise<FreeModel[] | null> {
    if (this.offered && Date.now() - this.offered.at < 3600_000) return this.offered.models;
    try {
      const response = await (this.options.fetch ?? fetch)(MODELS_URL, { signal: AbortSignal.timeout(15_000) });
      const models = response.ok ? parseFreeModels(await response.json()) : [];
      if (models.length) this.offered = { models, at: Date.now() };
      else this.options.log(`cerebro: no free models in OpenRouter's list (${response.status})`);
    } catch (error) {
      this.options.log(`cerebro: OpenRouter's list of models failed: ${String(error)}`);
    }
    return this.offered?.models ?? null;
  }

  private agent(): string {
    return this.options.agent?.() ?? 'main';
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
    return modelIds(parseJsonTail(result?.stdout ?? ''), brain.provider);
  }

  /** Stops the setup in progress, if any. */
  cancel(): void {
    this.abort?.abort();
  }

  /** Connects a brain and makes it OpenClaw's default model, or changes to another of its models. */
  async apply(request: ApplyRequest, events: CerebroEvents | ((line: string) => void)): Promise<ApplyResult> {
    const on: CerebroEvents = typeof events === 'function' ? { line: events } : events;
    const onLine = on.line;
    const brain = findBrain(request.brain);
    if (!brain) return { ok: false, message: 'Ese cerebro no existe.' };
    if (brain.id === 'openrouter-free' && request.model && brainForModel(request.model) !== brain) return { ok: false, message: 'Ese modelo no es gratis.' };
    if (this.busy) return { ok: false, message: 'Espera a que termine lo anterior.' };
    this.busy = true;
    const abort = new AbortController();
    this.abort = abort;
    const signal = abort.signal;
    try {
      const before = await this.status();
      if (!before.found) return { ok: false, message: 'Primero hay que instalar OpenClaw.' };
      const hasCredentials = before.providers.includes(brain.provider);
      const step = async (label: string, args: string[], input?: string, timeoutMs = 180_000) => {
        onLine(label);
        this.options.log(`cerebro: openclaw ${redact(args).join(' ')}`);
        const result = await this.cli.run(args, { input, signal, onLine: (line) => readable(line) && onLine(line), timeoutMs });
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
        // Nothing leaves this computer with Ollama: not even when it fails, through another brain's fallbacks.
        const cleared = await step('Quitando los modelos de reserva…', ['models', 'fallbacks', 'clear']);
        if (cleared.code !== 0) return stopped() ?? { ok: false, message: failure('No se pudieron quitar los modelos de reserva', cleared) };
        return this.done(onLine);
      }

      if (!before.configured && !request.acceptRisk) {
        return { ok: false, message: 'Para la primera configuración tienes que aceptar el aviso de seguridad.' };
      }

      if (!before.configured) {
        const result = await step('Preparando OpenClaw por primera vez…', onboardArgs({ installDaemon: true }), undefined, 10 * 60_000);
        if (result.code !== 0) return stopped() ?? { ok: false, message: serviceProblem(result) ?? failure('No se pudo preparar OpenClaw', result) };
      }

      if (brain.id === 'openrouter-free') {
        const signIn = async (): Promise<ApplyResult | null> => {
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
          return saved.code === 0 ? null : { ok: false, message: failure('No se pudo guardar el acceso', saved) };
        };
        const fresh = !hasCredentials || request.signInAgain === true;
        const denied = fresh ? await signIn() : null;
        if (denied) return denied;
        const offered = await this.freeModels();
        const choices = modelChoices(offered).main.map((m) => m.id);
        const wanted = request.model ? [request.model] : choices;
        const silent = request.model ? `${modelName(request.model, offered)} no contesta ahora mismo. Prueba otro modelo, o este más tarde.` : undefined;
        let found = await this.firstAnswering(wanted, onLine, signal, silent);
        if (found.problem === 'unauthorized' && !fresh && !signal.aborted) {
          // The saved access no longer works (revoked, or the account is gone): sign in again.
          const again = await signIn();
          if (again) return again;
          found = await this.firstAnswering(wanted, onLine, signal, silent);
        }
        if (!found.model) return stopped() ?? { ok: false, message: found.message };
        const set = await step(`Eligiendo ${found.model}…`, ['models', 'set', found.model]);
        if (set.code !== 0) return stopped() ?? { ok: false, message: failure(`No se pudo elegir ${found.model}`, set) };
        // Free models come and go during the day, so there are spares. A list of free ones stays as it is;
        // any other goes, because it could hold a paid one.
        const spares = before.fallbacks;
        if (spares.some((m) => m !== found.model) && spares.every((m) => brainForModel(m) === brain)) return this.done(onLine);
        const cleared = await step('Preparando los modelos de reserva…', ['models', 'fallbacks', 'clear']);
        if (cleared.code !== 0) return stopped() ?? { ok: false, message: failure('No se pudieron preparar los modelos de reserva', cleared) };
        const next = choices.find((m) => m !== found.model && m !== OPENROUTER_FREE);
        for (const spare of [next, OPENROUTER_FREE]) {
          if (spare && spare !== found.model) await step(`De reserva: ${spare}`, ['models', 'fallbacks', 'add', spare]);
        }
        return this.done(onLine);
      }

      // A brain with a key: Groq or Gemini.
      const key = request.key?.trim() ?? '';
      if (key) {
        const saved = await step('Guardando la clave…', ['models', 'auth', 'paste-api-key', '--provider', brain.provider], `${key}\n`);
        if (saved.code !== 0) return { ok: false, message: failure('No se pudo guardar la clave', saved) };
      } else if (!hasCredentials) {
        return { ok: false, message: 'Pega la clave del proveedor.' };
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

  /** The first of these models that answers, with one short question to each; else why none did. */
  private async firstAnswering(
    models: string[],
    onLine: (line: string) => void,
    signal: AbortSignal,
    silent = 'Ningún modelo gratis de OpenRouter contesta ahora mismo. Prueba dentro de un rato.',
  ): Promise<{ model: string | null; message: string; problem: ReturnType<typeof accountProblem> }> {
    let message = silent;
    let problem: ReturnType<typeof accountProblem> = null;
    for (const model of models) {
      if (signal.aborted) break;
      onLine(`Probando ${model}…`);
      const result = await this.cli.run(tryModelArgs(model), { signal, timeoutMs: 60_000 });
      if (result?.code === 0) return { model, message: '', problem: null };
      problem = result ? accountProblem(result) : null;
      this.options.log(`cerebro: ${model} did not answer: ${result ? failure('infer', result) : 'openclaw not found'}`);
      // The account itself is refused: the other models would say the same.
      if (problem === 'unauthorized') return { model: null, message: 'OpenRouter no reconoce la cuenta. Vuelve a entrar con OpenRouter.', problem };
      if (problem === 'limit') {
        message = 'OpenRouter no acepta más preguntas gratis por ahora. El cupo gratis es de 50 peticiones al día; prueba más tarde.';
        break;
      }
    }
    return { model: null, message, problem };
  }

  /** Opens a terminal with OpenClaw's full setup assistant. */
  async openTerminal(): Promise<ApplyResult> {
    const launch = await this.cli.launch();
    if (!launch) return { ok: false, message: 'Primero hay que instalar OpenClaw.' };
    // The terminal's own shell runs it, so a Windows .cmd shim needs no cmd.exe wrapper here.
    const parts = [launch.command, ...launch.prefix, 'onboard'];
    const line = this.platform === 'win32' ? parts.map(cmdQuote).join(' ') : shellLine(parts);
    for (const term of terminalCommands(this.platform, line)) {
      if (await this.detach(term.command, term.args, term.verbatim ?? false)) return { ok: true, message: 'Sigue los pasos en la terminal.' };
    }
    return { ok: false, message: `No encuentro una terminal. Ejecuta tú: ${line}` };
  }

  private async done(onLine: (line: string) => void): Promise<ApplyResult> {
    let after = await this.status();
    if (after.pinned) {
      // The model just chosen is OpenClaw's default, and Mónica's agent has another one that wins.
      onLine('Quitando el modelo que tenía fijado el agente de Mónica…');
      const unset = ['config', 'unset', `agents.entries.${this.agent()}.model`];
      this.options.log(`cerebro: openclaw ${unset.join(' ')} (was ${after.model})`);
      const result = await this.cli.run(unset, { timeoutMs: 60_000 });
      if (result?.code !== 0) {
        const title = `El agente de Mónica sigue usando ${after.model}`;
        return { ok: false, message: result ? failure(title, result) : `${title}.`, status: after };
      }
      after = await this.status();
    }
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
