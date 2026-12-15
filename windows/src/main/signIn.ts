// Signing in to OpenRouter in the browser, so the user never sees or pastes a key. Mónica runs
// OpenRouter's PKCE sign-in itself: the browser comes back to a one-off server on this computer with a
// code, which OpenRouter swaps for a key that goes straight to OpenClaw.
import { createHash, randomBytes } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

const OPENROUTER_AUTHORIZE = 'https://openrouter.ai/auth';
const OPENROUTER_KEYS = 'https://openrouter.ai/api/v1/auth/keys';

export interface OpenRouterSignInOptions {
  /** Opens the sign-in page in the user's browser. */
  openUrl: (url: string) => Promise<void> | void;
  fetch?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export class SignInError extends Error {
  constructor(
    readonly reason: 'cancelled' | 'timeout' | 'denied' | 'failed',
    message: string,
  ) {
    super(message);
  }
}

export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

export function openRouterAuthorizeUrl(callback: string, challenge: string): string {
  const url = new URL(OPENROUTER_AUTHORIZE);
  url.searchParams.set('callback_url', callback);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

const page = (title: string, text: string) =>
  `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${title}</title>` +
  '<style>body{font:16px system-ui,sans-serif;margin:15vh auto;max-width:28em;text-align:center;color:#222}</style>' +
  `</head><body><h1>${title}</h1><p>${text}</p></body></html>`;

/** Signs in to OpenRouter in the browser and returns the API key OpenRouter issues for Mónica. */
export async function openRouterSignIn(options: OpenRouterSignInOptions): Promise<string> {
  const { verifier, challenge } = pkcePair();
  const state = randomBytes(16).toString('hex');
  const code = await new Promise<string>((resolve, reject) => {
    let finished = false;
    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname !== '/openrouter') {
        res.writeHead(404).end();
        return;
      }
      const got = url.searchParams.get('code');
      if (url.searchParams.get('state') !== state || !got) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' }).end(page('No se pudo entrar', 'Vuelve a Mónica e inténtalo otra vez.'));
        finish(new SignInError('denied', 'OpenRouter no ha dado permiso.'));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page('Listo', 'Ya puedes cerrar esta pestaña y volver a Mónica.'));
      finish(null, got);
    });
    const timer = setTimeout(
      () => finish(new SignInError('timeout', 'No ha llegado la respuesta de OpenRouter.')),
      options.timeoutMs ?? 10 * 60_000,
    );
    const onAbort = () => finish(new SignInError('cancelled', 'Cancelado.'));
    options.signal?.addEventListener('abort', onAbort, { once: true });
    function finish(error: Error | null, value?: string) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
      server.close();
      server.closeAllConnections();
      if (error) reject(error);
      else resolve(value!);
    }
    if (options.signal?.aborted) {
      onAbort();
      return;
    }
    server.on('error', (error) => finish(new SignInError('failed', String(error))));
    // Any port on this computer: OpenRouter accepts localhost callbacks on any port.
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      const callback = `http://127.0.0.1:${port}/openrouter?state=${state}`;
      Promise.resolve(options.openUrl(openRouterAuthorizeUrl(callback, challenge))).catch((error) =>
        finish(new SignInError('failed', `No se pudo abrir el navegador: ${String(error)}`)),
      );
    });
  });

  let response: Response;
  try {
    response = await (options.fetch ?? fetch)(OPENROUTER_KEYS, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    throw new SignInError('failed', `No se pudo hablar con OpenRouter: ${String(error)}`);
  }
  const body = (await response.json().catch(() => null)) as { key?: unknown; error?: { message?: string } | string } | null;
  if (!response.ok || typeof body?.key !== 'string' || !body.key) {
    const reason = typeof body?.error === 'string' ? body.error : body?.error?.message;
    throw new SignInError('failed', `OpenRouter no ha dado la clave (${response.status}${reason ? `: ${reason}` : ''}).`);
  }
  return body.key;
}
