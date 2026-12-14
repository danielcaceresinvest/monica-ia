// Picks the model Mónica thinks with, and installs OpenClaw when it is missing.
import './cerebro.css';
import type { Brain } from '../../main/brains';
import type { ApplyResult, CerebroBridge, CerebroStatus } from '../../shared/cerebroBridge';

const volm = (window as unknown as { volm: CerebroBridge }).volm;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const statusBox = $('status');
const installBox = $('install');
const chooseBox = $('choose');
const detail = $('detail');
const message = $('message');
const log = $<HTMLPreElement>('log');
const keyInput = $<HTMLInputElement>('key');
const modelSelect = $<HTMLSelectElement>('model');
const risk = $<HTMLInputElement>('risk');
const applyButton = $<HTMLButtonElement>('apply');

let brains: Brain[] = [];
let status: CerebroStatus | null = null;
let selected: Brain | null = null;
let working = false;

function text(tag: string, content: string, className?: string): HTMLElement {
  const el = document.createElement(tag);
  el.textContent = content;
  if (className) el.className = className;
  return el;
}

function say(content: string, kind: 'ok' | 'error' | '' = ''): void {
  message.textContent = content;
  message.className = kind;
}

function renderStatus(): void {
  statusBox.replaceChildren();
  if (!status) return;
  if (!status.found) {
    statusBox.append(text('p', 'OpenClaw no está instalado. Mónica lo necesita para pensar.'));
  } else {
    const line = text('p', '');
    line.append(text('strong', `OpenClaw ${status.version ?? ''}`.trim()), ` · ${status.label ?? ''}`);
    statusBox.append(line);
    if (!status.configured) {
      statusBox.append(text('p', 'Todavía sin configurar: elige un cerebro y Mónica lo prepara.'));
    } else {
      const now = text('p', status.model ? 'Ahora piensa con ' : 'Todavía no tiene modelo.');
      if (status.model) {
        now.append(text('strong', status.model));
        now.append(text('span', status.ready ? 'funciona' : 'sin comprobar', `badge ${status.ready ? 'ok' : 'warn'}`));
      }
      statusBox.append(now);
      if (!status.running) statusBox.append(text('p', 'El Gateway de OpenClaw no responde ahora mismo.', 'hint'));
    }
  }
  installBox.hidden = status.found;
  $('wizard').hidden = !status.found;
  chooseBox.hidden = !status.found;
  detail.hidden = !status.found || !selected;
}

function renderBrains(): void {
  for (const group of ['free', 'paid'] as const) {
    const box = chooseBox.querySelector<HTMLElement>(`[data-group="${group}"]`)!;
    box.replaceChildren(
      ...brains
        .filter((b) => b.group === group)
        .map((brain) => {
          const label = document.createElement('label');
          label.className = 'brain';
          const radio = document.createElement('input');
          radio.type = 'radio';
          radio.name = 'brain';
          radio.value = brain.id;
          radio.checked = selected?.id === brain.id;
          radio.addEventListener('change', () => select(brain));
          const name = text('span', brain.label);
          if (status?.brain === brain.id) name.append(text('span', 'en uso', 'current'));
          label.append(radio, name, text('span', brain.cost, 'cost'));
          return label;
        }),
    );
  }
}

async function select(brain: Brain, clear = true): Promise<void> {
  selected = brain;
  detail.hidden = false;
  $('detail-title').textContent = brain.label;
  $('detail-summary').textContent = brain.summary;
  $('fact-cost').textContent = brain.cost;
  $('fact-privacy').textContent = brain.privacy;
  $('fact-speed').textContent = brain.speed;
  $('fact-tools').textContent = brain.tools;
  const hasCredentials = Boolean(status?.providers.includes(brain.provider));
  $('part-key').hidden = brain.access !== 'key';
  $('part-local').hidden = brain.access !== 'local';
  $('part-login').hidden = brain.access !== 'login';
  $('key-saved').hidden = !hasCredentials;
  $('get-key').hidden = !brain.keyUrl;
  $('part-risk').hidden = Boolean(status?.configured);
  if (clear) {
    keyInput.value = '';
    say('');
  }
  await fillModels(brain, hasCredentials || brain.access === 'local');
}

async function fillModels(brain: Brain, known: boolean): Promise<void> {
  const part = $('part-model');
  modelSelect.replaceChildren(new Option(brain.freeOnly ? 'El mejor gratis (se prueban)' : 'El recomendado', ''));
  // Until the provider has credentials, OpenClaw cannot list its models.
  part.hidden = !known || brain.id === 'other';
  if (part.hidden) return;
  modelSelect.disabled = true;
  const models = await volm.models(brain.id).catch(() => [] as string[]);
  if (selected?.id !== brain.id) return;
  modelSelect.append(...models.map((m) => new Option(m, m, false, m === status?.model)));
  modelSelect.disabled = false;
}

function busy(on: boolean): void {
  working = on;
  for (const button of document.querySelectorAll('button')) button.disabled = on;
  for (const input of document.querySelectorAll('input, select')) (input as HTMLInputElement).disabled = on;
}

async function run(task: () => Promise<ApplyResult>): Promise<void> {
  if (working) return;
  busy(true);
  log.textContent = '';
  log.hidden = true;
  try {
    const result = await task();
    say(result.message, result.ok ? 'ok' : 'error');
    status = result.status ?? (await volm.refresh());
  } catch (error) {
    say(String(error), 'error');
  } finally {
    busy(false);
    renderStatus();
    renderBrains();
    if (selected) await select(selected, false);
  }
}

volm.onLine((line) => {
  log.hidden = false;
  log.textContent += `${line}\n`;
  log.scrollTop = log.scrollHeight;
});

$('install-button').addEventListener('click', () => {
  say('Instalando OpenClaw…');
  void run(() => volm.install());
});

applyButton.addEventListener('click', () => {
  if (!selected) return;
  if (!status?.configured && !risk.checked && selected.access !== 'local') {
    say('Para la primera configuración tienes que aceptar el aviso.', 'error');
    return;
  }
  const brain = selected;
  say(`Conectando ${brain.label}…`);
  void run(() =>
    volm.apply({ brain: brain.id, key: keyInput.value, model: modelSelect.value || undefined, acceptRisk: risk.checked || Boolean(status?.configured) }),
  );
});

$('login').addEventListener('click', () => {
  if (selected) void volm.terminal({ brain: selected.id }).then((r) => say(r.message, r.ok ? '' : 'error'));
});
$('wizard').addEventListener('click', () => void volm.terminal({ wizard: true }).then((r) => say(r.message, r.ok ? '' : 'error')));
$('get-key').addEventListener('click', () => selected?.keyUrl && volm.openUrl(selected.keyUrl));
$('get-ollama').addEventListener('click', () => selected?.downloadUrl && volm.openUrl(selected.downloadUrl));
$('refresh').addEventListener('click', () => void run(async () => ({ ok: true, message: '', status: await volm.refresh() })));

void volm.load().then((data) => {
  brains = data.brains;
  status = data.status;
  selected = brains.find((b) => b.id === status?.brain) ?? null;
  renderStatus();
  renderBrains();
  if (selected) void select(selected);
});
