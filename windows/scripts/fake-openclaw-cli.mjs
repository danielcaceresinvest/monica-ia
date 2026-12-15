// The command-line side of the fake OpenClaw: just enough of `openclaw --version`, `gateway status`,
// `onboard` and `models …` to drive the brain setup in tests and with `npm run start:fake`.
//
// State lives in the JSON file named by FAKE_OPENCLAW_STATE (a fresh, unconfigured OpenClaw when the
// file does not exist yet). Without that variable it acts as a configured OpenClaw on a fake model.
// FAKE_OLLAMA=1 pretends a local Ollama server with one model is running. FAKE_LOGIN=hang makes
// `models auth login` wait for a browser that never answers. FAKE_DAEMON=unsafe makes installing
// the Gateway service fail like systemd does with a folder others can write to (issue #21). The
// Claude Code login is the `claudeLoggedIn` field, which fake-claude.mjs sets.
import fs from 'node:fs';

const file = process.env.FAKE_OPENCLAW_STATE;
const state = file
  ? fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, 'utf8'))
    : { configured: false, model: null, providers: [], calls: [] }
  : { configured: true, model: 'fake/eco', providers: ['fake'], calls: [] };

const CATALOG = {
  groq: ['groq/openai/gpt-oss-120b', 'groq/openai/gpt-oss-20b', 'groq/qwen/qwen3.6-27b'],
  google: ['google/gemini-4-argon', 'google/gemini-3.8-flash'],
  anthropic: ['anthropic/claude-opus-5-5', 'anthropic/claude-sonnet-5-5'],
  openai: ['openai/gpt-6-astra', 'openai/gpt-5.6-luna'],
  openrouter: ['openrouter/auto', 'openrouter/z-ai/glm-5.3:free', 'openrouter/google/gemma-4-31b-it:free'],
  ollama: ['ollama/gemma4:e4b'],
};

const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const value = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const out = (object) => process.stdout.write(`[fake] some log line first\n${JSON.stringify(object, null, 2)}\n`);
// Atomic, because status checks run several of these at once and must never read a half-written file.
const save = () => {
  if (!file) return;
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, file);
};
const readStdin = () =>
  new Promise((resolve) => {
    let data = '';
    process.stdin.on('data', (d) => (data += d));
    process.stdin.on('end', () => resolve(data.trim()));
  });

state.calls = [...(state.calls ?? []), args.filter((a, i) => !/^--.*key$/i.test(args[i - 1] ?? '')).join(' ')];
let code = 0;
const [first, second, third] = args;
// The Gateway runs when OpenClaw is configured and its service was installed, unless `gatewayDown`.
const service = () => state.configured && state.service !== false;
const running = () => service() && !state.gatewayDown;
const UNSAFE = [
  'Gateway service install failed: SERVICE_DEFINITION_UNKNOWN: [unsafe-permissions] The service directory (~/.config/systemd/user) or its nearest existing ancestor "/home/ana/.config/systemd/user" is group/world-writable. Inspect ownership and permissions locally. If the path is yours and not intentionally shared, remove group/other write access with chmod go-w <path>, then retry. Use 0700 for private directories; ask the deployment owner about shared paths. Do not use recursive chmod or sudo to bypass this check.',
  'Tip: rerun `openclaw gateway install` after fixing the error.',
];
/** Onboarding with --install-daemon under FAKE_DAEMON=unsafe: the config is written, the service is not. */
const daemonFails = () => {
  if (process.env.FAKE_DAEMON !== 'unsafe' || !has('--install-daemon')) return false;
  state.configured = true;
  state.service = false;
  process.stdout.write('Updated ~/.openclaw/openclaw.json\nBackup: ~/.openclaw/openclaw.json.bak\n');
  process.stderr.write(`${UNSAFE.join('\n')}\n`);
  process.stdout.write(`${JSON.stringify({ ok: false, phase: 'daemon-install', daemonInstall: { requested: true, installed: false } })}\n`);
  code = 1;
  return true;
};

