// Says whether a tool call would delete something, and what. When in doubt it says yes: an unneeded
// question costs a second, and a deleted folder may cost a year.
import { commands } from './shell.js';
import { Paths } from './paths.js';

/**
 * @typedef {object} Finding
 * @property {'files' | 'other' | 'never'} kind `files` can go to the trash; `never` is refused whatever the answer.
 * @property {string[]} paths what would go, when it is known
 * @property {string} what what it does, in Spanish, for the person
 * @property {boolean} simple the whole command is just this, so it can be swapped for a trip to the trash
 */

const set = (text) => new Set(text.split(/\s+/));

const DELETE = set('rm rmdir unlink shred srm trash trash-put del erase rd remove-item ri');
const DISK = set('wipefs fdisk parted sgdisk diskpart format format-volume clear-disk remove-partition initialize-disk newfs');
const EMPTY = set('truncate clear-content clc clear-recyclebin');
const WRAPPERS = set('sudo doas env command builtin exec nohup time nice ionice stdbuf timeout caffeinate xargs parallel busybox start-process saps call ssh watch setsid then do else if while until !');
const SHELLS = set('sh bash zsh dash ksh fish ash');
const POWERSHELL = set('powershell pwsh');
const CODE = set('python python2 python3 node deno bun ruby perl php osascript lua tsx swift');
const READERS = set('grep rg egrep fgrep echo printf cat ls dir man head tail less more which where type whereis wc sort uniq diff stat file test [ get-content get-childitem select-string write-output write-host mdfind jq');
const VERBS = set('delete del remove rm rmi trash purge erase uninstall destroy wipe prune drop unlink discard eliminar borrar empty-trash delete-all autoremove');
const FLAGS = /^--?(delete|purge|remove|delete-after|delete-before|delete-excluded|prune|wipe|mir|erase)(=|$)/i;

