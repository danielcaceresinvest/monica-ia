// Claude Code, Anthropic's official program: OpenClaw runs Claude models through it to use the user's
// Claude plan. Mónica finds it, installs it with Anthropic's own installer when missing, and checks
// that it is signed in.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseJsonTail } from './brains';
import type { OpenClawLaunch } from './openclawLocate';

const INSTALL_SH = 'https://claude.ai/install.sh';
const INSTALL_PS1 = 'https://claude.ai/install.ps1';

/** Where Claude Code usually is: the native installer's ~/.local/bin first, then npm and Homebrew. */
export function claudeCandidates(platform: NodeJS.Platform, home: string, env: Record<string, string | undefined>): string[] {
  if (platform === 'win32') {
    const p = path.win32;
    return [
      p.join(home, '.local', 'bin', 'claude.exe'),
      ...(env.APPDATA ? [p.join(env.APPDATA, 'npm', 'claude.cmd')] : []),
      ...(env.PATH ?? env.Path ?? '')
        .split(';')
        .filter(Boolean)
        .flatMap((d) => [p.join(d, 'claude.exe'), p.join(d, 'claude.cmd')]),
    ];
  }
  return [
    path.join(home, '.local', 'bin', 'claude'),
    path.join(home, '.claude', 'local', 'claude'),
    '/opt/homebrew/bin/claude',
    '/usr/local/bin/claude',
    ...(env.PATH ?? '')
      .split(':')
      .filter(Boolean)
      .map((d) => path.join(d, 'claude')),
  ];
}

/** Claude Code as a command, in the same shape as an OpenClaw launch; null when it is not installed. */
export async function locateClaude(
  platform: NodeJS.Platform = process.platform,
  home = os.homedir(),
  env: Record<string, string | undefined> = process.env,
  exists: (file: string) => boolean = (file) => fs.existsSync(file) && fs.statSync(file).isFile(),
): Promise<OpenClawLaunch | null> {
  const found = claudeCandidates(platform, home, env).find(exists);
  if (!found) return null;
  return { command: found, prefix: [], sessionCwd: home, viaCmd: /\.(cmd|bat)$/i.test(found), label: found };
}

/** Anthropic's official installer for this system. */
export function claudeInstaller(platform: NodeJS.Platform): { command: string; args: string[] } {
  if (platform === 'win32') {
    return { command: 'powershell.exe', args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', `irm ${INSTALL_PS1} | iex`] };
  }
  return { command: '/bin/bash', args: ['-c', `curl -fsSL --proto '=https' --tlsv1.2 ${INSTALL_SH} | bash`] };
}

/** Whether `claude auth status --json` reports a signed-in account. */
export function claudeSignedIn(stdout: string): boolean {
  return parseJsonTail<{ loggedIn?: boolean }>(stdout)?.loggedIn === true;
}