if (first === '--version') {
  process.stdout.write('OpenClaw 2026.0.0-fake\n');
} else if (first === 'gateway' && second === 'status') {
  out({ config: { cli: { path: '/fake/openclaw.json', exists: state.configured } }, rpc: { ok: running() }, service: { loaded: service() } });
} else if (first === 'gateway' && second === 'install') {
  if (process.env.FAKE_DAEMON === 'unsafe') {
    process.stderr.write(`${UNSAFE[0]}\n`);
    code = 1;
  } else {
    state.service = true;
    out({ ok: true, installed: true });
  }
} else if (first === 'gateway' && second === 'call') {
  const params = JSON.parse(value('--params') ?? '{}');
  if (third === 'sessions.describe') {
    out({ session: { key: params.key, sessionId: 'fake-id', archived: state.archived === true } });
  } else if (third === 'sessions.patch' && params.expectedSessionId === 'fake-id' && !state.archiveStuck) {
    state.archived = params.archived;
    out({ ok: true, key: params.key });
  } else {
    process.stderr.write('Gateway call failed: INVALID_REQUEST\n');
    code = 1;
  }
} else if (first === 'onboard') {
  if (!has('--accept-risk')) {
    process.stderr.write('Non-interactive onboarding requires --accept-risk\n');
    code = 1;
  } else if (value('--auth-choice') === 'ollama') {
    if (process.env.FAKE_OLLAMA !== '1') {
      process.stderr.write('Ollama is not reachable at http://127.0.0.1:11434\n');
      code = 1;
    } else if (!daemonFails()) {
      state.configured = true;
      state.model = `ollama/${value('--custom-model-id') ?? 'gemma4:e4b'}`;
      state.providers = [...new Set([...state.providers, 'ollama'])];
      out({ ok: true, authChoice: 'ollama' });
    }
  } else if (value('--auth-choice') === 'anthropic-cli') {
    if (!state.claudeLoggedIn) {
      process.stderr.write('[openclaw] Reason: Auth choice "anthropic-cli" requires a signed-in Claude CLI.\n');
      code = 1;
    } else if (!daemonFails()) {
      state.configured = true;
      state.model = 'anthropic/claude-opus-5-5';
      state.providers = [...new Set([...state.providers, 'claude-cli'])];
      out({ ok: true, authChoice: 'anthropic-cli', installDaemon: has('--install-daemon') });
    }
  } else if (!daemonFails()) {
    state.configured = true;
    out({ ok: true, mode: 'local', authChoice: value('--auth-choice'), installDaemon: has('--install-daemon') });
  }
} else if (first === 'models' && second === 'status') {
  const provider = state.model?.split('/')[0];
  const usable =
    state.model && (state.providers.includes(provider) || state.model.startsWith('fake/') || (provider === 'anthropic' && state.providers.includes('claude-cli')));
  if (has('--check')) code = usable ? 0 : 1;
  else out({ configPath: '/fake/openclaw.json', resolvedDefault: state.model, auth: { providers: state.providers.map((provider) => ({ provider })) } });
} else if (first === 'models' && second === 'list') {
  const provider = value('--provider');
  const models = state.providers.includes(provider) ? (CATALOG[provider] ?? []) : [];
  out({ count: models.length, models: models.map((key) => ({ key, name: key })) });
} else if (first === 'models' && second === 'set') {
  state.model = third;
  process.stdout.write(`Default model: ${third}\n`);
} else if (first === 'models' && second === 'auth' && third === 'login') {
  if (!process.stdin.isTTY) {
    process.stderr.write('models auth login requires an interactive TTY.\n');
    code = 1;
  } else {
    process.stdout.write('\x1b[2m│\x1b[0m\n\x1b[32m◇\x1b[0m  Browser will open for OpenAI authentication.\r\n');
    process.stdout.write('Open: https://auth.openai.com/oauth/authorize?client=fake\r\n');
    if (process.env.FAKE_LOGIN === 'hang') await new Promise(() => setInterval(() => {}, 1000));
    state.providers = [...new Set([...state.providers, value('--provider')])];
    if (has('--set-default')) state.model = 'openai/gpt-6-astra';
    process.stdout.write('\x1b[32m◆\x1b[0m  OpenAI sign-in complete\r\n');
  }
} else if (first === 'models' && second === 'auth' && third === 'paste-api-key') {
  const key = await readStdin();
  if (!key) {
    process.stderr.write('No API key provided\n');
    code = 1;
  } else {
    state.providers = [...new Set([...state.providers, value('--provider')])];
    state.lastKey = key;
  }
} else if (first === 'models' && second === 'scan') {
  if (!state.providers.includes('openrouter')) {
    process.stderr.write('OpenRouter API key required for probes\n');
    code = 1;
  } else {
    if (has('--set-default')) state.model = 'openrouter/z-ai/glm-5.3:free';
    out([{ id: 'z-ai/glm-5.3:free', tools: true }]);
  }
} else {
  process.stderr.write(`fake openclaw: unknown command ${args.join(' ')}\n`);
  code = 2;
}

save();
process.exit(code);
