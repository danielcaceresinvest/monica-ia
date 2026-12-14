import path from 'node:path';

/** How to start `openclaw acp`: the program, the arguments before ours, and the folder the agent works in. */
export interface OpenClawLaunch {
  command: string;
  /** Arguments that come before `acp …` (for WSL, the shell wrapper). */
  prefix: string[];
  /** Absolute path sent as `cwd` in `session/new`, as the agent sees it. */
  sessionCwd: string;
  /** `.cmd` and `.bat` shims need cmd.exe on Windows. */
  viaCmd: boolean;
  /** What this is, for the log. */
  label: string;
}

export interface LocateEnv {
  platform: NodeJS.Platform;
  env: Record<string, string | undefined>;
  home: string;
  exists: (file: string) => boolean;
  /** Runs a command and resolves with its trimmed stdout, or null on failure. Used to probe WSL. */
  run: (command: string, args: string[]) => Promise<string | null>;
}

const WINDOWS_NAMES = ['openclaw.exe', 'openclaw.cmd', 'openclaw.bat'];

/** Folders a Windows install of OpenClaw usually lands in, besides PATH. */
export function windowsCandidates(env: Record<string, string | undefined>, home: string): string[] {
  const dirs: string[] = [];
  const add = (dir: string | undefined, ...rest: string[]) => {
    if (dir) dirs.push(path.win32.join(dir, ...rest));
  };
  add(env.APPDATA, 'npm');
  add(env.LOCALAPPDATA, 'pnpm');
  add(env.PNPM_HOME);
  add(env.LOCALAPPDATA, 'Volta', 'bin');
  add(home, 'scoop', 'shims');
  add(home, '.local', 'bin');
  add(home, '.bun', 'bin');
  add(env.ProgramFiles, 'nodejs');
  add(env.ProgramFiles, 'OpenClaw');
  add(env.LOCALAPPDATA, 'Programs', 'OpenClaw');
  // The rootless installer's own prefix.
  add(home, '.openclaw', 'bin');
  return dirs;
}

function pathDirs(env: Record<string, string | undefined>, platform: NodeJS.Platform): string[] {
  const raw = env.PATH ?? env.Path ?? '';
  return raw.split(platform === 'win32' ? ';' : ':').filter((d) => d.length > 0);
}

/**
 * Finds `openclaw`: an explicit command from the settings first, then a native install, then
 * one inside WSL (many Windows users run OpenClaw there).
 */
export async function locateOpenClaw(configured: string[] | undefined, le: LocateEnv): Promise<OpenClawLaunch | null> {
  if (configured && configured.length > 0) {
    const [command, ...prefix] = configured;
    return {
      command,
      prefix,
      sessionCwd: le.home,
      viaCmd: le.platform === 'win32' && /\.(cmd|bat)$/i.test(command),
      label: `configured: ${configured.join(' ')}`,
    };
  }

  if (le.platform === 'win32') {
    const dirs = [...pathDirs(le.env, 'win32'), ...windowsCandidates(le.env, le.home)];
    for (const dir of dirs) {
      for (const name of WINDOWS_NAMES) {
        const file = path.win32.join(dir, name);
        if (le.exists(file)) {
          return { command: file, prefix: [], sessionCwd: le.home, viaCmd: !name.endsWith('.exe'), label: file };
        }
      }
    }
    const systemRoot = le.env.SystemRoot ?? 'C:\\Windows';
    const wsl = path.win32.join(systemRoot, 'System32', 'wsl.exe');
    if (le.exists(wsl)) {
      // A login shell, so the PATH from ~/.profile (nvm, ~/.local/bin) is there.
      const found = await le.run(wsl, ['-e', 'bash', '-lc', 'command -v openclaw && echo "$HOME"']);
      const lines = (found ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length >= 2) {
        return {
          command: wsl,
          prefix: ['-e', 'bash', '-lc', 'exec openclaw "$@"', 'openclaw'],
          sessionCwd: lines[lines.length - 1],
          viaCmd: false,
          label: `WSL: ${lines[0]}`,
        };
      }
    }
    return null;
  }

  const posix = [
    ...pathDirs(le.env, le.platform),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    path.posix.join(le.home, '.local', 'bin'),
    // Where OpenClaw's rootless installer (install-cli.sh) puts it, and the one Mónica runs.
    path.posix.join(le.home, '.openclaw', 'bin'),
    // npm's usual prefix for global installs without sudo, and Volta's.
    path.posix.join(le.home, '.npm-global', 'bin'),
    path.posix.join(le.home, '.volta', 'bin'),
  ];
  for (const dir of posix) {
    const file = path.posix.join(dir, 'openclaw');
    if (le.exists(file)) return { command: file, prefix: [], sessionCwd: le.home, viaCmd: false, label: file };
  }
  return null;
}

/** Quotes one argument for cmd.exe the way `cmd /d /s /c "…"` expects. */
export function cmdQuote(arg: string): string {
  if (arg.length > 0 && !/[\s"&|<>^%()!,;=]/.test(arg)) return arg;
  return `"${arg.replace(/"/g, '""')}"`;
}
