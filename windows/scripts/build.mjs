// Builds the app into out/: the main process, the speech engine, the preloads and the renderer pages.
// Usage: node scripts/build.mjs [--watch]
import { build, context } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'out');
const watch = process.argv.includes('--watch');

const pages = fs
  .readdirSync(path.join(root, 'src/renderer'), { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name);

const node = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  sourcemap: true,
  // Native and Electron modules load at runtime.
  external: ['electron', 'sherpa-onnx-node'],
  logLevel: 'info',
};

const targets = [
  { ...node, entryPoints: { main: 'src/main/index.ts', engine: 'src/engine/index.ts', 'models-cli': 'src/main/modelsCli.ts', 'extract-worker': 'src/main/extractWorker.ts' }, outdir: out },
  {
    ...node,
    entryPoints: Object.fromEntries(
      fs
        .readdirSync(path.join(root, 'src/preload'))
        .filter((f) => f.endsWith('.ts'))
        .map((f) => [f.replace(/\.ts$/, ''), `src/preload/${f}`]),
    ),
    outdir: path.join(out, 'preload'),
  },
  {
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'chrome140',
    sourcemap: true,
    logLevel: 'info',
    entryPoints: Object.fromEntries(
      pages.flatMap((page) =>
        fs
          .readdirSync(path.join(root, 'src/renderer', page))
          .filter((f) => f.endsWith('.ts'))
          .map((f) => [f === `${page}.ts` ? page : f.replace(/\.ts$/, ''), `src/renderer/${page}/${f}`]),
      ),
    ),
    outdir: path.join(out, 'renderer'),
  },
];

function copyStatic() {
  const dest = path.join(out, 'renderer');
  fs.mkdirSync(dest, { recursive: true });
  for (const page of pages) {
    for (const file of fs.readdirSync(path.join(root, 'src/renderer', page))) {
      if (/\.(html|css|svg|png)$/.test(file)) fs.copyFileSync(path.join(root, 'src/renderer', page, file), path.join(dest, file));
    }
  }
}

process.chdir(root);
if (watch) {
  for (const target of targets) await (await context(target)).watch();
  copyStatic();
  fs.watch(path.join(root, 'src/renderer'), { recursive: true }, copyStatic);
} else {
  fs.rmSync(out, { recursive: true, force: true });
  await Promise.all(targets.map((t) => build(t)));
  copyStatic();
}
