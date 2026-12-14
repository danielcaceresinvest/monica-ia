// Runs on the audio thread. Collects mic samples (already at 16 kHz: the context runs at that rate)
// into fixed chunks and posts each one to the page.

declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: unknown): void;

class CaptureProcessor extends AudioWorkletProcessor {
  private buffer: Float32Array;
  private filled = 0;

  constructor(options: { processorOptions?: { chunk?: number } }) {
    super();
    this.buffer = new Float32Array(options.processorOptions?.chunk ?? 512);
  }

  process(inputs: Float32Array[][]): boolean {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    let offset = 0;
    while (offset < channel.length) {
      const n = Math.min(channel.length - offset, this.buffer.length - this.filled);
      this.buffer.set(channel.subarray(offset, offset + n), this.filled);
      this.filled += n;
      offset += n;
      if (this.filled === this.buffer.length) {
        const out = this.buffer.slice();
        this.port.postMessage(out, [out.buffer]);
        this.filled = 0;
      }
    }
    return true;
  }
}

registerProcessor('capture', CaptureProcessor);