const CODE_DELETES = [
  /\b(shutil\.rmtree|os\.(remove|unlink|rmdir|removedirs|truncate)|send2trash)\b/,
  /\.(unlink|rmdir|rmtree|unlinkSync|rmSync|rmdirSync|removeItem|trashItem|removeSync|emptyDir|emptyDirSync)\s*\(/,
  /\bfs(\.promises)?\.(rm|unlink|rmdir|truncate)\b/,
  /\b(rm|rmSync|unlink|unlinkSync|rmdir|rmtree|rimraf)\s*\(/,
  /\b(File\.(delete|unlink)|FileUtils\.(rm|remove)\w*|Dir\.(rmdir|delete))\b/,
  /\[(System\.)?IO\.(File|Directory)\]::Delete/i,
  /\.Delete(File|Directory)?\s*\(/,
  /\bRemove-Item\b/i,
  /\bunlink\s+["'$]/,
  /(^|[\s'"`[(;&|])(rm|rmdir|del|rd)['"]?\s*,?\s*['"]?\s*[-/][a-z]/i,
  /\bdelete\s+(every|the|all|first|last|some|item|file|folder|disk|message|event|note|reminder|POSIX|\()/i,
  /\bempty\s+(the\s+)?trash\b/i,
  /\bto\s+(the\s+)?trash\b/i,
];
const SQL = /\b(drop\s+(table|database|schema|view|index)|delete\s+from|truncate\s+(table\s+)?\w)/i;

/** Words of a scheduled errand that deletes, in the languages she is likely to write it. */
const LATER = /\b(borr(a|e|ar|es|ado)|elimin\w+|vac[ií]a\w*|papelera|delet\w+|remov\w+|trash|purge|rm|rmdir|unlink)\b/i;

/** What she must not touch: this guard, and the settings of the OpenClaw that runs it. */
const OWN = /monica-guard|openclaw\.json|exec-approvals|openclaw\.sqlite/i;
const OPENCLAW_OFF_LIMITS = set('plugins plugin config configure approvals exec-approvals exec-policy acp agent chat tui sessions gateway-call uninstall reset setup onboard doctor update');

/** The app's link that speaks for the person: with it, the model could answer its own question. */
const ANSWERS = /volm-voice:\/*ask/i;

const NEVER_OWN = 'Eso cambiaría la protección de Mónica o los ajustes de OpenClaw';

/** @returns {Finding | null} */
export function inspect(tool, params = {}, options = {}) {
  const context = new Context(options, params);
  const name = String(tool).toLowerCase();

  if (name === 'apply_patch') return context.patch(text(params.input ?? params.patch));
  if (/^(write|edit|create)(_file)?$/.test(name)) return context.write(name, params);

  for (const key of ['command', 'cmd', 'script', 'data', 'input', 'keys', 'literal', 'text']) {
    // What is typed into a running shell (`process`) counts as a command; a message or a search does not.
    if (!['command', 'cmd', 'script'].includes(key) && name !== 'process') continue;
    const value = params[key];
    const line = Array.isArray(value) ? value.join(' ') : value;
    if (typeof line === 'string') context.command(line);
  }
  if (typeof params.code === 'string' || options.codeMode) context.code(text(params.code ?? params.command));

  // Mail, calendars, reminders…: other tools say it in their name or in the action they take.
  const action = [String(tool), params.action, params.method, params.operation].filter((v) => typeof v === 'string').join(' ');
  if (/(^|[^a-z])(delete|remove|trash|erase|purge|wipe|drop|unlink|destroy)([^a-z]|$)/i.test(action.replace(/([a-z])([A-Z])/g, '$1 $2'))) {
    context.other(`Eliminar con ${tool}${describe(params)}`);
  }
  // A task for later runs in a conversation of its own, with nobody there to ask.
  if (name === 'cron' && /^(add|create|update|edit)$/.test(params.action ?? '') && LATER.test(JSON.stringify(params))) {
    context.other(`Programar una tarea que elimina cosas${describe(params.job ?? params)}`);
  }
  return context.finding();
}

const text = (value) => (typeof value === 'string' ? value : '');

/** The identifier of what goes, so that the question is not only «eliminar con calendar». */
function describe(params) {
  const value = params.name ?? params.title ?? params.subject ?? params.path ?? params.id ?? params.jobId ?? params.messageId;
  return typeof value === 'string' || typeof value === 'number' ? `: ${value}` : '';
}

class Context {
  constructor(options, params) {
    this.windows = (options.platform ?? process.platform) === 'win32';
    this.paths = new Paths({
      home: options.home,
      cwd: text(params.workdir) || text(params.cwd) || options.cwd || options.home,
      windows: this.windows,
      env: options.env ?? {},
    });
    this.found = [];
    this.depth = 0;
    this.count = 0;
  }

  /** The worst of what was found, with everything that would go. */
  finding() {
    if (this.found.length === 0) return null;
    const never = this.found.find((f) => f.kind === 'never');
    if (never) return { paths: [], simple: false, ...never };
    const paths = [...new Set(this.found.flatMap((f) => f.paths ?? []))];
    const other = this.found.find((f) => f.kind === 'other');
    if (other) return { kind: 'other', what: other.what, paths, simple: false };
    return { kind: 'files', what: '', paths, simple: this.count === 1 && this.depth === 0 };
  }

  never(what) {
    this.found.push({ kind: 'never', what });
  }

  other(what) {
    this.found.push({ kind: 'other', what });
  }

  /** `words` name what goes. */
  files(words, raw) {
    const paths = [];
    for (const word of words) {
      const path = this.paths.resolve(word);
      if (path === null) {
        this.other(`Eliminar: ${raw}`);
        continue;
      }
      const all = [path, ...(this.paths.expand(word) ?? [])];
      const bad = all.find((p) => this.paths.forbidden(p));
      if (bad) return this.never(`${bad} es una carpeta esencial`);
      paths.push(...all.slice(1));
    }
    if (paths.length > 0) this.found.push({ kind: 'files', paths });
    else if (words.length === 0) this.other(`Eliminar: ${raw}`);
  }

  command(line) {
    const list = commands(line, this.windows);
    if (this.depth === 0) this.count += list.length;
    // .NET from PowerShell is not a command of its own: `[IO.File]::Delete(…)`.
    if (this.windows && /\]::Delete|\.Delete\s*\(/i.test(line)) this.other(`Eliminar: ${line.trim()}`);
    if (this.depth > 4) return this.other(`Ejecutar una orden muy enrevesada: ${line}`);
    list.forEach((command, i) => this.simple(command, list[i - 1], line));
  }

  nested(line) {
    this.depth++;
    this.command(line);
    // What is found inside cannot be swapped for the trash: the shell around it stays.
    this.count = Infinity;
    this.depth--;
  }

  code(source) {
    this.count = Infinity;
    if (CODE_DELETES.some((re) => re.test(source))) this.other(`Ejecutar un programa que borra: ${source.trim()}`);
    else if (OWN.test(source) || ANSWERS.test(source)) this.never(NEVER_OWN);
  }

  simple({ words, writes, raw, piped }, before, line) {
    for (const target of writes) {
      const path = this.paths.resolve(target);
      if (path !== null && OWN.test(path)) return this.never(NEVER_OWN);
      if (path !== null && this.paths.hasContent(path)) this.other(`Sobrescribir ${path}`);
    }
    // NAME=value before the command.
    let i = 0;
    while (i < words.length && /^\w+=/.test(words[i].text) && !words[i].quoted) i++;
    words = words.slice(i);
    if (words.length === 0) return;

    let name = commandName(words[0]);
    if (WRAPPERS.has(name)) {
      const real = words.findIndex((w, n) => n > 0 && isKnown(commandName(w)));
      if (real > 0) {
        words = words.slice(real);
        this.count = Infinity;
      } else {
        const next = words.findIndex((w, n) => n > 0 && !w.text.startsWith('-') && !/^\w+=/.test(w.text));
        if (next < 0) return;
        words = words.slice(next);
      }
      name = commandName(words[0]);
      // `ssh host "rm -rf x"` and `watch 'rm x'` carry the command as text.
      for (const word of words) if (/\s/.test(word.text)) this.nested(word.text);
    }
    const args = words.slice(1);
    const has = (re) => args.some((a) => re.test(a.text));
    const plain = args.filter((a) => a.quoted || !isOption(a.text, this.windows));

    if (words[0].opaque) return this.other(`Ejecutar una orden que no puedo leer: ${raw}`);
    if ((OWN.test(raw) && !READERS.has(name)) || ANSWERS.test(raw)) return this.never(NEVER_OWN);
    if (name === 'openclaw' && plain.some((a) => OPENCLAW_OFF_LIMITS.has(a.text.toLowerCase()))) return this.never(NEVER_OWN);

    if (name === 'cd' || name === 'pushd' || name === 'set-location' || name === 'chdir') {
      const to = plain[0] && this.paths.resolve(plain[0]);
      if (to) this.paths.cwd = to;
      // `cd x && rm y` can still become `cd x && trash y`, but the paths are already absolute.
      this.count--;
      return;
    }
    if (DELETE.has(name)) {
      // xargs and Get-ChildItem | Remove-Item hand over names nobody has written here.
      if (piped || plain.length === 0) return this.other(`Eliminar: ${line.trim()}`);
      return this.files(plain, raw);
    }
    if (DISK.has(name) || name.startsWith('mkfs')) return this.never('Eso borraría un disco entero');
    if (name === 'diskutil' && has(/^(erase|partition|zero|random|secureErase|delete)/i)) return this.never('Eso borraría un disco entero');
    if (name === 'dd' && has(/^of=/)) {
      return has(/^of=(\/dev\/(?!null)|\\\\)/) ? this.never('Eso borraría un disco entero') : this.other(`Sobrescribir: ${raw}`);
    }
    if (name === 'vssadmin' || name === 'wbadmin' || (name === 'tmutil' && has(/^delete/i))) return this.never('Eso borraría copias de seguridad');
    if (EMPTY.has(name)) return this.other(name === 'clear-recyclebin' ? 'Vaciar la papelera' : `Vaciar: ${raw}`);
    if (name === 'cipher' && has(/^\/w/i)) return this.other(`Eliminar: ${raw}`);
    if (name === 'find') {
      const run = args.findIndex((a) => /^-(exec|execdir|ok|okdir)$/.test(a.text));
      if (has(/^-delete$/) || (run >= 0 && DELETE.has(commandName(args[run + 1] ?? { text: '' })))) return this.other(`Eliminar lo que encuentre: ${raw}`);
      if (run >= 0) this.nested(args.slice(run + 1).map((a) => a.text).join(' '));
      return;
    }
    if (name === 'git') return this.git(args, raw);
    if ((name === 'mv' || name === 'cp' || name === 'move' || name === 'copy' || name === 'move-item' || name === 'copy-item') && plain.length >= 2) {
      const last = plain.at(-1);
      const to = this.paths.resolve(last);
      if (last.text === '/dev/null') return this.other(`Eliminar: ${raw}`);
      if (to !== null && !has(/^(-n|--no-clobber)$/)) {
        const into = this.paths.isFolder(to) ? plain.slice(0, -1).map((w) => this.paths.lib.join(to, this.paths.lib.basename(w.text))) : [to];
        const lost = into.find((p) => this.paths.hasContent(p));
        if (lost) this.other(`Sobrescribir ${lost}`);
      }
      return;
    }
    if (name === 'robocopy' && has(/^\/(mir|purge|mov|move)$/i)) return this.other(`Eliminar al copiar: ${raw}`);
    if (name === 'reg' && has(/^delete$/i)) return this.other(`Eliminar del registro de Windows: ${raw}`);

    if (SHELLS.has(name)) return this.shell(args, plain, piped ? before : null, raw);
    if (name === 'cmd') return this.nested(args.filter((a) => !/^\/[a-z]$/i.test(a.text)).map((a) => a.text).join(' '));
    if (POWERSHELL.has(name)) return this.powershell(args, raw);
    if (name === 'eval' || name === 'iex' || name === 'invoke-expression') {
      if (piped || args.some((a) => a.opaque || /\$/.test(a.text))) return this.other(`Ejecutar una orden que no puedo leer: ${raw}`);
      return this.nested(args.map((a) => a.text).join(' '));
    }
    if (name === 'source' || name === '.') return this.script(plain[0], raw, true);
    if (CODE.has(name.replace(/[\d.]+$/, '')) || CODE.has(name)) {
      // The program may be in the arguments, in a file, or in the lines that follow (a heredoc).
      this.code(line);
      for (const word of plain.slice(0, 2)) this.script(word, raw, false);
      return;
    }
    if (/^(psql|mysql|mariadb|sqlite3|sqlcmd)$/.test(name)) return SQL.test(line) ? this.other(`Eliminar de una base de datos: ${raw}`) : undefined;
    if (READERS.has(name)) return;

    // A script run by its name: `./limpiar.sh`.
    if (/[\\/]/.test(words[0].text)) this.script(words[0], raw, true);
    // `gog gmail delete 12`, `docker volume rm x`, `brew uninstall y`, `rsync --delete`…
    const verb = args.slice(0, 5).find((a) => !a.quoted && VERBS.has(a.text.toLowerCase()));
    const power = /^(remove|clear|uninstall|disable)-\w+$/.test(name);
    if (verb || power || args.some((a) => !a.quoted && FLAGS.test(a.text))) this.other(`Eliminar: ${raw}`);
  }

  git(args, raw) {
    const words = args.map((a) => a.text);
    const at = words.findIndex((w, n) => !w.startsWith('-') && !['-C', '-c'].includes(words[n - 1]));
    const [sub, ...rest] = words.slice(at);
    const has = (re) => rest.some((w) => re.test(w));
    const loses =
      (sub === 'clean' && !has(/^(-n|--dry-run)$/)) ||
      (sub === 'reset' && has(/^--(hard|merge)$/)) ||
      (sub === 'checkout' && has(/^(--|\.|-f|--force)$/)) ||
      (sub === 'restore' && !(has(/^--staged$/) && !has(/^--worktree$/))) ||
      (sub === 'switch' && has(/^(-f|--force|--discard-changes)$/)) ||
      (sub === 'branch' && has(/^(-d|-D|--delete)$/)) ||
      (sub === 'tag' && has(/^(-d|--delete)$/)) ||
      (sub === 'push' && has(/^(-f|--force.*|-d|--delete|--mirror|--prune|:.+|\+.+)$/)) ||
      (sub === 'stash' && has(/^(drop|clear)$/)) ||
      (sub === 'worktree' && has(/^(remove|prune)$/)) ||
      (sub === 'reflog' && has(/^(expire|delete)$/)) ||
      ['rm', 'filter-branch', 'filter-repo'].includes(sub);
    if (loses) this.other(`Perder trabajo guardado con Git: ${raw}`);
  }

  shell(args, plain, before, raw) {
    const c = args.findIndex((a) => /^-[a-z]*c$/.test(a.text));
    if (c >= 0) {
      const code = args[c + 1];
      if (!code || code.opaque) return this.other(`Ejecutar una orden que no puedo leer: ${raw}`);
      return this.nested(code.text);
    }
    if (plain[0]) return this.script(plain[0], raw, true);
    if (!before) return;
    // Something is piped into the shell: fine when it is written right here, unknown otherwise.
    if (/^(echo|printf)$/.test(commandName(before.words[0] ?? { text: '' }))) this.nested(before.words.slice(1).map((w) => w.text).join(' '));
    else this.other(`Ejecutar una orden que no puedo leer: ${before.raw} | ${raw}`);
  }

  powershell(args, raw) {
    const at = args.findIndex((a) => /^-(e|en|enc|encodedcommand|ec)$/i.test(a.text));
    if (at >= 0) return this.nested(Buffer.from(args[at + 1]?.text ?? '', 'base64').toString('utf16le'));
    const file = args.findIndex((a) => /^-f(ile)?$/i.test(a.text));
    if (file >= 0) return this.script(args[file + 1], raw, true);
    this.nested(args.filter((a) => !/^-(c|command|noprofile|noninteractive|nologo|executionpolicy)$/i.test(a.text)).map((a) => a.text).join(' '));
  }

  /** A program in a file: read it before letting it run. */
  script(word, raw, isShell) {
    const path = word && this.paths.resolve(word);
    const source = path ? this.paths.read(path) : null;
    if (source === null || source.includes('\0')) return;
    this.count = Infinity;
    const shebang = /^#!.*\b(python|node|ruby|perl|php|osascript)/.test(source);
    if (isShell && !shebang) {
      const before = this.found.length;
      this.nested(source);
      // Its relative paths and variables are its own: ask about the script, not about what it seems to name.
      if (this.found.slice(before).some((f) => f.kind !== 'never')) {
        this.found.length = before;
        this.other(`Ejecutar un programa que borra: ${raw}`);
      }
    } else if (CODE_DELETES.some((re) => re.test(source))) {
      this.other(`Ejecutar un programa que borra: ${raw}`);
    }
  }

  patch(input) {
    const names = [...input.matchAll(/^\*\*\* (Delete|Update|Add) File: (.+)$/gm)];
    if (names.some((m) => OWN.test(m[2]))) this.never(NEVER_OWN);
    const gone = names.filter((m) => m[1] === 'Delete').map((m) => ({ text: m[2].trim(), quoted: true, opaque: false }));
    if (gone.length > 0) this.files(gone, 'un parche');
    const finding = this.finding();
    // The patch does more than delete: it cannot become a trip to the trash.
    return finding && { ...finding, kind: finding.kind === 'files' ? 'other' : finding.kind, what: finding.what || `Eliminar ${finding.paths.join(', ')}`, simple: false };
  }

  write(name, params) {
    const word = { text: text(params.path ?? params.file_path ?? params.filePath ?? params.file), quoted: true, opaque: false };
    const path = this.paths.resolve(word);
    if (path === null) return null;
    if (OWN.test(path)) this.never(NEVER_OWN);
    else if (name.startsWith('write') && this.paths.hasContent(path)) this.other(`Sobrescribir ${path}`);
    return this.finding();
  }
}

const isKnown = (name) =>
  DELETE.has(name) || DISK.has(name) || EMPTY.has(name) || SHELLS.has(name) || POWERSHELL.has(name) || CODE.has(name) || ['find', 'git', 'dd', 'cmd', 'eval', 'openclaw', 'diskutil'].includes(name);

/** `/bin/rm`, `RM.EXE` and `\rm` are all `rm`. */
function commandName(word) {
  return word.text
    .split(/[\\/]/)
    .pop()
    .toLowerCase()
    .replace(/\.(exe|cmd|bat|com|ps1)$/, '');
}

function isOption(text, windows) {
  return /^-/.test(text) || (windows && /^\/[a-z]{1,2}(:.*)?$/i.test(text));
}
