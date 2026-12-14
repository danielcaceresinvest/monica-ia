import { type ChildProcess, spawn } from 'node:child_process';

/** Virtual-key codes for the keys that can be held to talk. */
export const PTT_KEYS: Record<string, { vk: number; label: string }> = {
  rctrl: { vk: 0xa3, label: 'Ctrl derecha' },
  ralt: { vk: 0xa5, label: 'Alt derecha (AltGr)' },
  f8: { vk: 0x77, label: 'F8' },
  f9: { vk: 0x78, label: 'F9' },
  f10: { vk: 0x79, label: 'F10' },
  f11: { vk: 0x7a, label: 'F11' },
  f12: { vk: 0x7b, label: 'F12' },
  f13: { vk: 0x7c, label: 'F13' },
  scrolllock: { vk: 0x91, label: 'Bloq Despl' },
  pause: { vk: 0x13, label: 'Pausa' },
  insert: { vk: 0x2d, label: 'Insert' },
};

export function pttKey(name: string): { vk: number; label: string } {
  return PTT_KEYS[name.toLowerCase()] ?? PTT_KEYS.rctrl;
}

/**
 * PowerShell that polls one key with GetAsyncKeyState and prints 1 or 0 when it changes. Polling needs
 * no keyboard hook, no native module and no extra permission. It exits when the app is gone.
 */
export function pollScript(vk: number, parentPid: number): string {
  return [
    `$k = Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);' -Name Keys -Namespace VolmVoice -PassThru`,
    '$last = $false',
    '$n = 0',
    'while ($true) {',
    `  $down = ($k::GetAsyncKeyState(${vk}) -band 0x8000) -ne 0`,
    '  if ($down -ne $last) { [Console]::Out.WriteLine([int]$down); [Console]::Out.Flush(); $last = $down }',
    '  $n++',
    `  if ($n % 100 -eq 0 -and -not (Get-Process -Id ${parentPid} -ErrorAction SilentlyContinue)) { exit }`,
    '  Start-Sleep -Milliseconds 30',
    '}',
  ].join('\n');
}

/**
 * Hold a key to talk (Windows only). A short tap is ordinary typing; only a deliberate hold of 0.3 s
 * starts listening, and releasing the key sends what was said.
 */
export class PushToTalk {
  private child: ChildProcess | null = null;
  private holdTimer: NodeJS.Timeout | null = null;
  private active = false;
  private stopped = true;
  private failures = 0;

  constructor(
    private readonly onHold: (down: boolean) => void,
    private readonly log: (message: string) => void,
    private readonly platform: NodeJS.Platform = process.platform,
    /** The poller keeps dying (PowerShell blocked, an antivirus): the key will not work. */
    private readonly onFail: () => void = () => {},
  ) {}

  start(key: string): void {
    this.stop();
    if (this.platform !== 'win32') {
      this.log('push-to-talk: only on Windows');
      return;
    }
    this.stopped = false;
    const { vk, label } = pttKey(key);
    const encoded = Buffer.from(pollScript(vk, process.pid), 'utf16le').toString('base64');
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.child = child;
    let buffer = '';
    child.stdout?.on('data', (data: Buffer) => {
      buffer += data.toString();
      let newline: number;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (line === '1' || line === '0') {
          this.failures = 0;
          this.key(line === '1');
        }
      }
    });
    child.stderr?.on('data', (data: Buffer) => this.log(`push-to-talk: ${data.toString().trim()}`));
    child.on('error', (error) => this.log(`push-to-talk failed: ${error.message}`));
    child.on('exit', (code) => {
      if (this.child !== child) return;
      this.child = null;
      if (this.stopped) return;
      this.failures += 1;
      if (this.failures > 3) {
        this.log(`push-to-talk poller exited (${code}) too often, giving up`);
        this.onFail();
        return;
      }
      this.log(`push-to-talk poller exited (${code}), restarting`);
      setTimeout(() => !this.stopped && this.start(key), 3000);
    });
    this.log(`push-to-talk on ${label}`);
  }

  stop(): void {
    this.stopped = true;
    if (this.holdTimer) clearTimeout(this.holdTimer);
    this.holdTimer = null;
    if (this.active) {
      this.active = false;
      this.onHold(false);
    }
    this.child?.kill();
    this.child = null;
  }

  private key(down: boolean): void {
    if (down) {
      if (this.holdTimer || this.active) return;
      this.holdTimer = setTimeout(() => {
        this.holdTimer = null;
        this.active = true;
        this.onHold(true);
      }, 300);
    } else {
      if (this.holdTimer) clearTimeout(this.holdTimer);
      this.holdTimer = null;
      if (this.active) {
        this.active = false;
        this.onHold(false);
      }
    }
  }
}
