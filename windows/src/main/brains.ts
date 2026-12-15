// The "brain" behind Mónica: which model OpenClaw uses, and how to set it up. Pure data and helpers,
// so the choices and the commands they turn into are tested without OpenClaw.

import { OPENROUTER_FREE, RECOMMENDED } from './freeModels';

/** How the user connects a brain: with a free API key, with a program on this computer, or by signing in. */
export type BrainAccess = 'key' | 'local' | 'login';

export interface Brain {
  id: string;
  label: string;
  /** OpenClaw's provider id. */
  provider: string;
  access: BrainAccess;
  /** One sentence on what it is, in the user's words. */
  summary: string;
  cost: string;
  privacy: string;
  speed: string;
  /** How well it handles tools (mail, calendar, the web), which Mónica relies on. */
  tools: string;
  /** Where to get a key, for `key` brains. */
  keyUrl?: string;
  /** Where to get the program, for `local` brains. */
  downloadUrl?: string;
  /** Preferred models, best first; the first one the provider offers is picked. */
  suggested: string[];
  /** On the main screen, with a sign-in button; the rest are under «Avanzado». */
  featured?: boolean;
  /** The sign-in button's text, for featured brains. */
  button?: string;
}

/** Every brain here is free: Mónica does not offer paid plans or paid keys. */
export const BRAINS: Brain[] = [
  {
    id: 'ollama',
    label: 'En tu ordenador (Ollama)',
    provider: 'ollama',
    access: 'local',
    summary: 'Un modelo que funciona en tu propio ordenador, sin internet. Necesita Ollama y un equipo con bastante memoria.',
    cost: 'Gratis',
    privacy: 'Nada sale de tu ordenador',
    speed: 'Depende de tu equipo',
    tools: 'Regular con modelos pequeños',
    downloadUrl: 'https://ollama.com/download',
    suggested: [],
  },
  {
    id: 'openrouter-free',
    label: 'OpenRouter, modelos gratis',
    provider: 'openrouter',
    access: 'login',
    summary: 'Te creas una cuenta gratis en OpenRouter (con Google, GitHub o tu correo) y Mónica usa sus modelos gratuitos. Cada pregunta gasta una petición, o varias si tiene que buscar algo o usar otras herramientas.',
    cost: 'Gratis, 50 peticiones al día',
    privacy: 'Los proveedores gratuitos pueden guardar lo que preguntas',
    speed: 'Variable',
    tools: 'Según el modelo',
    suggested: [...RECOMMENDED.map((m) => m.id), OPENROUTER_FREE],
    featured: true,
    button: 'Entrar con OpenRouter',
  },
  {
    id: 'groq',
    label: 'Groq',
    provider: 'groq',
    access: 'key',
    summary: 'Modelos abiertos en servidores muy rápidos, ideal para hablar. La cuota gratuita basta para el uso diario.',
    cost: 'Cuota gratis con límites',
    privacy: 'En la nube de Groq',
    speed: 'Muy rápido',
    tools: 'Buenas',
    keyUrl: 'https://console.groq.com/keys',
    suggested: ['groq/openai/gpt-oss-120b', 'groq/openai/gpt-oss-20b'],
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    provider: 'google',
    access: 'key',
    summary: 'Los modelos de Google. La clave de Google AI Studio tiene una cuota gratuita.',
    cost: 'Cuota gratis con límites',
    privacy: 'En el plan gratis, Google puede usar lo que preguntas para mejorar sus productos',
    speed: 'Rápido',
    tools: 'Buenas',
    keyUrl: 'https://aistudio.google.com/apikey',
    suggested: ['google/gemini-3.8-flash', 'google/gemini-4-argon'],
  },
];

export function findBrain(id: string): Brain | undefined {
  return BRAINS.find((b) => b.id === id);
}

/** The OpenClaw agent a session key belongs to: `main` for `agent:main:voz`. */
export function agentOf(sessionKey: string): string {
  return /^agent:([^:]+):/.exec(sessionKey)?.[1] ?? 'main';
}

/** The brain a model belongs to; undefined for one set up outside Mónica, such as a paid model. */
export function brainForModel(model: string | null): Brain | undefined {
  if (!model) return undefined;
  const provider = model.split('/')[0];
  if (provider === 'openrouter') return model === OPENROUTER_FREE || model.endsWith(':free') ? findBrain('openrouter-free') : undefined;
  return BRAINS.find((b) => b.provider === provider);
}

/** The model to use from what the provider offers: a suggested one, else the first that fits. */
export function pickModel(brain: Brain, offered: string[]): string | null {
  return brain.suggested.find((m) => offered.includes(m)) ?? offered[0] ?? null;
}

/**
 * The first-time setup of OpenClaw: a local Gateway, installed as a service, with no provider yet.
 * Keys go in afterwards through standard input, never on a command line other programs can read.
 */
