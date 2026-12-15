// Which files a word names, and which of them nobody may delete from a conversation.
import fs from 'node:fs';
import nodePath from 'node:path';

const HOME_FOLDERS = new Set(
  (
    'desktop documents downloads pictures music movies videos library applications public sites onedrive dropbox appdata ' +
    'escritorio documentos descargas imágenes música vídeos público plantillas'
  ).split(' '),
);
/** Keys, settings and OpenClaw itself: neither the folder nor anything in it. */
const HOME_SECRETS = new Set(['.ssh', '.gnupg', '.aws', '.kube', '.openclaw', '.config', '.local']);
const POSIX_FOLDERS = new Set(
  '/ /users /home /volumes /mnt /media /opt /private /private/var /private/tmp /var /tmp /root /srv /library /applications /cores /nix /usr/local'.split(' '),
);
const POSIX_TREES = ['/system', '/usr', '/bin', '/sbin', '/etc', '/private/etc', '/boot', '/lib', '/lib64', '/dev', '/proc', '/sys'];

export class Paths {
  constructor({ home, cwd, windows = false, env = {} }) {
    this.windows = windows;
    this.lib = windows ? nodePath.win32 : nodePath.posix;
    this.home = home;
    this.cwd = cwd;
    this.env = env;
  }

  /** The absolute path a word names, or null when only the shell could tell. */
  resolve(word) {
    let text = word.text;
    if (word.opaque || text.length === 0) return null;
    text = text
      .replace(/^~(?=$|[\\/])/, () => this.home)
      .replace(/\$\{?(?:env:)?(HOME|USERPROFILE)\}?|%USERPROFILE%/gi, () => this.home)
      .replace(/\$env:(\w+)|%(\w+)%/gi, (all, a, b) => this.env[(a ?? b).toUpperCase()] ?? all);
    if (/[$%]/.test(text.replace(/%(?!\w+%)/g, ''))) return null;
    if (text.startsWith('~')) return null;
    return this.lib.resolve(this.cwd, text);
  }

  /** The files a word names once its `*` are expanded; the word itself when nothing matches. */
  expand(word) {
    const path = this.resolve(word);
    if (path === null) return null;
    if (!/[*?[]/.test(path) || (word.quoted && !this.windows)) return [path];
    try {
      const found = fs.globSync(path).map((p) => this.lib.resolve(p));
      return found.length > 0 ? found.sort() : [path];
    } catch {
      return [path];
    }
  }

  /** Too important to lose, whatever anybody answers. */
  forbidden(path) {
    const { lib, windows } = this;
    const everything = /^\*+(\.\*)?$/.test(lib.basename(path));
    // `Documents/*` empties Documents just as well.
    const at = everything ? lib.dirname(path) : lib.resolve(path);
    const key = at.toLowerCase();
    const home = lib.resolve(this.home).toLowerCase();
    if (key === lib.parse(at).root.toLowerCase()) return true;
    if (key === home || home.startsWith(key + lib.sep)) return true;
    const inHome = key.startsWith(home + lib.sep) ? key.slice(home.length + 1).split(lib.sep) : null;
    if (inHome) {
      if (HOME_SECRETS.has(inHome[0])) return true;
      if (inHome.length === 1) return HOME_FOLDERS.has(inHome[0]) || /^(onedrive|dropbox|google drive)/.test(inHome[0]);
      // iCloud Drive, and what each app keeps there.
      if (inHome[0] === 'library') return inHome.length <= 3;
      if (inHome[0] === 'appdata') return inHome.length <= 2;
      return false;
    }
    if (windows) {
      const [first, ...rest] = key.slice(lib.parse(key).root.length).split(lib.sep);
      if (['windows', 'program files', 'program files (x86)', 'programdata', '$recycle.bin'].includes(first)) return true;
      return first === 'users' && rest.length <= 1;
    }
    if (POSIX_FOLDERS.has(key)) return true;
    if (key.startsWith('/usr/local/')) return false;
    if (/^\/(volumes|mnt|media|home|users)\/[^/]+$/.test(key)) return true;
    return POSIX_TREES.some((tree) => key === tree || key.startsWith(tree + '/'));
  }

  /** A file that exists and has something in it. */
  hasContent(path) {
    try {
      const stat = fs.statSync(path);
      return stat.isFile() && stat.size > 0;
    } catch {
      return false;
    }
  }

  read(path) {
    try {
      const stat = fs.statSync(path);
      return stat.isFile() && stat.size <= 512 * 1024 ? fs.readFileSync(path, 'utf8') : null;
    } catch {
      return null;
    }
  }

  isFolder(path) {
    try {
      return fs.statSync(path).isDirectory();
    } catch {
      return false;
    }
  }
}
