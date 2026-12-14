import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ASSET_PREFIX,
  type UpdateState,
  Updater,
  assetFor,
  installCommand,
  isNewer,
  parseVersion,
  plainNotes,
  releaseFromJson,
  sumFor,
} from '../../src/main/updates';

const github = (version: string, files: string[], base = ASSET_PREFIX) => ({
  tag_name: `v${version}`,
  name: `Mónica ${version}`,
  body: '## Añadido\n\n- **Cerebro** sin claves.\n- Ver [detalles](https://x).\n',
  html_url: `https://github.com/danielcaceresinvest/monica-ia/releases/tag/v${version}`,
  draft: false,
  prerelease: false,
  assets: files.map((name) => ({ name, browser_download_url: `${base}v${version}/${name}`, size: 10 })),
});

describe('versions and releases', () => {
  it('compares versions', () => {
    expect(parseVersion('v1.2.3')).toEqual([1, 2, 3]);
    expect(parseVersion('1.2.3-beta.1')).toBeNull();
    expect(isNewer('0.10.0', '0.9.9')).toBe(true);
    expect(isNewer('v0.2.0', '0.2.0')).toBe(false);
    expect(isNewer('0.1.9', '0.2.0')).toBe(false);
    expect(isNewer('1.0.0', 'nonsense')).toBe(false);
  });

  it('reads a GitHub release, trusting only this repository', () => {
    const json = github('0.3.0', ['VOLM-Voice-0.3.0-setup.exe', 'SHA256SUMS.txt']);
    json.assets.push({ name: 'evil.exe', browser_download_url: 'https://example.com/evil.exe', size: 1 });
    const release = releaseFromJson(json)!;
    expect(release.version).toBe('0.3.0');
    expect(release.assets.map((a) => a.name)).toEqual(['VOLM-Voice-0.3.0-setup.exe', 'SHA256SUMS.txt']);
    expect(releaseFromJson({ ...json, html_url: 'https://example.com' })!.page).toBe('https://github.com/danielcaceresinvest/monica-ia/releases/latest');
    expect(releaseFromJson({ ...json, prerelease: true })).toBeNull();
    expect(releaseFromJson({ ...json, tag_name: 'nightly' })).toBeNull();
  });

  it('picks the installer for each system', () => {
    const release = releaseFromJson(
      github('0.3.0', ['VOLM-Voice-0.3.0.dmg', 'VOLM-Voice-0.3.0-setup.exe', 'VOLM-Voice-0.3.0-amd64.deb', 'VOLM-Voice-0.3.0-arm64.deb', 'SHA256SUMS.txt']),
    )!;
    expect(assetFor(release, 'win32', 'x64')?.name).toBe('VOLM-Voice-0.3.0-setup.exe');
    expect(assetFor(release, 'linux', 'x64')?.name).toBe('VOLM-Voice-0.3.0-amd64.deb');
    expect(assetFor(release, 'linux', 'arm64')?.name).toBe('VOLM-Voice-0.3.0-arm64.deb');
    expect(assetFor(release, 'darwin', 'arm64')?.name).toBe('VOLM-Voice-0.3.0.dmg');
    expect(assetFor(release, 'freebsd', 'x64')).toBeNull();
  });

  it('reads SHA256SUMS.txt and the notes', () => {
    const sums = `${'a'.repeat(64)}  VOLM-Voice-0.3.0-setup.exe\n${'B'.repeat(64)} *VOLM-Voice-0.3.0.dmg\n`;
    expect(sumFor(sums, 'VOLM-Voice-0.3.0-setup.exe')).toBe('a'.repeat(64));
    expect(sumFor(sums, 'VOLM-Voice-0.3.0.dmg')).toBe('b'.repeat(64));
    expect(sumFor(sums, 'other')).toBeNull();
    expect(plainNotes('## Añadido\n\n- **Cerebro** sin `claves`.\n- Ver [detalles](https://x).\n')).toBe('Añadido\n\n• Cerebro sin claves.\n• Ver detalles.');
  });

  it('installs silently on Windows and through pkexec on Linux', () => {
    expect(installCommand('win32', 'C:\\u\\VOLM-Voice-0.3.0-setup.exe')).toEqual({
      command: 'C:\\u\\VOLM-Voice-0.3.0-setup.exe',
      args: ['--updated', '/S', '--force-run'],
      detached: true,
    });
    expect(installCommand('linux', '/home/ana/u/VOLM-Voice-0.3.0-amd64.deb')).toEqual({
      command: 'pkexec',
      args: ['apt-get', 'install', '-y', '/home/ana/u/VOLM-Voice-0.3.0-amd64.deb'],
      detached: false,
    });
    expect(installCommand('darwin', '/x.dmg')).toBeNull();
  });
});

