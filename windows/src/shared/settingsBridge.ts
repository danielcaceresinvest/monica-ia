import type { Settings } from '../main/settings';

export interface SettingsSnapshot {
  prefs: Settings;
  voices: { id: string; label: string }[];
  keys: { id: string; label: string }[];
  launchAtLogin: boolean;
}

/** What the settings page exposes as `window.volm`. */
export interface SettingsBridge {
  load(): Promise<SettingsSnapshot>;
  update(change: Partial<Settings>): void;
  shiftBriefing(minutes: number): void;
  setLaunchAtLogin(on: boolean): void;
  open(what: 'config' | 'log' | 'models'): void;
  copyKey(): void;
  openCerebro(): void;
  onChanged(callback: (snapshot: SettingsSnapshot) => void): void;
}

export const SETTINGS_CHANNELS = {
  load: 'settings:load',
  update: 'settings:update',
  shiftBriefing: 'settings:shift-briefing',
  setLaunchAtLogin: 'settings:launch-at-login',
  open: 'settings:open',
  copyKey: 'settings:copy-key',
  cerebro: 'settings:cerebro',
  changed: 'settings:changed',
} as const;
