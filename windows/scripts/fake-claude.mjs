// A fake Claude Code for the brain setup tests: `claude auth status --json` and `claude auth login`,
// which, like the real one, wants a terminal. It keeps its login in the fake OpenClaw's state file
// (FAKE_OPENCLAW_STATE), where the fake `openclaw onboard --auth-choice anthropic-cli` looks for it.
import fs from 'node:fs';

const file = process.env.FAKE_OPENCLAW_STATE;
const state = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { configured: false, model: null, providers: [], calls: [] };
const save = () => {
  if (!file) return;
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, file);
};
const args = process.argv.slice(2);
state.claudeCalls = [...(state.claudeCalls ?? []), args.join(' ')];
let code = 0;

if (args[0] === '--version') {
  process.stdout.write('2.1.0 (Claude Code)\n');
} else if (args[0] === 'auth' && args[1] === 'status') {
  process.stdout.write(`${JSON.stringify({ loggedIn: state.claudeLoggedIn === true, authMethod: state.claudeLoggedIn ? 'claude.ai' : 'none' }, null, 2)}\n`);
} else if (args[0] === 'auth' && args[1] === 'login') {
  if (!process.stdin.isTTY) {
    process.stderr.write('Error: Raw mode is not supported on the current process.stdin\n');
    code = 1;
  } else {
    process.stdout.write('Opening browser to sign in…\r\nhttps://claude.ai/oauth/authorize?code=true&fake=1\r\n');
    state.claudeLoggedIn = true;
    process.stdout.write('Login successful.\r\n');
  }
} else {
  process.stderr.write(`fake claude: unknown command ${args.join(' ')}\n`);
  code = 2;
}

save();
process.exit(code);
