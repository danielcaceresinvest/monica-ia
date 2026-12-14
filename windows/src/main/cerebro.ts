// Sets up Mónica's brain through the `openclaw` command: installs OpenClaw, does its first setup,
// saves a provider key and picks the model. Everything goes through OpenClaw's own commands, so its
// configuration stays OpenClaw's: Mónica never edits openclaw.json.
import { spawn } from 'node:child_process';
import type { ApplyRequest, ApplyResult, CerebroStatus } from '../shared/cerebroBridge';
import {
  type Brain,
  brainForModel,
  findBrain,
  gatewayState,
  modelIds,
  ollamaArgs,
  onboardArgs,
  parseJsonTail,
  pickModel,
} from './brains';
import { type CliResult, OpenClawCli, type Runner, spawnRunner } from './openclawCli';
import { type OpenClawLaunch, cmdQuote } from './openclawLocate';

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

/** One line of a POSIX shell command. */
export function shellLine(parts: string[]): string {
  return parts.map((p) => (/^[\w@%+=:,./-]+$/.test(p) ? p : `'${p.replace(/'/g, `'\\''`)}'`)).join(' ');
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

  constructor(private readonly options: CerebroOptions) {
    this.runner = options.runner ?? spawnRunner;
    this.cli = new OpenClawCli(options.locate, this.runner);
    this.platform = options.platform ?? process.platform;
    this.detach = options.detach ?? detachSpawn;
  }

  async status(): Promise<CerebroStatus> {
    const launch = await this.cli.launch();
    if (!launch) return { found: false, configured: false, running: false, model: null, brain: null, ready: false, providers: [] };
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
      model,
      brain: brainForModel(model)?.id ?? null,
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

  /** Connects a brain and makes it OpenClaw's default model. */
  async apply(request: ApplyRequest, onLine: (line: string) => void): Promise<ApplyResult> {
    const brain = findBrain(request.brain);
    if (!brain) return { ok: false, message: 'Ese cerebro no existe.' };
    if (this.busy) return { ok: false, message: 'Espera a que termine lo anterior.' };
    this.busy = true;
    try {
      const before = await this.status();
      if (!before.found) return { ok: false, message: 'Primero hay que instalar OpenClaw.' };
      const step = async (label: string, args: string[], input?: string, timeoutMs = 180_000) => {
        onLine(label);
        this.options.log(`cerebro: openclaw ${redact(args).join(' ')}`);
        const result = await this.cli.run(args, { input, onLine: (line) => readable(line) && onLine(line), timeoutMs });
        return result ?? { code: -1, stdout: '', stderr: 'openclaw not found' };
      };

      if (brain.access === 'local') {
        const result = await step('Conectando con Ollama…', ollamaArgs(request.model ?? null, !before.configured), undefined, 15 * 60_000);
        if (result.code !== 0) return { ok: false, message: failure('No se pudo conectar con Ollama. ¿Está abierto y con algún modelo descargado?', result) };
        return this.done(onLine);
      }

      if (!before.configured) {
        if (!request.acceptRisk) return { ok: false, message: 'Para la primera configuración tienes que aceptar el aviso de seguridad.' };
        const result = await step('Preparando OpenClaw por primera vez…', onboardArgs({ installDaemon: true }), undefined, 10 * 60_000);
        if (result.code !== 0) return { ok: false, message: failure('No se pudo preparar OpenClaw', result) };
      }

      if (brain.access === 'key') {
        const key = request.key?.trim() ?? '';
        if (key) {
          const saved = await step('Guardando la clave…', ['models', 'auth', 'paste-api-key', '--provider', brain.provider], `${key}\n`);
          if (saved.code !== 0) return { ok: false, message: failure('No se pudo guardar la clave', saved) };
        } else if (!before.providers.includes(brain.provider)) {
          return { ok: false, message: 'Pega la clave del proveedor.' };
        }
      } else if (!before.providers.includes(brain.provider)) {
        return { ok: false, message: 'Todavía no hay sesión iniciada. Pulsa «Iniciar sesión» y sigue los pasos de la terminal.' };
      }

      if (brain.freeOnly && !request.model) {
        // OpenClaw tries the free models with real calls and keeps the best one that can use tools.
        const scan = await step('Probando los modelos gratis…', ['models', 'scan', '--json', '--no-input', '--yes', '--set-default'], undefined, 10 * 60_000);
        if (scan.code !== 0) return { ok: false, message: failure('Ningún modelo gratis respondió bien', scan) };
        return this.done(onLine);
      }

      const model = request.model ?? pickModel(brain, await this.models(brain.id)) ?? brain.suggested[0] ?? null;
      if (!model) return { ok: false, message: 'El proveedor no ofrece ningún modelo. Revisa la clave o la cuenta.' };
      const set = await step(`Eligiendo ${model}…`, ['models', 'set', model]);
      if (set.code !== 0) return { ok: false, message: failure(`No se pudo elegir ${model}`, set) };
      return this.done(onLine);
    } finally {
      this.busy = false;
    }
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
    const after = await this.status();
    onLine(after.model ? `Modelo: ${after.model}` : 'Sin modelo');
    if (!after.model) return { ok: false, message: 'OpenClaw no tiene modelo después de configurarlo.', status: after };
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
