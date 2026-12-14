// Puts the speech engine's native module for another system into node_modules, so the installer for
// that system can be built from this machine. npm only installs the one for the machine it runs on.
//
//   node scripts/native.mjs win32 x64
//   node scripts/native.mjs linux arm64
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const [platform, arch] = process.argv.slice(2);
if (!platform || !arch) {
  console.error('usage: node scripts/native.mjs <win32|linux|darwin> <x64|arm64>');
  process.exit(1);
}
// sherpa-onnx names its Windows packages "win", not "win32".
const name = `sherpa-onnx-${platform === 'win32' ? 'win' : platform}-${arch}`;
const version = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'sherpa-onnx-node', 'package.json'), 'utf8')).version;
const dest = path.join(root, 'node_modules', name);

const installed = fs.existsSync(path.join(dest, 'package.json')) && JSON.parse(fs.readFileSync(path.join(dest, 'package.json'), 'utf8')).version;
if (installed === version) {
  console.log(`${name}@${version} already in node_modules`);
  process.exit(0);
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'volm-native-'));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const tgz = execFileSync(npm, ['pack', `${name}@${version}`, '--silent'], { cwd: work, shell: process.platform === 'win32' })
  .toString()
  .trim()
  .split('\n')
  .pop();
execFileSync('tar', ['-xzf', path.join(work, tgz), '-C', work]);
fs.rmSync(dest, { recursive: true, force: true });
fs.cpSync(path.join(work, 'package'), dest, { recursive: true });
fs.rmSync(work, { recursive: true, force: true });
console.log(`${name}@${version} added to node_modules`);
