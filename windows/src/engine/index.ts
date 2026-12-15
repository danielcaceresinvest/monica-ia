// The speech engine: an Electron utility process (plain Node) that runs sherpa-onnx, so recognition
// and synthesis never block the app. It talks to the main process only, with the messages in protocol.ts.
import { createRequire } from 'node:module';
import type { EngineCommand, EngineEvent } from './protocol';
import { supertonicConfig, writeVoice } from './monicaVoice';
import { type OnlineRecognizerLike, StreamingTranscriber, recognizerConfig } from './recognizer';
import { type OfflineTtsLike, SentenceSynthesizer, piperConfig } from './synthesizer';

const require = createRequire(__filename);

interface ParentPort {
  on(event: 'message', listener: (event: { data: EngineCommand }) => void): void;
  postMessage(message: EngineEvent): void;
}

const parentPort = (process as unknown as { parentPort: ParentPort }).parentPort;
const send = (event: EngineEvent) => parentPort.postMessage(event);
const log = (message: string) => send({ type: 'log', message });

let sherpa: any = null;
let transcriber: StreamingTranscriber | null = null;
const synthesizer = new SentenceSynthesizer((pcm) => send({ type: 'pcm', ...pcm }), log);

function loadSherpa(): boolean {
  if (sherpa) return true;
  try {
    sherpa = require('sherpa-onnx-node');
    log(`sherpa-onnx ${sherpa.version} (onnxruntime ${sherpa.onnxruntimeVersion})`);
    return true;
  } catch (error) {
    send({ type: 'error', what: 'engine', message: `No se pudo cargar sherpa-onnx: ${String(error)}` });
    return false;
  }
}

/** Voices can load in parallel; only the last one asked for is kept. */
let voiceLoad = 0;

async function setVoice(command: Extract<EngineCommand, { type: 'voice' }>): Promise<void> {
  if (!loadSherpa()) return;
  const load = ++voiceLoad;
  const { voice } = command;
  try {
    const started = Date.now();
    const tts: OfflineTtsLike = await sherpa.OfflineTts.createAsync(voice.kind === 'monica' ? supertonicConfig(voice.dir, writeVoice(voice.dir)) : piperConfig(voice));
    if (load !== voiceLoad) return;
    synthesizer.setVoice(tts, voice);
    log(`voice ready in ${Date.now() - started} ms: ${voice.model || voice.kind} speaker ${voice.speaker}/${tts.numSpeakers} at ${tts.sampleRate} Hz`);
    send({ type: 'ready', what: 'tts' });
  } catch (error) {
    if (load !== voiceLoad) return;
    synthesizer.setVoice(null);
    send({ type: 'error', what: 'tts', message: String(error) });
  }
}

function setRecognizer(command: Extract<EngineCommand, { type: 'recognizer' }>): void {
  if (!loadSherpa()) return;
  try {
    const started = Date.now();
    const recognizer: OnlineRecognizerLike = new sherpa.OnlineRecognizer(recognizerConfig(command.dir));
    transcriber = new StreamingTranscriber(recognizer);
    log(`recognizer ready in ${Date.now() - started} ms: ${command.dir}`);
    send({ type: 'ready', what: 'asr' });
  } catch (error) {
    transcriber = null;
    send({ type: 'error', what: 'asr', message: String(error) });
  }
}

parentPort.on('message', ({ data }) => {
  switch (data.type) {
    case 'recognizer':
      setRecognizer(data);
      break;
    case 'voice':
      void setVoice(data);
      break;
    case 'audio':
      if (transcriber) {
        for (const segment of transcriber.feed(data.samples, data.t)) send({ type: 'segment', segment });
      }
      break;
    case 'speak':
      synthesizer.speak(data);
      break;
    case 'stop':
      synthesizer.stop(data.gen);
      break;
  }
});

log('engine started');