export function onboardArgs(options: { installDaemon: boolean }): string[] {
  return [
    'onboard',
    '--non-interactive',
    '--accept-risk',
    '--flow',
    'quickstart',
    '--mode',
    'local',
    options.installDaemon ? '--install-daemon' : '--skip-daemon',
    '--skip-channels',
    '--auth-choice',
    'skip',
    '--json',
  ];
}

/** Connects Ollama: OpenClaw finds the local server and, without a model, picks one that can use tools. */
export function ollamaArgs(model: string | null, firstTime: boolean): string[] {
  return [
    'onboard',
    '--non-interactive',
    '--accept-risk',
    '--auth-choice',
    'ollama',
    ...(model ? ['--custom-model-id', model.replace(/^ollama\//, '')] : []),
    ...(firstTime ? ['--flow', 'quickstart', '--mode', 'local', '--install-daemon'] : ['--skip-daemon']),
    '--skip-channels',
    '--json',
  ];
}

/**
 * The JSON a command printed last. OpenClaw writes log lines before its JSON, so this looks for the
 * last line that opens an object or array and parses from there.
 */
export function parseJsonTail<T = unknown>(output: string): T | null {
  const lines = output.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!/^[[{]/.test(lines[i])) continue;
    try {
      return JSON.parse(lines.slice(i).join('\n')) as T;
    } catch {
      // Not the start of the JSON; keep looking further up.
    }
  }
  return null;
}

/**
 * Asks one model one short question, without the Gateway, to see that it answers. This replaces
 * `openclaw models scan`, which tries every free model: more than a dozen of the 50 requests a day
 * that OpenRouter gives for free, gone before the first question. It asks for some thinking, as a real
 * turn does: without `--thinking` OpenClaw turns it off here, and several free models refuse that.
 */
export function tryModelArgs(model: string): string[] {
  return ['infer', 'model', 'run', '--local', '--thinking', 'low', '--model', model, '--prompt', 'Responde solo: hola', '--json'];
}

/** What a failed try says about the account, when it is not just that model. */
export function accountProblem(result: { stdout: string; stderr: string }): 'unauthorized' | 'limit' | null {
  const text = `${result.stdout}\n${result.stderr}`;
  if (/\b401\b|No API key found/i.test(text)) return 'unauthorized';
  // «429 Provider returned error … temporarily rate-limited upstream» is that model being busy, not this
  // account running out: that one says «Rate limit exceeded: free-models-per-day».
  if (/free-models-per-|rate limit exceeded/i.test(text)) return 'limit';
  return null;
}

/** Model ids from `openclaw models list --json`. */
export function modelIds(json: unknown, provider?: string): string[] {
  const list = Array.isArray(json)
    ? json
    : ((json as { models?: unknown[]; candidates?: unknown[] } | null)?.models ?? (json as { candidates?: unknown[] } | null)?.candidates ?? []);
  const ids: string[] = [];
  for (const item of list) {
    const raw = typeof item === 'string' ? item : ((item as { key?: string; id?: string }).key ?? (item as { id?: string }).id);
    if (!raw) continue;
    const id = provider && !raw.startsWith(`${provider}/`) ? `${provider}/${raw.replace(/^~/, '')}` : raw;
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

/**
 * Why OpenClaw could not install its Gateway service, in words for the user, or null when that is not
 * what failed. Onboarding writes its config first and installs the service last, so this failure
 * leaves OpenClaw configured with nothing running.
 */
export function serviceProblem(result: { stdout: string; stderr: string }): string | null {
  const text = `${result.stderr}\n${result.stdout}`.replace(/\x1b\[[0-9;]*m/g, '');
  const json = parseJsonTail<{ phase?: string }>(result.stdout);
  if (json?.phase !== 'daemon-install' && !/service install failed|SERVICE_DEFINITION_/i.test(text)) return null;
  // systemd refuses a unit folder others can write to; OpenClaw names the folder that is too open.
  const unsafe = /\[unsafe-permissions\][^\n]*?"([^"\n]+)"/.exec(text);
  if (unsafe) {
    const dir = unsafe[1];
    return (
      `OpenClaw no instala su servicio porque otros usuarios pueden escribir en ${dir}. ` +
      `Si esa carpeta es tuya, quítales el permiso con chmod go-w "${dir}" (sin -R ni sudo) y vuelve a pulsar el botón.`
    );
  }
  const line = text
    .split('\n')
    .map((l) => l.trim())
    .find((l) => /service install failed|SERVICE_DEFINITION_/i.test(l));
  const reason = line?.replace(/^.*?failed:\s*/i, '');
  return `OpenClaw no ha podido instalar su servicio, el Gateway${reason ? `: ${reason}` : '.'}`;
}

/** What `openclaw gateway status --json` says about the local setup. */
export function gatewayState(json: unknown): { configured: boolean; running: boolean; service: boolean } {
  const g = json as { config?: { cli?: { exists?: boolean } }; rpc?: { ok?: boolean }; service?: { loaded?: boolean } } | null;
  return { configured: g?.config?.cli?.exists === true, running: g?.rpc?.ok === true, service: g?.service?.loaded === true };
}
