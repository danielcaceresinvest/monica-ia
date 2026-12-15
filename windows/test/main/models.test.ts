import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { ModelManager, VOICES, extractTarBz2, findVoice, isInstalled, voiceMeanwhile, type ModelSpec } from '../../src/main/models';

const spec: ModelSpec = { folder: 'tiny-model', url: 'https://example.test/tiny-model.tar.bz2', files: ['a.onnx', 'tokens.txt'], sizeMB: 1, license: 'test' };

function fakeFetch(body: string, calls: string[]) {
  return async (url: string) => {
    calls.push(url);
    return new Response(body, { headers: { 'content-length': String(body.length) } });
  };
}

describe('model manager', () => {
  it('downloads, unpacks once and reports progress', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'volm-models-'));
    const calls: string[] = [];
    const progress: number[] = [];
    const manager = new ModelManager(root, fakeFetch('x'.repeat(5000), calls), () => {}, async (archive, into) => {
      expect(fs.statSync(archive).size).toBe(5000);
      fs.mkdirSync(path.join(into, 'tiny-model'), { recursive: true });
      for (const f of spec.files) fs.writeFileSync(path.join(into, 'tiny-model', f), 'ok');
    });
    const [a, b] = await Promise.all([manager.ensure(spec, (f) => progress.push(f)), manager.ensure(spec)]);
    expect(a).toBe(path.join(root, 'tiny-model'));
    expect(b).toBe(a);
    expect(calls.length).toBe(1);
    expect(progress[progress.length - 1]).toBe(1);
    expect(isInstalled(root, spec)).toBe(true);
    expect(fs.existsSync(path.join(root, 'tiny-model.tar.bz2'))).toBe(false);
    await manager.ensure(spec);
    expect(calls.length).toBe(1);
  });

  it('fails when the archive lacks the files', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'volm-models-'));
    const manager = new ModelManager(root, fakeFetch('x', []), () => {}, async () => {});
    await expect(manager.ensure(spec)).rejects.toThrow(/incomplete/);
  });

  it('fails on an HTTP error', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'volm-models-'));
    const manager = new ModelManager(root, async () => new Response('no', { status: 404 }), () => {});
    await expect(manager.ensure(spec)).rejects.toThrow(/HTTP 404/);
  });

  it('speaks with her own voice unless told otherwise', () => {
    expect(findVoice('desconocida')).toBe(VOICES[0]);
    expect(VOICES[0]).toMatchObject({ id: 'monica', kind: 'monica' });
  });

  it('borrows a voice that is already there while another one downloads', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'volm-models-'));
    const install = (id: string) => {
      for (const f of findVoice(id).model.files) {
        fs.mkdirSync(path.dirname(path.join(root, findVoice(id).model.folder, f)), { recursive: true });
        fs.writeFileSync(path.join(root, findVoice(id).model.folder, f), 'ok');
      }
    };
    expect(voiceMeanwhile(root, findVoice('monica'))).toBe(null);
    install('sharvard-f');
    expect(voiceMeanwhile(root, findVoice('monica'))?.id).toBe('sharvard-f');
    install('monica');
    expect(voiceMeanwhile(root, findVoice('monica'))).toBe(null);
  });
});

// Builds the archive with the system tar (macOS and Linux have bzip2); the app unpacks it in JavaScript.
const canPack = spawnSync('tar', ['--version']).status === 0 && process.platform !== 'win32';

describe.skipIf(!canPack)('unpacking .tar.bz2 in JavaScript', () => {
  it('unpacks a real archive and keeps entries inside the folder', async () => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'volm-tar-'));
    fs.mkdirSync(path.join(work, 'src', 'tiny-model', 'espeak-ng-data'), { recursive: true });
    fs.writeFileSync(path.join(work, 'src', 'tiny-model', 'tokens.txt'), 'a 1\nb 2\n');
    fs.writeFileSync(path.join(work, 'src', 'tiny-model', 'espeak-ng-data', 'phontab'), Buffer.alloc(4096, 7));
    const archive = path.join(work, 'tiny-model.tar.bz2');
    expect(spawnSync('tar', ['-cjf', archive, '-C', path.join(work, 'src'), 'tiny-model']).status).toBe(0);
    const into = path.join(work, 'out');
    await extractTarBz2(archive, into);
    expect(fs.readFileSync(path.join(into, 'tiny-model', 'tokens.txt'), 'utf8')).toBe('a 1\nb 2\n');
    expect(fs.statSync(path.join(into, 'tiny-model', 'espeak-ng-data', 'phontab')).size).toBe(4096);
  });

  it('rejects a broken archive', async () => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'volm-tar-'));
    const archive = path.join(work, 'broken.tar.bz2');
    fs.writeFileSync(archive, 'esto no es bzip2');
    await expect(extractTarBz2(archive, path.join(work, 'out'))).rejects.toThrow();
  });
});
