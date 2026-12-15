// OpenClaw archives a conversation nobody uses for 30 days and then refuses every message sent to it.
// Mónica always talks in the same one, so after a month without her she would never answer again:
// this brings the conversation back, with its history, through the Gateway's own commands.
import { parseJsonTail } from './brains';
import type { CliResult, RunOptions } from './openclawCli';

/** Whether OpenClaw refused a message because the conversation is archived. */
export function isArchivedError(reason: string): boolean {
  return /\bis archived\b/i.test(reason);
}

type Run = (args: string[], options?: RunOptions) => Promise<CliResult | null>;

/** Takes the session out of the archive. True when it can be used again. */
export async function restoreSession(run: Run, key: string, log: (message: string) => void): Promise<boolean> {
  const call = (method: string, params: Record<string, unknown>) =>
    run(['gateway', 'call', method, '--params', JSON.stringify(params), '--json'], { timeoutMs: 30_000 });

  const described = await call('sessions.describe', { key });
  const session = parseJsonTail<{ session?: { sessionId?: string; archived?: boolean } }>(described?.stdout ?? '')?.session;
  if (described?.code !== 0 || !session?.sessionId) {
    log(`session restore: cannot read ${key}: ${lastLine(described)}`);
    return false;
  }
  if (!session.archived) return true;
  // OpenClaw wants the id it just gave us, so that nobody restores a conversation that changed meanwhile.
  const patched = await call('sessions.patch', { key, archived: false, expectedSessionId: session.sessionId });
  if (patched?.code !== 0) {
    log(`session restore: ${key} failed: ${lastLine(patched)}`);
    return false;
  }
  log(`session restore: ${key} is back from the archive`);
  return true;
}

function lastLine(result: CliResult | null): string {
  if (!result) return 'openclaw not found';
  return `${result.stdout}\n${result.stderr}`.trim().split('\n').pop()?.trim() ?? '';
}
