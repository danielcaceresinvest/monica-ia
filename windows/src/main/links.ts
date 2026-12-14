export const SCHEME = 'volm-voice';

export type LinkAction =
  | { action: 'listen' }
  | { action: 'stop' }
  | { action: 'stage' }
  | { action: 'ask'; text: string }
  | { action: 'say'; text: string }
  | { action: 'refused'; reason: string };

/**
 * `volm-voice://listen`, `stop`, `stage`, `ask?key=…&q=…` and `say?key=…&text=…`. The last two act on
 * outside text, so they need the secret from `config.json`; a link on a web page does not have it.
 */
export function parseLink(raw: string, urlKey: string): LinkAction | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== `${SCHEME}:`) return null;
  // "volm-voice://ask?…" puts the action in the host; "volm-voice:ask?…" in the path.
  const action = (url.hostname || url.pathname).replace(/^\/+|\/+$/g, '').toLowerCase();
  switch (action) {
    case 'listen':
    case 'stop':
    case 'stage':
      return { action };
    case 'ask':
    case 'say': {
      if (!urlKey || url.searchParams.get('key') !== urlKey) return { action: 'refused', reason: `${action}: wrong key` };
      const text = (url.searchParams.get(action === 'ask' ? 'q' : 'text') ?? '').trim();
      if (!text || text.length > 2000) return { action: 'refused', reason: `${action}: empty or too long` };
      return { action, text };
    }
    default:
      return { action: 'refused', reason: `unknown action ${action}` };
  }
}

/** On Windows a link arrives as a command-line argument of a new instance. */
export function linkFromArgv(argv: string[]): string | null {
  return argv.find((arg) => arg.toLowerCase().startsWith(`${SCHEME}:`)) ?? null;
}
