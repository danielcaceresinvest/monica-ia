// What the person has allowed. Only their own messages open the door, and only for what they were asked.

/** How long a question waits for its answer, and how long a yes lasts. */
const ASKED_MS = 10 * 60_000;
const GRANTED_MS = 5 * 60_000;

const YES =
  /^(si|claro|vale|ok|okay|dale|hagale|hazlo|hacelo|adelante|venga|confirmo|confirmado|de acuerdo|por supuesto|perfecto|correcto|eso es|de una|obvio|borral[oa]s?|eliminal[oa]s?|mandal[oa]s?|quital[oa]s?)\b/;
const BUT = /\b(no|nunca|nada|espera|para|cancela|todavia|aun|pero|mejor|solo|menos|excepto|salvo|antes|luego|despues|si no|cual|cuales|que)\b/;

/** Whether a message is a plain yes. Anything with a condition in it is not. */
export function isYes(message) {
  const said = message
    // How the app asks her to speak (see persona.ts); it is not the person's.
    .replace(/^\[Estilo, no lo menciones:[^\]]*\]\s*/, '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(hola |oye |ey )?(monica )?/, '');
  return YES.test(said) && !BUT.test(said) && said.split(' ').length <= 8;
}

export class Permissions {
  constructor(now = Date.now) {
    this.now = now;
    this.sessions = new Map();
  }

  /** The person said something: if a question was waiting, this is its answer. */
  heard(session, message) {
    const state = this.sessions.get(session);
    if (!state) return;
    const { asked } = state;
    this.sessions.delete(session);
    if (asked && this.now() - asked.at < ASKED_MS && isYes(message)) {
      this.sessions.set(session, { granted: { ...asked, until: this.now() + GRANTED_MS } });
    }
  }

  /** Uses up the permission for this, if there is one. */
  take(session, finding, key) {
    const granted = this.sessions.get(session)?.granted;
    if (!granted || this.now() > granted.until) return false;
    if (finding.kind === 'files') {
      if (!finding.paths.every((p) => granted.paths.has(p))) return false;
      for (const p of finding.paths) granted.paths.delete(p);
      return true;
    }
    return granted.keys.delete(key);
  }

  /** Remembers what is being asked. Several things in one turn are one question. */
  ask(session, finding, key) {
    const state = this.sessions.get(session) ?? {};
    const asked = state.asked ?? { paths: new Set(), keys: new Set() };
    asked.at = this.now();
    if (finding.kind === 'files') for (const p of finding.paths) asked.paths.add(p);
    else asked.keys.add(key);
    this.sessions.set(session, { ...state, asked });
    return asked;
  }
}
