// Updates from GitHub Releases: once a day Mónica asks GitHub for the latest published version. When
// there is a newer one, she offers it, downloads the installer for this system, checks it against
// the release's SHA256SUMS.txt and installs it. The Mac app has the same in Swift.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const REPO = 'danielcaceresinvest/monica-ia';
export const LATEST_API = `https://api.github.com/repos/${REPO}/releases/latest`;
export const RELEASES_PAGE = `https://github.com/${REPO}/releases/latest`;
/** Only files of this repository's releases are downloaded. */
export const ASSET_PREFIX = `https://github.com/${REPO}/releases/download/`;

export interface ReleaseAsset {
  name: string;
  url: string;
  size: number;
}

export interface Release {
  /** `0.3.0`, without the `v`. */
  version: string;
  tag: string;
  name: string;
  /** The release notes, as written on GitHub (Markdown). */
  notes: string;
  /** The release page. */
  page: string;
  assets: ReleaseAsset[];
}

/** `v1.2.3` or `1.2.3` as numbers; pre-releases and anything else are null. */
export function parseVersion(text: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(text.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function isNewer(latest: string, current: string): boolean {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

/**
 * A release from GitHub's `releases/latest` answer; null for drafts, pre-releases or odd tags. Files
 * outside `assetPrefix` (this repository's downloads) are left out.
 */
export function releaseFromJson(json: unknown, assetPrefix = ASSET_PREFIX): Release | null {
  const r = json as {
    tag_name?: string;
    name?: string;
    body?: string;
    html_url?: string;
    draft?: boolean;
    prerelease?: boolean;
    assets?: { name?: string; browser_download_url?: string; size?: number }[];
  } | null;
  if (!r?.tag_name || r.draft || r.prerelease || !parseVersion(r.tag_name)) return null;
  return {
    version: r.tag_name.replace(/^v/, ''),
    tag: r.tag_name,
    name: r.name || r.tag_name,
    notes: r.body ?? '',
    page: r.html_url?.startsWith(`https://github.com/${REPO}/`) ? r.html_url : RELEASES_PAGE,
    assets: (r.assets ?? [])
      .filter((a) => a.name && a.browser_download_url?.startsWith(assetPrefix))
      .map((a) => ({ name: a.name!, url: a.browser_download_url!, size: a.size ?? 0 })),
  };
}

/** The installer for this system among the release's files. */
export function assetFor(release: Release, platform: NodeJS.Platform, arch: string): ReleaseAsset | null {
  const pattern =
    platform === 'win32'
      ? /^VOLM-Voice-.+-setup\.exe$/
      : platform === 'linux'
        ? new RegExp(`^VOLM-Voice-.+-${arch === 'arm64' ? 'arm64' : 'amd64'}\\.deb$`)
        : platform === 'darwin'
          ? /^VOLM-Voice-.+\.dmg$/
          : null;
  return (pattern && release.assets.find((a) => pattern.test(a.name))) ?? null;
}

/** The SHA256 of a file in a `shasum -a 256` listing. */
export function sumFor(listing: string, name: string): string | null {
  for (const line of listing.split('\n')) {
    const m = /^([0-9a-f]{64})\s+\*?(.+)$/i.exec(line.trim());
    if (m && m[2] === name) return m[1].toLowerCase();
  }
  return null;
}

/** The notes without Markdown noise, short enough for a small window. */
export function plainNotes(markdown: string, maxLines = 14): string {
  const lines = markdown
    .replace(/\r/g, '')
    .split('\n')
    .map((l) =>
      l
        .replace(/^#+\s*/, '')
        .replace(/\*\*(.+?)\*\*/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/^\s*[-*]\s+/, '• ')
        .trimEnd(),
    )
    .filter((l, i, all) => l.trim() !== '' || (i > 0 && all[i - 1].trim() !== ''));
  return lines.length > maxLines ? `${lines.slice(0, maxLines).join('\n').trim()}\n…` : lines.join('\n').trim();
}

export interface UpdateIo {
  fetch: typeof fetch;
  /** Where downloads go. */
  dir: string;
  log: (message: string) => void;
  /** GitHub's `releases/latest` address; tests use a local server. */
  api?: string;
  /** Where downloads may come from; tests use their local server. */
  assetPrefix?: string;
}

const HEADERS = { Accept: 'application/vnd.github+json', 'User-Agent': 'Monica-Updater' };

export async function fetchLatest(io: UpdateIo): Promise<Release | null> {
  const response = await io.fetch(io.api ?? LATEST_API, { headers: HEADERS, signal: AbortSignal.timeout(20_000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`GitHub respondió ${response.status}`);
  return releaseFromJson(await response.json(), io.assetPrefix);
}

/** Downloads to `dir`, reporting progress from 0 to 1, and returns the file and its SHA256. */
export async function download(
  asset: ReleaseAsset,
  io: UpdateIo,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<{ file: string; sha256: string }> {
  fs.mkdirSync(io.dir, { recursive: true });
  const file = path.join(io.dir, asset.name);
  const partial = `${file}.part`;
  const response = await io.fetch(asset.url, { headers: { 'User-Agent': HEADERS['User-Agent'] }, signal });
  if (!response.ok || !response.body) throw new Error(`La descarga respondió ${response.status}`);
  const total = Number(response.headers.get('content-length')) || asset.size || 0;
  const hash = createHash('sha256');
  let received = 0;
  const body = Readable.fromWeb(response.body as import('node:stream/web').ReadableStream<Uint8Array>);
  body.on('data', (chunk: Buffer) => {
    hash.update(chunk);
    received += chunk.length;
    if (total) onProgress(Math.min(1, received / total));
  });
  try {
    await pipeline(body, fs.createWriteStream(partial), { signal });
  } catch (error) {
    fs.rmSync(partial, { force: true });
    throw error;
  }
  fs.renameSync(partial, file);
  onProgress(1);
  return { file, sha256: hash.digest('hex') };
}

/** How to install a downloaded update on each system. */
export function installCommand(platform: NodeJS.Platform, file: string): { command: string; args: string[]; detached: boolean } | null {
  // electron-builder's NSIS installer: silent, as an update, and it opens Mónica again when done.
  if (platform === 'win32') return { command: file, args: ['--updated', '/S', '--force-run'], detached: true };
  // pkexec asks for the password in a desktop dialog; apt resolves the package's dependencies.
  if (platform === 'linux') return { command: 'pkexec', args: ['apt-get', 'install', '-y', file], detached: false };
  return null;
}

export type UpdateState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'current'; version: string }
  | { kind: 'available'; current: string; release: Release; notes: string }
  | { kind: 'downloading'; current: string; release: Release; notes: string; progress: number }
  | { kind: 'installing'; current: string; release: Release; notes: string }
  | { kind: 'error'; message: string; release?: Release };

export interface UpdaterOptions extends UpdateIo {
  current: string;
  platform?: NodeJS.Platform;
  arch?: string;
  /** Starts an installer; resolves with its exit code (null for one left running on its own). */
  run?: (command: string, args: string[], detached: boolean) => Promise<number | null>;
  /** Opens a file or a page with the system (the fallback when installing is not possible). */
  open?: (target: string) => Promise<void> | void;
}

const runInstaller = (command: string, args: string[], detached: boolean) =>
  new Promise<number | null>((resolve) => {
    try {
      const child = spawn(command, args, { detached, stdio: 'ignore', windowsHide: false });
      child.once('error', () => resolve(-1));
      if (detached) {
        child.once('spawn', () => {
          child.unref();
          resolve(null);
        });
      } else {
        child.once('exit', (code) => resolve(code ?? -1));
      }
    } catch {
      resolve(-1);
    }
  });

/** Checks, downloads and installs; the update window and the tray show its state. */
export class Updater {
  state: UpdateState = { kind: 'idle' };
  onChange: (state: UpdateState) => void = () => {};
  private readonly platform: NodeJS.Platform;
  private readonly arch: string;
  private abort: AbortController | null = null;

  constructor(private readonly options: UpdaterOptions) {
    this.platform = options.platform ?? process.platform;
    this.arch = options.arch ?? process.arch;
  }

  private set(state: UpdateState): void {
    this.state = state;
    this.onChange(state);
  }

  /** The newer release, or null when this is the latest (or GitHub cannot be reached). */
  async check(): Promise<Release | null> {
    if (this.state.kind === 'downloading' || this.state.kind === 'installing') return null;
    this.set({ kind: 'checking' });
    try {
      const release = await fetchLatest(this.options);
      if (!release || !isNewer(release.version, this.options.current)) {
        this.options.log(`updates: ${this.options.current} is the latest${release ? ` (GitHub: ${release.version})` : ''}`);
        this.set({ kind: 'current', version: this.options.current });
        return null;
      }
      this.options.log(`updates: ${release.version} available, running ${this.options.current}`);
      this.set({ kind: 'available', current: this.options.current, release, notes: plainNotes(release.notes) });
      return release;
    } catch (error) {
      this.options.log(`updates: check failed: ${String(error)}`);
      this.set({ kind: 'error', message: 'No se pudo consultar GitHub. Comprueba la conexión a internet.' });
      return null;
    }
  }

  /** Downloads the installer for this system, checks it and starts it. */
  async install(): Promise<boolean> {
    const s = this.state;
    if (s.kind !== 'available' && !(s.kind === 'error' && s.release)) return false;
    const release = s.release!;
    const base = { current: this.options.current, release, notes: plainNotes(release.notes) };
    const asset = assetFor(release, this.platform, this.arch);
    const command = asset && installCommand(this.platform, path.join(this.options.dir, asset.name));
    if (!asset || !command) {
      // Nothing this system can install by itself: the release page has the files.
      await this.options.open?.(release.page);
      this.set({ kind: 'error', message: 'Descarga la versión nueva desde la página que se ha abierto.', release });
      return false;
    }
    const sums = release.assets.find((a) => a.name === 'SHA256SUMS.txt');
    // Only the latest download is kept.
    fs.rmSync(this.options.dir, { recursive: true, force: true });
    this.abort = new AbortController();
    try {
      this.set({ ...base, kind: 'downloading', progress: 0 });
      const expected = sums ? sumFor(await (await this.options.fetch(sums.url, { signal: this.abort.signal })).text(), asset.name) : null;
      if (!expected) throw new Error('la versión no trae la suma de comprobación del instalador');
      let last = 0;
      const { file, sha256 } = await download(asset, this.options, (p) => {
        if (p - last >= 0.01 || p === 1) {
          last = p;
          this.set({ ...base, kind: 'downloading', progress: p });
        }
      }, this.abort.signal);
      if (sha256 !== expected) {
        fs.rmSync(file, { force: true });
        throw new Error('el archivo descargado no coincide con su suma de comprobación');
      }
      this.options.log(`updates: downloaded ${file}, sha256 ok`);
      this.set({ ...base, kind: 'installing' });
      const code = await (this.options.run ?? runInstaller)(command.command, command.args, command.detached);
      this.options.log(`updates: installer ${command.command} exited ${code}`);
      if (code === null || code === 0) return true;
      // The password dialog was closed, or there is no pkexec: the system's installer can take it.
      await this.options.open?.(file);
      this.set({ kind: 'error', message: `No se pudo instalar solo. Se ha abierto ${asset.name} para que lo instales.`, release });
      return false;
    } catch (error) {
      const cancelled = this.abort?.signal.aborted;
      this.options.log(`updates: ${cancelled ? 'cancelled' : `failed: ${String(error)}`}`);
      this.set(cancelled ? { ...base, kind: 'available' } : { kind: 'error', message: `No se pudo actualizar: ${(error as Error).message}.`, release });
      return false;
    } finally {
      this.abort = null;
    }
  }

  cancel(): void {
    this.abort?.abort();
  }
}
