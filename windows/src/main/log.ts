import fs from 'node:fs';
import path from 'node:path';

const MAX_BYTES = 5 * 1024 * 1024;

function stamp(date: Date): string {
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}.${p(date.getMilliseconds(), 3)}`;
}

/** Appends timestamped lines to `volm-voice.log`. The previous file is kept as `volm-voice.old.log` once it grows past 5 MB. */
export class Log {
  readonly file: string;
  private stream: fs.WriteStream | null = null;

  constructor(dir: string) {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'volm-voice.log');
    try {
      if (fs.statSync(this.file).size > MAX_BYTES) fs.renameSync(this.file, path.join(dir, 'volm-voice.old.log'));
    } catch {
      // No log yet.
    }
    this.stream = fs.createWriteStream(this.file, { flags: 'a', encoding: 'utf8' });
    this.stream.on('error', () => {
      this.stream = null;
    });
  }

  write = (message: string): void => {
    const line = `${stamp(new Date())} ${message}\n`;
    this.stream?.write(line);
    if (process.env.VOLM_LOG_STDOUT) process.stdout.write(line);
  };

  close(): void {
    this.stream?.end();
    this.stream = null;
  }
}
