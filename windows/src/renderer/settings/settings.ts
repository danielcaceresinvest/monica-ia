// Every preference, editable without touching config.json. Changes are saved as they happen.
import './settings.css';
import type { Settings } from '../../main/settings';
import { joinArgs, splitArgs } from '../../shared/argv';
import type { SettingsBridge, SettingsSnapshot } from '../../shared/settingsBridge';

const volm = (window as unknown as { volm: SettingsBridge }).volm;
const form = document.getElementById('settings') as HTMLFormElement;
const fields = [...form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('[data-key]')];
const launch = document.getElementById('launch-at-login') as HTMLInputElement;
const briefingTime = document.getElementById('briefing-time') as HTMLOutputElement;

// Rows that only work on some systems: holding a key needs Windows, opening at login is not on Linux.
const system = /Windows/.test(navigator.userAgent) ? 'windows' : /Mac OS/.test(navigator.userAgent) ? 'mac' : 'linux';
for (const row of document.querySelectorAll<HTMLElement>('[data-only]')) row.hidden = row.dataset.only !== system;
for (const row of document.querySelectorAll<HTMLElement>('[data-not]')) row.hidden = row.dataset.not === system;
let filling = false;

function showValue(field: HTMLInputElement): void {
  const out = field.parentElement?.querySelector('output');
  if (!out) return;
  const digits = Number(out.dataset.digits ?? 0);
  out.textContent = `${Number(field.value).toFixed(digits)}${out.dataset.unit ?? ''}`;
}

function fill(snapshot: SettingsSnapshot): void {
  filling = true;
  const prefs = snapshot.prefs as unknown as Record<string, unknown>;
  const voice = form.querySelector<HTMLSelectElement>('[data-key="voice"]')!;
  if (voice.options.length === 0) voice.append(...snapshot.voices.map((v) => new Option(v.label, v.id)));
  const key = form.querySelector<HTMLSelectElement>('[data-key="pushToTalkKey"]')!;
  if (key.options.length === 0) key.append(...snapshot.keys.map((k) => new Option(k.label, k.id)));

  for (const field of fields) {
    if (document.activeElement === field && field.type === 'text') continue;
    const value = prefs[field.dataset.key!];
    if (field instanceof HTMLInputElement && field.type === 'checkbox') field.checked = Boolean(value);
    else if (field.dataset.kind === 'list') field.value = (value as string[]).join(', ');
    else if (field.dataset.kind === 'argv') field.value = joinArgs(value as string[]);
    else field.value = String(value);
    if (field instanceof HTMLInputElement && field.type === 'range') showValue(field);
  }
  launch.checked = snapshot.launchAtLogin;
  const p = snapshot.prefs;
  briefingTime.textContent = `${String(p.briefingHour).padStart(2, '0')}:${String(p.briefingMinute).padStart(2, '0')}`;
  briefingTime.parentElement!.classList.toggle('is-disabled', !p.briefingEnabled);
  key.classList.toggle('is-disabled', !p.pushToTalk);
  filling = false;
}

function read(field: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): unknown {
  if (field instanceof HTMLInputElement && field.type === 'checkbox') return field.checked;
  if (field instanceof HTMLInputElement && field.type === 'range') return Number(field.value);
  if (field.dataset.kind === 'list') return field.value.split(',').map((w) => w.trim()).filter(Boolean);
  if (field.dataset.kind === 'argv') return splitArgs(field.value);
  return field.value;
}

for (const field of fields) {
  const event = field instanceof HTMLInputElement && field.type === 'text' ? 'change' : 'input';
  field.addEventListener(event, () => {
    if (filling) return;
    const key = field.dataset.key as keyof Settings;
    const value = read(field);
    if (key === 'wakeWords' && (value as string[]).length === 0) return;
    if (field instanceof HTMLInputElement && field.type === 'range') showValue(field);
    volm.update({ [key]: value } as Partial<Settings>);
  });
}

launch.addEventListener('change', () => volm.setLaunchAtLogin(launch.checked));
for (const button of form.querySelectorAll<HTMLButtonElement>('[data-shift]')) {
  button.addEventListener('click', () => volm.shiftBriefing(Number(button.dataset.shift)));
}
for (const button of form.querySelectorAll<HTMLButtonElement>('[data-open]')) {
  button.addEventListener('click', () => volm.open(button.dataset.open as 'config' | 'log' | 'models'));
}
document.getElementById('open-cerebro')!.addEventListener('click', () => volm.openCerebro());
document.getElementById('copy-key')!.addEventListener('click', (event) => {
  volm.copyKey();
  const button = event.currentTarget as HTMLButtonElement;
  button.textContent = 'Copiada';
  setTimeout(() => (button.textContent = 'Copiar la clave'), 1500);
});

volm.onChanged(fill);
void volm.load().then(fill);
