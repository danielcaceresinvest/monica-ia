// `npm run models [folder]`: downloads the default recognizer and voice, for development and tests.
// The app itself downloads them on first start; this only saves the wait.
import { ModelManager, RECOGNIZERS, VOICES, extractTarBz2 } from './models';

const root = process.argv[2] ?? 'models';
const manager = new ModelManager(root, (url) => fetch(url), (m) => console.log(m), extractTarBz2);

async function main() {
  for (const spec of [RECOGNIZERS[0].model, VOICES[0].model]) {
    let last = -1;
    const dir = await manager.ensure(spec, (f) => {
      const pct = Math.floor(f * 10) * 10;
      if (pct !== last) {
        last = pct;
        console.log(`${spec.folder}: ${pct} %`);
      }
    });
    console.log(`ok ${dir} (${spec.license})`);
  }
}

main().catch((error) => {
  console.error(String(error));
  process.exit(1);
});
