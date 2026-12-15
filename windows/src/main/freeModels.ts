// The «Modelo» menu: OpenRouter's free models, which ones Mónica recommends, and how the menu names
// them. Pure data and helpers, so the menu is tested without Electron, OpenClaw or the network.

/** OpenRouter's router of free models: always there, whichever models come and go. */
export const OPENROUTER_FREE = 'openrouter/free';

/** OpenRouter's public list of models; reading it needs no account. */
export const MODELS_URL = 'https://openrouter.ai/api/v1/models';

export interface FreeModel {
  /** As OpenClaw names it: `openrouter/<maker>/<model>:free`. */
  id: string;
  name: string;
  maker: string;
  /** What sets it apart, in plain words, for the recommended ones. */
  note?: string;
}

/** Best first, weighing how often each one answers. All of them can use tools. */
export const RECOMMENDED: FreeModel[] = [
  { id: 'openrouter/nvidia/nemotron-3.5-super-vl:free', name: 'Nemotron 3.5 Super VL', maker: 'NVIDIA' },
  { id: 'openrouter/meta/muse-ember-1.1:free', name: 'Muse Ember 1.1', maker: 'Meta', note: 'el más rápido' },
  { id: 'openrouter/nvidia/nemotron-3-ultra-550b-a55b:free', name: 'Nemotron 3 Ultra', maker: 'NVIDIA', note: 'más grande y más lento' },
];

export const AUTOMATIC: FreeModel = { id: OPENROUTER_FREE, name: 'Automático', maker: '' };

/** Free, but of no use here: it only calls tools and never writes an answer. */
const SILENT = ['scaledown/toolcall:free'];

/** Mónica's instructions and tools already take some 40 000 tokens. */
const MIN_CONTEXT = 100_000;

/** The free models Mónica can use, from OpenRouter's public list. */
export function parseFreeModels(json: unknown): FreeModel[] {
  const list = (json as { data?: unknown } | null)?.data;
  if (!Array.isArray(list)) return [];
  const models: FreeModel[] = [];
  for (const item of list as Record<string, any>[]) {
    const id = item?.id;
    // `~` marks a second name for a model that is also listed under its own.
    if (typeof id !== 'string' || !id.endsWith(':free') || id.startsWith('~') || SILENT.includes(id)) continue;
    if (Number(item.pricing?.prompt) !== 0 || Number(item.pricing?.completion) !== 0) continue;
    if (!Array.isArray(item.supported_parameters) || !item.supported_parameters.includes('tools')) continue;
    if (!(Number(item.context_length) >= MIN_CONTEXT)) continue;
    // «NVIDIA: Nemotron 3.5 Super VL (free)»
    const full = String(item.name ?? id).replace(/\s*\(free\)\s*$/i, '');
    const colon = full.indexOf(': ');
    models.push({ id: `openrouter/${id}`, name: full.slice(colon < 0 ? 0 : colon + 2).trim(), maker: colon < 0 ? '' : full.slice(0, colon) });
  }
  return models;
}

/**
 * What to offer: the recommended ones OpenRouter still has, then the rest. A free DeepSeek goes first
 * whenever there is one. Without OpenRouter's list, the recommended ones.
 */
export function modelChoices(offered: FreeModel[] | null): { main: FreeModel[]; more: FreeModel[] } {
  if (!offered?.length) return { main: [...RECOMMENDED, AUTOMATIC], more: [] };
  const main = [
    ...offered.filter((m) => m.id.startsWith('openrouter/deepseek/')),
    ...RECOMMENDED.filter((r) => offered.some((m) => m.id === r.id)),
  ];
  return { main: [...main, AUTOMATIC], more: offered.filter((m) => !main.some((x) => x.id === m.id)) };
}

/** A model's name for the user, also for one set up outside Mónica. */
export function modelName(id: string, offered: FreeModel[] | null): string {
  const known = [AUTOMATIC, ...(offered ?? []), ...RECOMMENDED].find((m) => m.id === id);
  return known?.name ?? id.split('/').pop()!.replace(/:free$/, '');
}

export interface ModelState {
  /** OpenClaw has been asked; until then the menu cannot say which model is in use. */
  known: boolean;
  /** There is an OpenRouter account to use the free models with. */
  connected: boolean;
  current: string | null;
  /** OpenRouter's free models, or null when its list could not be read. */
  offered: FreeModel[] | null;
  /** The model Mónica is changing to. */
  switching: string | null;
}

export interface ModelEntry {
  id: string;
  label: string;
  checked: boolean;
}

/** The menu's title and entries. */
export function modelMenu(state: ModelState): { label: string; main: ModelEntry[]; more: ModelEntry[] } {
  const label = state.switching
    ? `Cambiando a ${modelName(state.switching, state.offered)}…`
    : !state.known
      ? 'Modelo'
      : `Modelo: ${state.current ? modelName(state.current, state.offered) : 'sin elegir'}`;
  if (!state.connected) return { label, main: [], more: [] };
  const { main, more } = modelChoices(state.offered);
  const entry = (m: FreeModel, index: number): ModelEntry => ({
    id: m.id,
    label:
      m.id === OPENROUTER_FREE
        ? 'Automático: el que esté libre'
        : `${m.name}${m.maker ? ` · ${m.maker}` : ''}${index === 0 ? ' (recomendado)' : m.note ? ` (${m.note})` : ''}`,
    checked: m.id === state.current,
  });
  return { label, main: main.map(entry), more: more.map((m) => entry(m, -1)) };
}

/** What Mónica says after a change of model: the menu is closed by then. */
export function switchedText(ok: boolean, message: string, chosen: string, state: ModelState): string {
  if (ok) return chosen === OPENROUTER_FREE ? 'Ahora OpenRouter elige el modelo en cada pregunta.' : `Ahora pienso con ${modelName(chosen, state.offered)}.`;
  return state.current && state.current !== chosen ? `${message} Sigo con ${modelName(state.current, state.offered)}.` : message;
}
