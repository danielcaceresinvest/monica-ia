import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Worker } from 'node:worker_threads';
import * as tar from 'tar';
import bunzip2 from 'unbzip2-stream';
import type { VoiceSetup } from '../engine/synthesizer';

const RELEASES = 'https://github.com/k2-fsa/sherpa-onnx/releases/download';

/** A model folder from the sherpa-onnx releases, unpacked once into the models folder. */
export interface ModelSpec {
  /** Folder name inside the archive, which is also the archive's name. */
  folder: string;
  url: string;
  /** Files that must exist once unpacked. */
  files: string[];
  sizeMB: number;
  license: string;
}

export interface RecognizerSpec {
  id: string;
  label: string;
  model: ModelSpec;
}

export interface VoiceSpec {
  id: string;
  label: string;
  model: ModelSpec;
  kind: VoiceSetup['kind'];
  /** Piper's .onnx file inside the folder. */
  onnx: string;
  speaker: number;
}

function piper(folder: string, sizeMB: number, license: string): ModelSpec {
  const onnx = `${folder.replace(/^vits-piper-/, '')}.onnx`;
  return {
    folder,
    url: `${RELEASES}/tts-models/${folder}.tar.bz2`,
    files: [onnx, 'tokens.txt', 'espeak-ng-data/phontab'],
    sizeMB,
    license,
  };
}

const KROKO: ModelSpec = {
  folder: 'sherpa-onnx-streaming-zipformer-es-kroko-2025-08-06',
  url: `${RELEASES}/asr-models/sherpa-onnx-streaming-zipformer-es-kroko-2025-08-06.tar.bz2`,
  files: ['encoder.onnx', 'decoder.onnx', 'joiner.onnx', 'tokens.txt'],
  sizeMB: 124,
  license: 'CC-BY-SA (Kroko ASR community)',
};

const SUPERTONIC: ModelSpec = {
  folder: 'sherpa-onnx-supertonic-3-tts-int8-2026-05-11',
  url: `${RELEASES}/tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2`,
  files: ['duration_predictor.int8.onnx', 'text_encoder.int8.onnx', 'vector_estimator.int8.onnx', 'vocoder.int8.onnx', 'tts.json', 'unicode_indexer.bin', 'voice.bin'],
  sizeMB: 123,
  license: 'BigScience OpenRAIL-M (Supertone)',
};

const SHARVARD = piper('vits-piper-es_ES-sharvard-medium', 80, 'CC BY 3.0');

export const RECOGNIZERS: RecognizerSpec[] = [{ id: 'kroko-es', label: 'Kroko, español', model: KROKO }];

/** The first one is the default. */
export const VOICES: VoiceSpec[] = [
  { id: 'monica', label: 'Mónica', model: SUPERTONIC, kind: 'monica', onnx: '', speaker: 0 },
  { id: 'sharvard-f', label: 'Sharvard, mujer (España)', model: SHARVARD, kind: 'piper', onnx: 'es_ES-sharvard-medium.onnx', speaker: 1 },
  { id: 'sharvard-m', label: 'Sharvard, hombre (España)', model: SHARVARD, kind: 'piper', onnx: 'es_ES-sharvard-medium.onnx', speaker: 0 },
  {
    id: 'davefx',
    label: 'Davefx, hombre (España)',
    model: piper('vits-piper-es_ES-davefx-medium', 67, 'CC0'),
    kind: 'piper',
    onnx: 'es_ES-davefx-medium.onnx',
    speaker: 0,
  },
  {
    id: 'miro',
    label: 'Miro, hombre (España, solo uso no comercial)',
    model: piper('vits-piper-es_ES-miro-high', 67, 'CC BY-NC-SA 4.0'),
    kind: 'piper',
    onnx: 'es_ES-miro-high.onnx',
    speaker: 0,
  },
  {
    id: 'claude-mx',
    label: 'Claude, mujer (México)',
    model: piper('vits-piper-es_MX-claude-high', 67, 'Apache-2.0'),
    kind: 'piper',
    onnx: 'es_MX-claude-high.onnx',
    speaker: 0,
  },
  {
    id: 'daniela-ar',
    label: 'Daniela, mujer (Argentina)',
    model: piper('vits-piper-es_AR-daniela-high', 116, 'CC BY-SA 4.0'),
    kind: 'piper',
    onnx: 'es_AR-daniela-high.onnx',
    speaker: 0,
  },
];

export function findVoice(id: string): VoiceSpec {
  return VOICES.find((v) => v.id === id) ?? VOICES[0];
}

