// The hidden audio window: the mic goes in through Chromium's echo canceller, and Mónica's voice comes
// out through the same audio stack, so the canceller knows what to remove from the mic.
import type { SpeechPCM } from '../../engine/synthesizer';
import { now } from '../../shared/clock';
import type { AudioBridge, AudioStartConfig } from '../../shared/audioBridge';

declare global {
  interface Window {
    volm: AudioBridge;
  }
}

const volm = window.volm;
const CHUNK = 512; // 32 ms at 16 kHz

function decibels(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  const rms = Math.sqrt(sum / Math.max(1, samples.length));
  return 20 * Math.log10(Math.max(rms, 1e-7));
}

// MARK: - Microphone

let captureContext: AudioContext | null = null;
let micStream: MediaStream | null = null;
/** The latest settings; retries always use these, never the ones of the attempt that failed. */
let latest: AudioStartConfig = { microphone: '' };
/** Each start is numbered; an attempt that is no longer the latest cleans up after itself and stops. */
let attempt = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

async function pickDevice(name: string): Promise<string | undefined> {
  if (!name) return undefined;
  const devices = await navigator.mediaDevices.enumerateDevices();
  const wanted = name.toLowerCase();
  return devices.find((d) => d.kind === 'audioinput' && d.label.toLowerCase().includes(wanted))?.deviceId;
}

function retry(ms: number): void {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void startCapture(latest);
  }, ms);
}

async function startCapture(config: AudioStartConfig): Promise<void> {
  latest = config;
  const mine = ++attempt;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  await stopCapture();
  let stream: MediaStream | null = null;
  let context: AudioContext | null = null;
  const stale = () => {
    if (mine === attempt) return false;
    stream?.getTracks().forEach((t) => t.stop());
    void context?.close().catch(() => {});
    return true;
  };
  try {
    const deviceId = await pickDevice(config.microphone);
    if (stale()) return;
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        // Chromium's noise suppressor can swallow the first word after a quiet room, often her name.
        noiseSuppression: false,
        autoGainControl: true,
        channelCount: 1,
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      },
    });
    if (stale()) return;
    const track = stream.getAudioTracks()[0];
    // The context runs at the recognizer's rate; Chromium resamples the mic with a proper filter.
    context = new AudioContext({ sampleRate: 16_000, latencyHint: 'interactive' });
    await context.audioWorklet.addModule('capture-worklet.js');
    if (stale()) return;
    micStream = stream;
    captureContext = context;
    const source = context.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(context, 'capture', { processorOptions: { chunk: CHUNK } });
    node.port.onmessage = (event: MessageEvent<Float32Array>) => {
      if (mine !== attempt) return;
      const samples = event.data;
      volm.chunk(samples, now(), decibels(samples));
    };
    // A silent path to the output keeps the graph pulled on every Chromium version.
    const mute = context.createGain();
    mute.gain.value = 0;
    source.connect(node).connect(mute).connect(context.destination);
    track.addEventListener('ended', () => {
      if (mine !== attempt) return;
      volm.log('mic track ended, restarting');
      retry(2000);
    });
    volm.status('mic-ok', `${track.label || 'micrófono'} at ${context.sampleRate} Hz`);
  } catch (error) {
    if (stale()) return;
    stream?.getTracks().forEach((t) => t.stop());
    void context?.close().catch(() => {});
    const err = error as DOMException;
    const denied = err?.name === 'NotAllowedError' || err?.name === 'SecurityError';
    volm.status(denied ? 'mic-denied' : 'mic-failed', `${err?.name ?? 'Error'}: ${err?.message ?? String(error)}`);
    // Denied: the user may turn access on in Windows Settings, so keep checking, just less often.
    retry(denied ? 10_000 : 5000);
  }
}

async function stopCapture(): Promise<void> {
  micStream?.getTracks().forEach((t) => t.stop());
  micStream = null;
  const context = captureContext;
  captureContext = null;
  await context?.close().catch(() => {});
}

// MARK: - Mónica's voice

const output = new AudioContext({ latencyHint: 'interactive' });
const analyser = output.createAnalyser();
analyser.fftSize = 1024;
analyser.connect(output.destination);

let generation = 0;
let playhead = 0;
const sources = new Set<AudioBufferSourceNode>();
const timers = new Set<ReturnType<typeof setTimeout>>();

function later(ms: number, action: () => void): void {
  const timer = setTimeout(() => {
    timers.delete(timer);
    action();
  }, Math.max(0, ms));
  timers.add(timer);
}

function play(pcm: SpeechPCM): void {
  if (pcm.gen < generation) return;
  generation = pcm.gen;
  if (output.state === 'suspended') void output.resume();
  const gen = pcm.gen;
  const startAt = Math.max(output.currentTime + 0.03, playhead);
  const wait = (startAt - output.currentTime) * 1000;
  if (pcm.samples.length === 0) {
    later(wait, () => {
      if (gen !== generation) return;
      volm.player('started', pcm.id, gen);
      volm.player('finished', pcm.id, gen);
    });
    return;
  }
  const buffer = output.createBuffer(1, pcm.samples.length, pcm.sampleRate);
  buffer.copyToChannel(new Float32Array(pcm.samples), 0);
  const source = output.createBufferSource();
  source.buffer = buffer;
  source.connect(analyser);
  source.onended = () => {
    sources.delete(source);
    if (gen === generation) volm.player('finished', pcm.id, gen);
  };
  sources.add(source);
  source.start(startAt);
  playhead = startAt + buffer.duration;
  later(wait, () => gen === generation && volm.player('started', pcm.id, gen));
}

function stop(gen: number): void {
  generation = Math.max(generation, gen);
  for (const timer of timers) clearTimeout(timer);
  timers.clear();
  for (const source of sources) {
    source.onended = null;
    try {
      source.stop();
    } catch {
      // Already stopped.
    }
  }
  sources.clear();
  playhead = 0;
}

/** The little "I'm listening" sound, made here so there is no audio file to ship. */
function chime(): void {
  if (output.state === 'suspended') void output.resume();
  const t = output.currentTime + 0.01;
  for (const [freq, offset] of [
    [1318.5, 0],
    [1760, 0.07],
  ] as const) {
    const osc = output.createOscillator();
    const gain = output.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, t + offset);
    gain.gain.linearRampToValueAtTime(0.12, t + offset + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + offset + 0.18);
    osc.connect(gain).connect(output.destination);
    osc.start(t + offset);
    osc.stop(t + offset + 0.2);
  }
}

// Output level for the orb, only while she talks.
const scratch = new Float32Array(analyser.fftSize);
let quiet = true;
setInterval(() => {
  if (sources.size === 0) {
    if (!quiet) volm.outputLevel(-100);
    quiet = true;
    return;
  }
  quiet = false;
  analyser.getFloatTimeDomainData(scratch);
  volm.outputLevel(decibels(scratch));
}, 50);

volm.onStart((config) => void startCapture(config));
volm.onPlay(play);
volm.onStop(stop);
volm.onChime(chime);
volm.log('audio window ready');
