#!/usr/bin/env node
// A stand-in for `openclaw acp` that speaks just enough ACP to drive Mónica without an agent.
// Used by the tests and by `npm run dev:fake`. Start it as: node fake-openclaw.mjs acp --session <key> …
//
// Replies depend on the prompt:
//   "tiempo"   a web tool call, then a weather answer
//   "correo"   a confirm card before acting
//   "permiso"  asks for permission first (the app must decline)
//   "muere"    the process exits mid-turn
//   "lento"    a long answer streamed slowly (to test cancelling)
//   anything else: repeats what it heard
// With `archived` in the state file (FAKE_OPENCLAW_STATE) it refuses every prompt until
// `gateway call sessions.patch` restores the session.
import fs from 'node:fs';
import readline from 'node:readline';

// Anything but `acp` is the command-line side (status, onboard, models …).
if (process.argv[2] !== 'acp') await import('./fake-openclaw-cli.mjs');

const delay = Number(process.env.FAKE_OPENCLAW_DELAY ?? 20);
const sessionId = 'fake-session';
let pending = null; // { id, cancelled }
const waiting = new Map();
let nextOwnId = 1000;

const send = (object) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...object }) + '\n');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const chunk = (text) =>
  send({ method: 'session/update', params: { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } } });
const tool = (kind, title) =>
  send({ method: 'session/update', params: { sessionId, update: { sessionUpdate: 'tool_call', toolCallId: `t${Date.now()}`, kind, title, status: 'in_progress' } } });

async function stream(turn, pieces) {
  for (const piece of pieces) {
    if (turn.cancelled) return false;
    chunk(piece);
    await sleep(delay);
  }
  return !turn.cancelled;
}

const archived = () => {
  try {
    return JSON.parse(fs.readFileSync(process.env.FAKE_OPENCLAW_STATE, 'utf8')).archived === true;
  } catch {
    return false;
  }
};

async function prompt(id, text) {
  if (archived()) {
    const details = 'Session "agent:main:voz" is archived. Restore it before starting new work.';
    send({ id, error: { code: -32603, message: 'Internal error', data: { details } } });
    return;
  }
  const turn = { id, cancelled: false };
  pending = turn;
  const lower = text.toLowerCase();
  let pieces;
  if (lower.includes('muere')) {
    chunk('Me voy');
    process.exit(3);
  } else if (lower.includes('permiso')) {
    const ownId = nextOwnId++;
    send({ id: ownId, method: 'session/request_permission', params: { sessionId, options: [] } });
    const answer = await new Promise((resolve) => waiting.set(ownId, resolve));
    pieces = [`Permiso: ${answer?.outcome?.outcome ?? 'nada'}.`];
  } else if (lower.includes('tiempo')) {
    tool('fetch', 'mcp__openclaw__web_fetch: url: https://wttr.in/Sevilla');
    await sleep(delay * 3);
    pieces = ['En Sevilla h', 'ace sol, 33 grados ', 'y muy poca humedad. ', 'La mínima de esta noche ronda los 19.'];
  } else if (lower.includes('correo')) {
    tool('execute', 'mcp__openclaw__exec: command: gog gmail draft');
    pieces = ['[[tarjeta: confirmar | Enviar correo a Pablo | Asunto: Resumen de hoy]]', 'Lo tengo listo para Pablo. ¿Lo envío?'];
  } else if (lower.includes('lento')) {
    pieces = Array.from({ length: 40 }, (_, i) => `Frase número ${i + 1} de una respuesta muy larga. `);
  } else {
    pieces = [`Has dicho: ${text}. `, 'Es una respuesta de prueba.'];
  }
  const finished = await stream(turn, pieces);
  if (pending === turn) pending = null;
  send({ id, result: { stopReason: finished ? 'end_turn' : 'cancelled' } });
}

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  if (msg.method === undefined && waiting.has(msg.id)) {
    waiting.get(msg.id)(msg.result);
    waiting.delete(msg.id);
    return;
  }
  switch (msg.method) {
    case 'initialize':
      send({ id: msg.id, result: { protocolVersion: 1, agentCapabilities: {} } });
      break;
    case 'session/new':
      send({ id: msg.id, result: { sessionId } });
      break;
    case 'session/prompt': {
      const text = (msg.params?.prompt ?? []).map((p) => p.text ?? '').join(' ');
      void prompt(msg.id, text);
      break;
    }
    case 'session/cancel':
      if (pending) pending.cancelled = true;
      break;
    default:
      if (msg.id !== undefined) send({ id: msg.id, error: { code: -32601, message: `unknown method ${msg.method}` } });
  }
});
rl.on('close', () => process.exit(0));
process.stderr.write(`fake openclaw ready: ${process.argv.slice(2).join(' ')}\n`);
