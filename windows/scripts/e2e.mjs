// End-to-end check: runs the built app with a fake microphone that says
// "Mónica, ¿qué tiempo hace en Sevilla?", the fake OpenClaw, and muted output, then reads the log.
// Usage: npm run e2e   (needs the models: npm run models)
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixture = path.join(root, 'test/fixtures/monica-tiempo-sevilla.wav');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'volm-e2e-'));

/**
 * The fixture at 48 kHz (Chromium's fake device misreads 16 kHz files), with 5 s of silence before,
 * while the recognizer loads, and 20 s after.
 */
function paddedWav() {
  const src = fs.readFileSync(fixture);
  // Walk the RIFF chunks: files from macOS `say` start with a JUNK chunk.
  const chunks = {};
  for (let offset = 12; offset + 8 <= src.length; ) {
    const size = src.readUInt32LE(offset + 4);
    chunks[src.toString('ascii', offset, offset + 4)] = src.subarray(offset + 8, offset + 8 + size);
    offset += 8 + size + (size % 2);
  }
  const inRate = chunks['fmt '].readUInt32LE(4);
  const pcm = chunks.data;
  const rate = 48_000;
  const n = Math.floor((pcm.length / 2) * (rate / inRate));
  const up = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const x = (i * inRate) / rate;
    const a = Math.floor(x);
    const b = Math.min(a + 1, pcm.length / 2 - 1);
    const v = pcm.readInt16LE(a * 2) * (1 - (x - a)) + pcm.readInt16LE(b * 2) * (x - a);
    up.writeInt16LE(Math.round(v), i * 2);
  }
  const silence = (s) => Buffer.alloc(Math.round(rate * s) * 2);
  const data = Buffer.concat([silence(5), up, silence(20)]);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  const file = path.join(work, 'mic.wav');
  fs.writeFileSync(file, Buffer.concat([header, data]));
  return file;
}

const expected = [
  /(^|\s)wake$/m,
  /prompt: ¿qué tiempo hace en Sevilla\?/,
  /state thinking -> speaking/,
  /state speaking -> followUp/,
];

// The electron package exports the path of its binary.
const electron = createRequire(import.meta.url)(path.join(root, 'node_modules', 'electron'));
const args = [
  root,
  '--fake-openclaw',
  '--use-fake-device-for-media-stream',
  '--use-fake-ui-for-media-stream',
  `--use-file-for-fake-audio-capture=${paddedWav()}%noloop`,
  '--mute-audio',
  // The sandboxed audio service cannot read the WAV otherwise.
  '--no-sandbox',
];
const child = spawn(electron, args, {
  env: {
    ...process.env,
    VOLM_USER_DATA: path.join(work, 'profile'),
    VOLM_MODELS_DIR: process.env.VOLM_MODELS_DIR ?? path.join(root, 'models'),
    VOLM_LOG_STDOUT: '1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let log = '';
let next = 0;
const finish = (ok, why) => {
  child.kill();
  console.log(ok ? `e2e ok: ${why}` : `e2e FAILED: ${why}`);
  if (!ok) console.log(log.split('\n').filter((l) => !/ vol \[/.test(l)).join('\n'));
  process.exit(ok ? 0 : 1);
};
child.stdout.on('data', (d) => {
  log += d.toString();
  while (next < expected.length && expected[next].test(log)) next++;
  if (next === expected.length) finish(true, 'woke, asked OpenClaw, spoke the answer and waited for a follow-up');
});
child.stderr.on('data', () => {});
child.on('exit', (code) => finish(false, `app exited (${code})`));
setTimeout(() => finish(false, `timed out waiting for ${expected[next]}`), 60_000);
