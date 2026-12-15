import type { Brain } from '../main/brains';

/** Where OpenClaw and Mónica's brain stand. */
export interface CerebroStatus {
  /** `openclaw` is installed and Mónica found it. */
  found: boolean;
  /** How it was found, for the user (a path, or "WSL: …"). */
  label?: string;
  version?: string;
  /** OpenClaw has its first setup (openclaw.json exists). */
  configured: boolean;
  /** The Gateway answers. */
  running: boolean;
  /** The Gateway's service (launchd, systemd or a scheduled task) is installed. */
  service: boolean;
  /** The default model, as `provider/model`. */
  model: string | null;
  /** The brain that model belongs to. */
  brain: string | null;
  /** OpenClaw checked that the model's credentials work. */
  ready: boolean;
  /** The model is set on Mónica's own agent, where it wins over OpenClaw's default. */
  pinned: boolean;
  /** The models OpenClaw turns to when that one fails. */
  fallbacks: string[];
  /** Providers that already have credentials. */
  providers: string[];
}

export interface ApplyRequest {
  brain: string;
  /** API key for `key` brains; empty keeps the saved one. */
  key?: string;
  /** A specific model; otherwise the brain's suggestion. */
  model?: string;
  /** The user accepted OpenClaw's warning that its agent can act on this computer. */
  acceptRisk?: boolean;
  /** Sign in again even when OpenClaw already has an account for this brain. */
  signInAgain?: boolean;
}

export interface ApplyResult {
  ok: boolean;
  message: string;
  status?: CerebroStatus;
}

/** What the brain page exposes as `window.volm`. */
export interface CerebroBridge {
  load(): Promise<{ status: CerebroStatus; brains: Brain[]; platform: NodeJS.Platform }>;
  refresh(): Promise<CerebroStatus>;
  install(): Promise<ApplyResult>;
  models(brain: string): Promise<string[]>;
  apply(request: ApplyRequest): Promise<ApplyResult>;
  /** Opens OpenClaw's own setup assistant in a terminal. */
  terminal(): Promise<ApplyResult>;
  /** Stops a setup in progress, such as a sign-in waiting for the browser. */
  cancel(): void;
  openUrl(url: string): void;
  onLine(callback: (line: string) => void): void;
  /** The sign-in page, to offer opening it again if the browser did not open. */
  onUrl(callback: (url: string) => void): void;
}

export const CEREBRO_CHANNELS = {
  load: 'cerebro:load',
  refresh: 'cerebro:refresh',
  install: 'cerebro:install',
  models: 'cerebro:models',
  apply: 'cerebro:apply',
  terminal: 'cerebro:terminal',
  cancel: 'cerebro:cancel',
  openUrl: 'cerebro:open-url',
  line: 'cerebro:line',
  url: 'cerebro:url',
} as const;
