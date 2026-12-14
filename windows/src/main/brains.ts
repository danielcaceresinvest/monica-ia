// The "brain" behind Mónica: which model OpenClaw uses, and how to set it up. Pure data and helpers,
// so the choices and the commands they turn into are tested without OpenClaw.

/** How the user connects a brain: with an API key, with a program on this computer, or by signing in. */
export type BrainAccess = 'key' | 'local' | 'login';

/** The brains on the main screen: the user signs in in the browser and pastes nothing. */
export const SIGN_IN_BRAINS = ['openrouter-free', 'chatgpt-plan', 'claude-plan'] as const;

export interface Brain {
  id: string;
  label: string;
  group: 'free' | 'paid';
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
  /** Only free models of the provider (OpenRouter's `:free` ones). */
  freeOnly?: boolean;
  /** For `login` brains: the OpenClaw command, run in a terminal, that signs in. */
  login?: string[];
  /** On the main screen, with a sign-in button; the rest are under «Avanzado». */
  featured?: boolean;
  /** The sign-in button's text, for featured brains. */
  button?: string;
  /** The provider name `openclaw models status` lists once signed in, when it is not `provider`. */
  credential?: string;
}

export const BRAINS: Brain[] = [
  {
    id: 'ollama',
    label: 'En tu ordenador (Ollama)',
    group: 'free',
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
    group: 'free',
    provider: 'openrouter',
    access: 'login',
    summary: 'Te creas una cuenta gratis en OpenRouter (con Google, GitHub o tu correo) y Mónica usa sus modelos gratuitos. OpenClaw prueba cuáles saben usar herramientas y se queda con el mejor.',
    cost: 'Gratis, con límite diario',
    privacy: 'Los proveedores gratuitos pueden guardar lo que preguntas',
    speed: 'Variable',
    tools: 'Según el modelo; se prueban antes',
    suggested: [],
    freeOnly: true,
    featured: true,
    button: 'Entrar con OpenRouter',
  },
  {
    id: 'groq',
    label: 'Groq',
    group: 'free',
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
    group: 'free',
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
  {
    id: 'claude-plan',
    label: 'Claude, con tu suscripción',
    group: 'paid',
    provider: 'anthropic',
    access: 'login',
    summary: 'Usa tu plan Pro o Max de Claude a través de Claude Code, el programa oficial de Anthropic. Si no lo tienes, Mónica lo instala; después inicias sesión en el navegador.',
    cost: 'Incluido en tu plan de Claude',
    privacy: 'En la nube de Anthropic',
    speed: 'Rápido',
    tools: 'Excelentes',
    suggested: ['anthropic/claude-sonnet-5-5', 'anthropic/claude-opus-5-5', 'anthropic/claude-opus-5'],
    featured: true,
    button: 'Entrar con Claude',
    credential: 'claude-cli',
  },
  {
    id: 'claude-key',
    label: 'Claude, con clave API',
    group: 'paid',
    provider: 'anthropic',
    access: 'key',
    summary: 'Claude de Anthropic, pagando por uso con una clave de la consola de Anthropic.',
    cost: 'Pago por uso',
    privacy: 'En la nube de Anthropic',
    speed: 'Rápido',
    tools: 'Excelentes',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    suggested: ['anthropic/claude-sonnet-5-5', 'anthropic/claude-opus-5-5', 'anthropic/claude-opus-5'],
  },
  {
    id: 'chatgpt-plan',
    label: 'ChatGPT, con tu suscripción',
    group: 'paid',
    provider: 'openai',
    access: 'login',
    summary: 'Usa tu plan de ChatGPT (Plus, Pro, Business…). Inicias sesión una vez en el navegador.',
    cost: 'Incluido en tu plan de ChatGPT',
    privacy: 'En la nube de OpenAI',
    speed: 'Rápido',
    tools: 'Excelentes',
    suggested: ['openai/gpt-6-astra', 'openai/gpt-5.5'],
    login: ['models', 'auth', 'login', '--provider', 'openai', '--set-default'],
    featured: true,
    button: 'Entrar con ChatGPT',
  },
  {
    id: 'openai-key',
    label: 'OpenAI, con clave API',
    group: 'paid',
    provider: 'openai',
    access: 'key',
    summary: 'Los modelos de OpenAI, pagando por uso con una clave de su plataforma.',
    cost: 'Pago por uso',
    privacy: 'En la nube de OpenAI',
    speed: 'Rápido',
    tools: 'Excelentes',
    keyUrl: 'https://platform.openai.com/api-keys',
    suggested: ['openai/gpt-6-astra', 'openai/gpt-5.6-luna'],
  },
  {
    id: 'other',
    label: 'Otro proveedor',
    group: 'paid',
    provider: '',
    access: 'login',
    summary: 'Cualquiera de los más de 80 proveedores de OpenClaw (Mistral, DeepSeek, xAI…), con su asistente de configuración.',
    cost: 'Según el proveedor',
    privacy: 'Según el proveedor',
    speed: 'Según el proveedor',
    tools: 'Según el modelo',
    suggested: [],
    login: ['models', 'auth', 'add'],
  },
];

export function findBrain(id: string): Brain | undefined {
  return BRAINS.find((b) => b.id === id);
}

/** The name OpenClaw lists a brain's credentials under once it is connected. */
export function credentialOf(brain: Brain): string {
  return brain.credential ?? brain.provider;
}

/**
 * The brain a model belongs to, from its provider and the credentials OpenClaw has. A Claude model
 * runs on the Claude plan when OpenClaw has a Claude Code login; OpenAI keys and ChatGPT sign-ins
 * look the same, so an OpenAI model counts as the ChatGPT plan, the usual way in.
 */
export function brainForModel(model: string | null, providers: string[] = []): Brain | undefined {
  if (!model) return undefined;
  const provider = model.split('/')[0];
  if (provider === 'openrouter') return model.endsWith(':free') ? findBrain('openrouter-free') : findBrain('other');
  if (provider === 'anthropic') return findBrain(providers.includes('claude-cli') ? 'claude-plan' : 'claude-key');
  if (provider === 'openai') return findBrain('chatgpt-plan');
  return BRAINS.find((b) => b.provider === provider && !b.featured) ?? BRAINS.find((b) => b.provider === provider);
}

/** The model to use from what the provider offers: a suggested one, else the first that fits. */
export function pickModel(brain: Brain, offered: string[]): string | null {
  const usable = brain.freeOnly ? offered.filter((m) => m.endsWith(':free')) : offered;
  return brain.suggested.find((m) => usable.includes(m)) ?? usable[0] ?? null;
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

/**
 * Connects a Claude plan: OpenClaw checks that Claude Code is signed in and runs Claude models through
 * it. The first time it also does OpenClaw's own first setup.
 */
export function claudeArgs(firstTime: boolean): string[] {
  return [
    'onboard',
    '--non-interactive',
    '--accept-risk',
    '--auth-choice',
    'anthropic-cli',
    ...(firstTime ? ['--flow', 'quickstart', '--mode', 'local', '--install-daemon'] : ['--skip-daemon']),
    '--skip-channels',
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

/** Model ids from `openclaw models list --json` or `openclaw models scan --json`. */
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