/** A voice already on disk to speak with while another one downloads. */
export function voiceMeanwhile(root: string, wanted: VoiceSpec): VoiceSpec | null {
  if (isInstalled(root, wanted.model)) return null;
  return VOICES.find((v) => isInstalled(root, v.model)) ?? null;
}

export function findRecognizer(id: string): RecognizerSpec {
  return RECOGNIZERS.find((r) => r.id === id) ?? RECOGNIZERS[0];
}

export function modelDir(root: string, spec: ModelSpec): string {
  return path.join(root, spec.folder);
}

export function isInstalled(root: string, spec: ModelSpec): boolean {
  const dir = modelDir(root, spec);
  return spec.files.every((f) => fs.existsSync(path.join(dir, f)));
}

export type Fetch = (url: string) => Promise<Response>;

/**
 * Unpacks a .tar.bz2 in JavaScript. Windows 10's System32\tar.exe has no built-in bzip2 (it looks for
 * an outside `bzip2 -d`), so the system tar cannot be trusted there. Entries never land outside `into`.
 */
export async function extractTarBz2(archive: string, into: string): Promise<void> {
  fs.mkdirSync(into, { recursive: true });
  await pipeline(fs.createReadStream(archive), bunzip2(), tar.x({ cwd: into }));
}

/**
 * Downloads and unpacks a model once. Concurrent calls for the same model share one download.
 * `onProgress` gets 0…1 while downloading.
 */
export class ModelManager {
  private inFlight = new Map<string, Promise<string>>();

  constructor(
    readonly root: string,
    private readonly fetchFn: Fetch,
    private readonly log: (message: string) => void,
    private readonly extract: (archive: string, into: string) => Promise<void> = extractTarBz2,
  ) {}

  ensure(spec: ModelSpec, onProgress: (fraction: number) => void = () => {}): Promise<string> {
    if (isInstalled(this.root, spec)) return Promise.resolve(modelDir(this.root, spec));
    const running = this.inFlight.get(spec.folder);
    if (running) return running;
    const job = this.install(spec, onProgress).finally(() => this.inFlight.delete(spec.folder));
    this.inFlight.set(spec.folder, job);
    return job;
  }

  private async install(spec: ModelSpec, onProgress: (fraction: number) => void): Promise<string> {
    fs.mkdirSync(this.root, { recursive: true });
    const archive = path.join(this.root, `${spec.folder}.tar.bz2`);
    const part = `${archive}.part`;
    this.log(`model download: ${spec.url}`);
    const started = Date.now();
    const response = await this.fetchFn(spec.url);
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status} downloading ${spec.folder}`);
    const total = Number(response.headers.get('content-length') ?? 0) || spec.sizeMB * 1024 * 1024;
    let received = 0;
    let lastReport = 0;
    const body = Readable.fromWeb(response.body as import('node:stream/web').ReadableStream<Uint8Array>);
    body.on('data', (chunk: Buffer) => {
      received += chunk.length;
      const fraction = Math.min(1, received / total);
      if (fraction - lastReport >= 0.01) {
        lastReport = fraction;
        onProgress(fraction);
      }
    });
    await pipeline(body, fs.createWriteStream(part));
    if (received < total * 0.99 && response.headers.get('content-length')) {
      fs.rmSync(part, { force: true });
      throw new Error(`download of ${spec.folder} stopped at ${received} of ${total} bytes`);
    }
    fs.renameSync(part, archive);
    this.log(`model downloaded in ${Math.round((Date.now() - started) / 1000)} s: ${(received / 1048576).toFixed(0)} MB`);
    try {
      await this.extract(archive, this.root);
    } finally {
      fs.rmSync(archive, { force: true });
    }
    if (!isInstalled(this.root, spec)) throw new Error(`${spec.folder} is incomplete after unpacking`);
    this.log(`model ready: ${spec.folder}`);
    return modelDir(this.root, spec);
  }
}

/** Runs extractTarBz2 in a worker thread (the built extract-worker.js), giving up after `timeoutMs`. */
export function extractInWorker(script: string, timeoutMs = 10 * 60_000): (archive: string, into: string) => Promise<void> {
  return (archive, into) =>
    new Promise((resolve, reject) => {
      const worker = new Worker(script, { workerData: { archive, into } });
      const timer = setTimeout(() => {
        void worker.terminate();
        reject(new Error(`unpacking ${path.basename(archive)} took over ${Math.round(timeoutMs / 60_000)} min`));
      }, timeoutMs);
      worker.once('message', (msg: { ok: boolean; message?: string }) => {
        clearTimeout(timer);
        void worker.terminate();
        if (msg.ok) resolve();
        else reject(new Error(msg.message));
      });
      worker.once('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
}
