import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ModelManager, VOICES, findVoice, isInstalled, type ModelSpec } from '../../src/main/models';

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

  it('has a default female Spanish voice', () => {
    expect(findVoice('desconocida')).toBe(VOICES[0]);
    expect(VOICES[0]).toMatchObject({ id: 'sharvard-f', speaker: 1 });
  });
});