describe('the updater against a fake GitHub', () => {
  let server: http.Server;
  let base: string;
  let dir: string;
  let installer: Buffer;
  let sums: string;
  let latest: object;
  const ran: { command: string; args: string[] }[] = [];
  const opened: string[] = [];

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'volm-updates-'));
    installer = Buffer.alloc(300_000, 7);
    sums = `${createHash('sha256').update(installer).digest('hex')}  VOLM-Voice-0.3.0-setup.exe\n`;
    ran.length = 0;
    opened.length = 0;
    server = http.createServer((req, res) => {
      if (req.url === '/releases/latest') return void res.end(JSON.stringify(latest));
      if (req.url?.endsWith('/SHA256SUMS.txt')) return void res.end(sums);
      if (req.url?.endsWith('/VOLM-Voice-0.3.0-setup.exe')) {
        res.writeHead(200, { 'Content-Length': installer.length });
        return void res.end(installer);
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    latest = github('0.3.0', ['VOLM-Voice-0.3.0-setup.exe', 'SHA256SUMS.txt'], base);
  });

  afterEach(() => {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const updater = (current = '0.2.0', run: (c: string, a: string[]) => Promise<number | null> = async () => null) =>
    new Updater({
      current,
      platform: 'win32',
      arch: 'x64',
      fetch,
      dir,
      log: () => {},
      api: `${base}releases/latest`,
      assetPrefix: base,
      run: async (command, args) => {
        ran.push({ command, args });
        return run(command, args);
      },
      open: (target) => void opened.push(target),
    });

  it('stays quiet when this is the latest version', async () => {
    const u = updater('0.3.0');
    expect(await u.check()).toBeNull();
    expect(u.state).toEqual({ kind: 'current', version: '0.3.0' });
  });

  it('downloads a newer version, checks it and starts its installer', async () => {
    const u = updater();
    const states: UpdateState['kind'][] = [];
    u.onChange = (s) => states.push(s.kind);
    expect((await u.check())?.version).toBe('0.3.0');
    expect(u.state.kind).toBe('available');
    expect(await u.install()).toBe(true);
    const file = path.join(dir, 'VOLM-Voice-0.3.0-setup.exe');
    expect(fs.readFileSync(file).equals(installer)).toBe(true);
    expect(ran).toEqual([{ command: file, args: ['--updated', '/S', '--force-run'] }]);
    expect(states).toEqual(expect.arrayContaining(['checking', 'available', 'downloading', 'installing']));
    expect(fs.existsSync(`${file}.part`)).toBe(false);
  });

  it('refuses a download whose checksum does not match', async () => {
    sums = `${'0'.repeat(64)}  VOLM-Voice-0.3.0-setup.exe\n`;
    const u = updater();
    await u.check();
    expect(await u.install()).toBe(false);
    expect(u.state).toMatchObject({ kind: 'error', message: expect.stringMatching(/suma de comprobación/) });
    expect(ran).toEqual([]);
    expect(fs.existsSync(path.join(dir, 'VOLM-Voice-0.3.0-setup.exe'))).toBe(false);
  });

  it('opens the installer when it cannot install by itself', async () => {
    const u = updater('0.2.0', async () => 126);
    await u.check();
    expect(await u.install()).toBe(false);
    expect(opened).toEqual([path.join(dir, 'VOLM-Voice-0.3.0-setup.exe')]);
  });

  it('opens the release page on a system without an installer', async () => {
    const u = new Updater({ current: '0.2.0', platform: 'freebsd', fetch, dir, log: () => {}, api: `${base}releases/latest`, assetPrefix: base, open: (t) => void opened.push(t) });
    await u.check();
    expect(await u.install()).toBe(false);
    expect(opened).toEqual(['https://github.com/danielcaceresinvest/monica-ia/releases/tag/v0.3.0']);
  });

  it('reports when GitHub cannot be reached', async () => {
    server.close();
    const u = updater();
    expect(await u.check()).toBeNull();
    expect(u.state).toMatchObject({ kind: 'error' });
  });
});
