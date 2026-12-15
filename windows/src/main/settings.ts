import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Persona } from '../core/persona';
import type { Shape } from '../shared/view';

/** Everything in `config.json`. Unknown or mistyped fields fall back to these defaults. */
export interface Settings {
  /** Where she appears at the top of the screen. */
  shape: Shape;
  wakeWords: string[];
  sessionKey: string;
  followUpSeconds: number;
  followUpQuestionSeconds: number;
  confirmSeconds: number;
  endOfUtteranceSilence: number;
  viscosity: number;
  turbulence: number;
  reaction: number;
  cut: boolean;
  wakeEnabled: boolean;
  pushToTalk: boolean;
  /** Key held to talk: rctrl, ralt, f8 … f13, scrolllock, pause, insert. */
  pushToTalkKey: string;
  briefingEnabled: boolean;
  briefingHour: number;
  briefingMinute: number;
  briefingPrompt: string;
  /** Secret that `volm-voice://ask` and `volm-voice://say` links must carry, so a web page cannot talk to Mónica. */
  urlKey: string;
  /** Voice id from the catalog in models.ts. */
  voice: string;
  /** How she talks: as herself, or as «la paisa», not offered in the settings until her voice is ready. */
  persona: Persona;
  /** 1 is normal; 1.1 is a little faster. */
  voiceSpeed: number;
  /** Speech recognition model id from the catalog in models.ts. */
  recognizer: string;
  /** Full command for OpenClaw when it is not found on its own, e.g. ["C:\\tools\\openclaw.cmd"] or ["wsl.exe", "-e", "openclaw"]. */
  openclawCommand: string[];
  /** Extra arguments for `openclaw acp`, e.g. ["--url", "wss://…", "--token-file", "C:\\…"] for a remote Gateway. */
  openclawArgs: string[];
  /** Part of the microphone's name to use instead of the default one. */
  microphone: string;
  /** Ask GitHub once a day for a newer version. */
  checkUpdates: boolean;
}

export function defaultSettings(): Settings {
  return {
    shape: 'island',
    wakeWords: ['oye monica', 'monica'],
    sessionKey: 'agent:main:voz',
    followUpSeconds: 8,
    followUpQuestionSeconds: 15,
    confirmSeconds: 20,
    endOfUtteranceSilence: 1.5,
    viscosity: 0.45,
    turbulence: 0.55,
    reaction: 1,
    cut: false,
    wakeEnabled: true,
    pushToTalk: false,
    pushToTalkKey: 'rctrl',
    briefingEnabled: false,
    briefingHour: 9,
    briefingMinute: 0,
    briefingPrompt: 'Dame el resumen de la mañana: mi agenda de hoy, los correos importantes sin leer y el tiempo. Breve.',
    urlKey: '',
    voice: 'monica',
    persona: 'normal',
    voiceSpeed: 1,
    recognizer: 'kroko-es',
    openclawCommand: [],
    openclawArgs: [],
    microphone: '',
    checkUpdates: true,
  };
}

/** Keeps every known field whose type matches the default; the rest comes from the defaults. */
export function mergeSettings(raw: unknown): Settings {
  const settings = defaultSettings();
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return settings;
  const input = raw as Record<string, unknown>;
  const target = settings as unknown as Record<string, unknown>;
  for (const [key, fallback] of Object.entries(settings)) {
    const value = input[key];
    if (value === undefined) continue;
    if (Array.isArray(fallback)) {
      if (Array.isArray(value) && value.every((v) => typeof v === 'string')) target[key] = value;
    } else if (typeof value === typeof fallback && (typeof value !== 'number' || Number.isFinite(value))) {
      target[key] = value;
    }
  }
  if (settings.shape !== 'notch') settings.shape = 'island';
  if (settings.persona !== 'paisa') settings.persona = 'normal';
  // Files from before she had her own voice carry the old default, which nobody chose.
  if (!('shape' in input) && settings.voice === 'sharvard-f') settings.voice = 'monica';
  return settings;
}

export class SettingsStore {
  readonly file: string;
  /** Fields this version does not know, written back untouched. */
  private extra: Record<string, unknown> = {};

  constructor(dir: string) {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'config.json');
  }

  load(): Settings {
    let raw: unknown = null;
    try {
      raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      // Missing or broken file: start from the defaults and write them out.
    }
    const settings = mergeSettings(raw);
    if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
      const known = new Set(Object.keys(settings));
      this.extra = Object.fromEntries(Object.entries(raw).filter(([key]) => !known.has(key)));
    }
    if (!settings.urlKey) settings.urlKey = randomBytes(16).toString('hex');
    this.save(settings);
    return settings;
  }

  save(settings: Settings): void {
    const sorted = Object.fromEntries(Object.entries({ ...this.extra, ...settings }).sort(([a], [b]) => a.localeCompare(b)));
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(sorted, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }
}

/** Small state that is not a preference, such as the day of the last morning briefing. */
export class StateStore {
  private readonly file: string;
  private data: Record<string, unknown> = {};

  constructor(dir: string) {
    this.file = path.join(dir, 'state.json');
    try {
      this.data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      this.data = {};
    }
  }

  get<T>(key: string): T | undefined {
    return this.data[key] as T | undefined;
  }

  set(key: string, value: unknown): void {
    this.data[key] = value;
    try {
      fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2));
    } catch {
      // Losing this state only means a briefing could repeat.
    }
  }
}
