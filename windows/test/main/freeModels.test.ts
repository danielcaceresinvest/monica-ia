import { describe, expect, it } from 'vitest';
import { type ModelState, RECOMMENDED, modelChoices, modelMenu, modelName, parseFreeModels, switchedText } from '../../src/main/freeModels';

const BEST = RECOMMENDED[0].id;

/** An entry of https://openrouter.ai/api/v1/models, cut down to what Mónica reads. */
const entry = (id: string, name: string, extra: object = {}) => ({
  id,
  name,
  context_length: 1_000_000,
  pricing: { prompt: '0', completion: '0' },
  supported_parameters: ['max_tokens', 'tools'],
  ...extra,
});

const LIST = {
  data: [
    entry('nvidia/nemotron-3.5-super-vl:free', 'NVIDIA: Nemotron 3.5 Super VL (free)'),
    entry('google/gemma-4-26b-a4b-it:free', 'Google: Gemma 4 26B A4B  (free)'),
    entry('~z-ai/glm-latest:free', 'Z.ai: GLM Latest (free)'),
    entry('scaledown/toolcall:free', 'ScaleDown: Toolcall (free)'),
    entry('some/no-tools:free', 'Some: No Tools (free)', { supported_parameters: ['max_tokens'] }),
    entry('some/small:free', 'Some: Small (free)', { context_length: 32_000 }),
    entry('deepseek/deepseek-v4.1-flash', 'DeepSeek: DeepSeek V4.1 Flash', { pricing: { prompt: '0.00000005', completion: '0.00000048' } }),
    entry('google/lyria-3-pro-preview', 'Google: Lyria 3 Pro Preview'),
  ],
};

const state = (extra: Partial<ModelState> = {}): ModelState => ({ known: true, connected: true, current: BEST, offered: parseFreeModels(LIST), switching: null, ...extra });

describe('free models', () => {
  it('keeps the free ones that can talk and use tools', () => {
    expect(parseFreeModels(LIST)).toEqual([
      { id: 'openrouter/nvidia/nemotron-3.5-super-vl:free', name: 'Nemotron 3.5 Super VL', maker: 'NVIDIA' },
      { id: 'openrouter/google/gemma-4-26b-a4b-it:free', name: 'Gemma 4 26B A4B', maker: 'Google' },
    ]);
    for (const odd of [null, {}, { data: 'x' }, { data: [null, {}] }]) expect(parseFreeModels(odd)).toEqual([]);
  });

  it('puts a free DeepSeek first whenever OpenRouter has one', () => {
    const offered = parseFreeModels({ data: [...LIST.data, entry('deepseek/deepseek-v4.1-flash:free', 'DeepSeek: DeepSeek V4.1 Flash (free)')] });
    expect(modelChoices(offered).main.map((m) => m.name)).toEqual(['DeepSeek V4.1 Flash', 'Nemotron 3.5 Super VL', 'Automático']);
  });

  it('offers the recommended ones when the list cannot be read', () => {
    expect(modelChoices(null)).toEqual({ main: [...RECOMMENDED, expect.objectContaining({ id: 'openrouter/free' })], more: [] });
  });

  it('names any model', () => {
    expect(modelName(BEST, null)).toBe('Nemotron 3.5 Super VL');
    expect(modelName('anthropic/claude-sonnet-5', null)).toBe('claude-sonnet-5');
    expect(modelName('openrouter/new/thing:free', null)).toBe('thing');
  });
});

describe('the model menu', () => {
  it('ticks the model in use', () => {
    const menu = modelMenu(state());
    expect(menu.label).toBe('Modelo: Nemotron 3.5 Super VL');
    expect(menu.main).toEqual([
      { id: BEST, label: 'Nemotron 3.5 Super VL · NVIDIA (recomendado)', checked: true },
      { id: 'openrouter/free', label: 'Automático: el que esté libre', checked: false },
    ]);
    expect(menu.more).toEqual([{ id: 'openrouter/google/gemma-4-26b-a4b-it:free', label: 'Gemma 4 26B A4B · Google', checked: false }]);
  });

  it('ticks none with a model of another provider, and lists none without an account', () => {
    const paid = modelMenu(state({ current: 'anthropic/claude-sonnet-5' }));
    expect(paid.label).toBe('Modelo: claude-sonnet-5');
    expect([...paid.main, ...paid.more].some((m) => m.checked)).toBe(false);
    expect(modelMenu(state({ connected: false, current: null }))).toEqual({ label: 'Modelo: sin elegir', main: [], more: [] });
  });

  it('says what it is doing', () => {
    expect(modelMenu(state({ known: false })).label).toBe('Modelo');
    expect(modelMenu(state({ switching: 'openrouter/free' })).label).toBe('Cambiando a Automático…');
    expect(switchedText(true, 'Listo.', BEST, state())).toBe('Ahora pienso con Nemotron 3.5 Super VL.');
    expect(switchedText(true, 'Listo.', 'openrouter/free', state())).toMatch(/OpenRouter elige/);
    expect(switchedText(false, 'Muse no contesta.', 'openrouter/meta/muse-ember-1.1:free', state())).toBe('Muse no contesta. Sigo con Nemotron 3.5 Super VL.');
  });
});
