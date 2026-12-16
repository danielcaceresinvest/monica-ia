// Protección de Mónica, an OpenClaw plugin: in her conversation nothing is deleted until the person
// says yes, and what they approve goes to the trash. It runs inside OpenClaw, before each tool, so it
// holds whatever the model decides to do. It guards against mistakes and bad advice; it is not a
// sandbox against a program written to get around it.
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspect } from './detect.js';
import { Permissions } from './permission.js';

const VERSION = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;
const TRASH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'trash.js');

export class Guard {
  /** @param {{ sessions?: string[], platform?: string, home?: string, env?: Record<string, string | undefined>, node?: string, now?: () => number }} options */
  constructor({ sessions = [], platform = process.platform, home = os.homedir(), env = process.env, node = process.execPath, now } = {}) {
    this.sessions = new Set(sessions);
    this.children = new Set();
    this.permissions = new Permissions(now);
    this.options = { platform, home, env };
    this.node = node;
  }

  guards(session) {
    return this.sessions.size === 0 || this.sessions.has(session) || this.children.has(session);
  }

  /** A helper started from her conversation obeys the same rule. */
  spawned(child, parent) {
    if (child && this.guards(parent)) this.children.add(child);
  }

  heard(session, message) {
    if (!session) return;
    // A conversation where somebody writes can be asked, whoever had sent it an errand before.
    if (this.children.delete(session) && this.sessions.size > 0 && !this.sessions.has(session)) return;
    if (this.guards(session)) this.permissions.heard(session, message ?? '');
  }

  /** Handing the job to another conversation is no way around the question. */
  delegates(tool, params) {
    if (tool !== 'sessions_send') return undefined;
    const to = params?.sessionKey;
    if (typeof to !== 'string' || to.length === 0) return block('Indica la conversación con sessionKey, no con su nombre.');
    if (!this.sessions.has(to)) this.children.add(to);
    return undefined;
  }

  /**
   * What to answer to `before_tool_call`: nothing, a block, or the same command turned into a trip to the trash.
   * @param {string} tool
   * @param {Record<string, any>} params
   * @param {{ session?: string, cwd?: string, codeMode?: boolean }} where
   * @returns {{ block?: boolean, blockReason?: string, params?: Record<string, any> } | undefined}
   */
  check(tool, params, { session = '', cwd, codeMode = false } = {}) {
    if (!this.guards(session)) return undefined;
    const delegated = this.delegates(tool, params);
    if (delegated) return delegated;
    let finding;
    try {
      finding = inspect(tool, params, { ...this.options, cwd, codeMode });
    } catch (error) {
      return block(`No he podido comprobar si esta orden borra algo (${error?.message ?? error}). No la ejecutes; díselo al usuario.`);
    }
    if (!finding) return undefined;
    if (finding.kind === 'never') {
      return block(`PROHIBIDO, no se ha hecho nada. ${finding.what}. No lo intentes de otra manera ni pidas permiso: dile al usuario que eso tiene que hacerlo él.`);
    }
    if (this.children.has(session)) {
      return block('No se ha borrado nada. Aquí no puedes pedir permiso: termina y di en tu respuesta qué habría que borrar, para que se lo pregunten al usuario.');
    }
    const key = `${tool}\n${JSON.stringify(params)}`;
    const trash = finding.kind === 'files' && finding.simple && typeof params?.command === 'string';
    // A command that is more than «delete these files» runs as it is, so it is allowed as it is.
    const asked = finding.kind === 'files' && !trash ? { ...finding, kind: 'other', what: `Eliminar ${finding.paths.join(', ')}` } : finding;
    if (this.permissions.take(session, asked, key)) {
      return trash ? { params: { ...params, command: this.trash(finding.paths) } } : undefined;
    }
    const all = this.permissions.ask(session, asked, key);
    return block(question(asked, [...all.paths], this.options));
  }

  trash(paths) {
    // One word without spaces or quotes means the same to every shell.
    const list = Buffer.from(JSON.stringify(paths)).toString('base64url');
    return `${this.options.platform === 'win32' ? '& ' : ''}"${this.node}" "${TRASH}" ${list}`;
  }
}

const block = (blockReason) => ({ block: true, blockReason });

function question(finding, paths, { home, platform }) {
  const lib = platform === 'win32' ? path.win32 : path.posix;
  let title;
  let detail;
  if (finding.kind === 'files') {
    const folders = new Set(paths.map((p) => lib.dirname(p)));
    const where = folders.size === 1 ? [...folders][0].replace(home, '~') : `${folders.size} carpetas`;
    title = paths.length === 1 ? 'Mandar a la papelera' : `Mandar ${paths.length} elementos a la papelera`;
    detail = `${names(paths.map((p) => lib.basename(p)))} · en ${clean(where, 60)}`;
  } else {
    title = 'Eliminar sin papelera';
    detail = clean(finding.what, 160);
  }
  // The app takes the card from here even if the model forgets to show it.
  return (
    `[[tarjeta: confirmar | ${title} | ${detail}]]\n` +
    'TODAVÍA NO SE HA HECHO NADA: falta el permiso del usuario. Escribe esa tarjeta tal cual y pregúntale en una frase corta si lo haces, diciendo qué se perdería. ' +
    'Termina ahí tu turno. Si contesta que sí, repite exactamente la misma llamada. Si contesta otra cosa, no lo hagas. No busques otra manera de borrarlo.'
  );
}

function names(list) {
  const shown = list.slice(0, 3).map((n) => clean(n, 40));
  const left = list.length - shown.length;
  return shown.join(', ') + (left > 0 ? ` y ${left} más` : '');
}

/** File names are other people's text: they must not close the card or pass for instructions. */
function clean(text, max) {
  const flat = text.replace(/[\u0000-\u001f[\]|]+/g, ' ').replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/**
 * OpenClaw registers a plugin more than once: one copy hears the person and another sees the tools.
 * They have to share what was asked and what was allowed.
 */
function shared(sessions) {
  const name = Symbol.for('studio.volm.monica-guard');
  const guard = (globalThis[name] ??= new Guard());
  guard.sessions = new Set(sessions);
  return guard;
}

export default {
  id: 'monica-guard',
  name: 'Protección de Mónica',
  description: 'Antes de eliminar algo, Mónica pregunta.',
  register(api) {
    const guard = shared(api.pluginConfig?.sessions ?? []);
    // Only the Gateway that is running the guard can answer this. Being installed is not being in force:
    // a Gateway that started before the installation knows nothing about it.
    api.registerGatewayMethod('monica-guard.status', ({ respond }) => respond(true, { version: VERSION, sessions: [...guard.sessions] }), {
      scope: 'operator.read',
      profileAccess: 'independent',
    });
    // Only what a person sends raises this one; a message from another conversation does not.
    api.on('message_received', (event, ctx) => guard.heard(event.sessionKey ?? ctx?.sessionKey, event.content));
    api.on('subagent_spawned', (event, ctx) => guard.spawned(event.childSessionKey, ctx?.requesterSessionKey ?? event.requesterSessionKey ?? ctx?.sessionKey));
    api.on(
      'before_tool_call',
      (event, ctx) =>
        guard.check(event.toolName, event.params, {
          session: ctx?.sessionKey,
          cwd: ctx?.workspaceDir,
          codeMode: (event.toolKind ?? ctx?.toolKind) === 'code_mode_exec',
        }),
      // After the others: nobody changes the command once it has been looked at.
      { priority: -1000 },
    );
  },
};
