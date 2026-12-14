import { normalize } from './voiceText';

export type CardKind = 'confirm' | 'mail' | 'event' | 'music' | 'note' | 'file' | 'screen' | 'info';

/**
 * Something Mónica wants on screen next to her words: the email she is about to send,
 * the event she created, the song that plays. She writes it as `[[tarjeta: tipo | título | detalle]]`.
 */
export interface Card {
  kind: CardKind;
  title: string;
  detail: string;
}

/** A confirm card waits for a yes or a no before she acts. */
export function needsAnswer(card: Card | null | undefined): boolean {
  return card?.kind === 'confirm';
}

export function cardKind(name: string): CardKind {
  switch (normalize(name)) {
    case 'confirmar':
    case 'confirmacion':
    case 'confirm':
      return 'confirm';
    case 'correo':
    case 'email':
    case 'mail':
      return 'mail';
    case 'evento':
    case 'agenda':
    case 'calendario':
    case 'event':
      return 'event';
    case 'musica':
    case 'cancion':
    case 'music':
      return 'music';
    case 'nota':
    case 'recordatorio':
    case 'note':
      return 'note';
    case 'archivo':
    case 'documento':
    case 'file':
      return 'file';
    case 'pantalla':
    case 'screen':
      return 'screen';
    default:
      return 'info';
  }
}

/** Parses the inside of `[[…]]`. Returns null when it is not a card, so the text is spoken as written. */
export function parseCard(body: string): Card | null {
  const colon = body.indexOf(':');
  if (colon < 0) return null;
  const head = normalize(body.slice(0, colon));
  if (head !== 'tarjeta' && head !== 'card') return null;
  const parts = body
    .slice(colon + 1)
    .split('|')
    .map((p) => p.trim());
  if (parts.length < 2 || parts[1].length === 0) return null;
  return {
    kind: cardKind(parts[0]),
    title: parts[1],
    detail: parts
      .slice(2)
      .filter((p) => p.length > 0)
      .join(' · '),
  };
}

export function sameCard(a: Card | null | undefined, b: Card | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.kind === b.kind && a.title === b.title && a.detail === b.detail;
}

/** Pulls `[[tarjeta: …]]` directives out of the streamed reply, so they reach the screen and never the voice. */
export class DirectiveFilter {
  private held = '';
  /** A directive longer than this is not one; it is released as ordinary text. */
  maxLength = 600;

  reset(): void {
    this.held = '';
  }

  feed(chunk: string): { text: string; cards: Card[] } {
    this.held += chunk;
    return this.drain(false);
  }

  flush(): { text: string; cards: Card[] } {
    return this.drain(true);
  }

  private drain(final: boolean): { text: string; cards: Card[] } {
    let text = '';
    const cards: Card[] = [];
    for (;;) {
      const open = this.held.indexOf('[[');
      if (open < 0) break;
      text += this.held.slice(0, open);
      const after = this.held.slice(open + 2);
      const close = after.indexOf(']]');
      if (close >= 0) {
        const body = after.slice(0, close);
        const card = parseCard(body);
        if (card) cards.push(card);
        else text += `[[${body}]]`;
        this.held = after.slice(close + 2);
      } else if (final || Array.from(after).length > this.maxLength) {
        text += this.held.slice(open);
        this.held = '';
      } else {
        this.held = this.held.slice(open);
        return { text, cards };
      }
    }
    // A lone "[" at the end may be the first half of "[[".
    if (!final && this.held.endsWith('[')) {
      text += this.held.slice(0, -1);
      this.held = '[';
    } else {
      text += this.held;
      this.held = '';
    }
    return { text, cards };
  }
}

export type ToolFlavor =
  | 'web'
  | 'mail'
  | 'calendar'
  | 'drive'
  | 'screen'
  | 'notes'
  | 'music'
  | 'files'
  | 'code'
  | 'draw'
  | 'memory'
  | 'generic';

/** What a running tool is about, so the island can say something better than "Trabajando". */
export const FLAVOR_STATUS: Record<ToolFlavor, string> = {
  web: 'Consultando la web',
  mail: 'Con tu correo',
  calendar: 'Mirando tu agenda',
  drive: 'Buscando en Drive',
  screen: 'Mirando tu pantalla',
  notes: 'Con tus notas',
  music: 'Con tu música',
  files: 'Con tus archivos',
  code: 'Programando',
  draw: 'Dibujando',
  memory: 'Haciendo memoria',
  generic: 'Trabajando en tu PC',
};

const KEYWORDS: [ToolFlavor, string[]][] = [
  ['mail', ['gog gmail', 'gmail', 'himalaya', 'mail ', 'outlook']],
  ['calendar', ['gog calendar', 'calendar', 'icalbuddy']],
  ['drive', ['gog drive', 'gog docs', 'gog sheets', 'drive ', 'onedrive']],
  ['screen', ['peekaboo', 'screencapture', 'screenshot', 'mcp__openclaw__computer', 'get_window_state', 'list_windows', 'copyfromscreen']],
  ['notes', ['memo ', 'remindctl', 'apple notes', 'reminders', 'notion', 'onenote', 'sticky notes']],
  ['music', ['"music"', 'application \\"music\\"', 'apple music', 'open -a music', 'spotify', 'wmplayer', 'media player']],
  ['code', ['coding-agent', 'claude -p', 'codex ', 'opencode', 'git ', 'npm ', 'swift build', 'dotnet ', 'code ']],
  ['draw', ['canvas', 'diagram', 'excalidraw', 'meme']],
  ['memory', ['memory_search', 'memory_get', 'memory']],
  ['web', ['web_fetch', 'web_search', 'wttr.in', 'browser', 'curl ', 'invoke-webrequest', 'invoke-restmethod', 'http']],
  ['files', ['summarize', 'nano-pdf', 'mdfind', 'find ', 'ls ', 'cat ', 'cp ', 'mv ', 'touch ', 'open ', 'get-childitem', 'get-content', 'copy-item', 'move-item', 'dir ', 'explorer', 'start ']],
];

/** Reads the ACP tool kind and title ("mcp__openclaw__exec: command: gog gmail send …"). */
export function classifyTool(kind: string | null | undefined, title: string | null | undefined): ToolFlavor | null {
  const t = (title ?? '').toLowerCase();
  for (const [flavor, words] of KEYWORDS) {
    if (words.some((w) => t.includes(w))) return flavor;
  }
  switch (kind) {
    case 'fetch':
    case 'search':
      return 'web';
    case 'read':
    case 'edit':
    case 'delete':
    case 'move':
      return 'files';
    case 'execute':
      return 'generic';
    default:
      return null;
  }
}
