// Moves files to the trash: node trash.js <base64url of a JSON list of absolute paths>
// Run by the guard in place of the `rm` the person approved. It never deletes for good: what cannot
// go to the trash stays where it is.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function toTrash(file, platform = process.platform) {
  // Not `existsSync`: a broken link is there too.
  if (!fs.lstatSync(file, { throwIfNoEntry: false })) throw new Error('no existe');
  if (platform === 'darwin') return mac(file);
  if (platform === 'win32') return windows(file);
  return linux(file);
}

function mac(file) {
  // Part of macOS since 15; the Mac app needs 26.
  execFileSync('/usr/bin/trash', [file], { stdio: 'pipe' });
}

function windows(file) {
  const script =
    "$ErrorActionPreference='Stop'; Add-Type -AssemblyName Microsoft.VisualBasic; $p=$env:MONICA_TRASH; " +
    // A network drive or a USB stick has no recycle bin, and Windows would delete for good.
    "if ((New-Object IO.DriveInfo ([IO.Path]::GetPathRoot($p))).DriveType -ne 'Fixed') { throw 'esa unidad no tiene papelera' }; " +
    "$k = if (Test-Path -LiteralPath $p -PathType Container) {'DeleteDirectory'} else {'DeleteFile'}; " +
    "[Microsoft.VisualBasic.FileIO.FileSystem]::$k($p, 'OnlyErrorDialogs', 'SendToRecycleBin')";
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...process.env, MONICA_TRASH: file }, stdio: 'pipe', windowsHide: true });
}

/** `gio` knows every desktop and drive; without it, the home trash as freedesktop.org describes it. */
function linux(file) {
  try {
    execFileSync('gio', ['trash', '--', file], { stdio: 'pipe' });
    return;
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error(String(error.stderr ?? error.message).trim());
  }
  const root = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'Trash');
  fs.mkdirSync(path.join(root, 'files'), { recursive: true, mode: 0o700 });
  fs.mkdirSync(path.join(root, 'info'), { recursive: true, mode: 0o700 });
  const { name, ext } = path.parse(file);
  for (let n = 1; ; n++) {
    const as = n === 1 ? name + ext : `${name}.${n}${ext}`;
    const info = path.join(root, 'info', `${as}.trashinfo`);
    try {
      // `wx` fails when the name is taken, so two files never land on each other.
      fs.writeFileSync(info, `[Trash Info]\nPath=${encodeURI(file)}\nDeletionDate=${new Date().toISOString().slice(0, 19)}\n`, { flag: 'wx' });
    } catch (error) {
      if (error.code === 'EEXIST') continue;
      throw error;
    }
    try {
      fs.renameSync(file, path.join(root, 'files', as));
      return;
    } catch (error) {
      fs.rmSync(info, { force: true });
      throw error.code === 'EXDEV' ? new Error('está en otro disco y ese disco no tiene papelera') : error;
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const files = JSON.parse(Buffer.from(process.argv[2] ?? '', 'base64url').toString('utf8'));
  let moved = 0;
  for (const file of files) {
    try {
      toTrash(file);
      moved++;
    } catch (error) {
      console.error(`No se ha podido: ${file}: ${String(error.stderr ?? '').trim() || error.message}`);
    }
  }
  console.log(`En la papelera: ${moved} de ${files.length}. Se puede recuperar desde ahí.`);
  if (moved < files.length) process.exitCode = 1;
}
