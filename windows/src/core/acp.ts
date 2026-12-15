/** What `openclaw acp` streams back during a prompt turn (ACP `session/update`). */
export type ACPUpdate =
  | { type: 'agentChunk'; text: string }
  | { type: 'thoughtChunk' }
  | { type: 'toolCall'; id: string; kind: string | null; title: string | null }
  /** `text` is what the tool said, only when it did not go well. */
  | { type: 'toolUpdate'; id: string; status: string | null; text: string | null }
  | { type: 'other'; kind: string };

export type JSONObject = Record<string, unknown>;
export type RpcId = number | string;

export type ACPInbound =
  | { type: 'response'; id: number; result: JSONObject | null; error: JSONObject | null }
  | { type: 'update'; sessionId: string | null; update: ACPUpdate }
  /** A request the agent sends to us, such as `session/request_permission`. */
  | { type: 'request'; id: RpcId; method: string; params: JSONObject }
  | { type: 'notification'; method: string; params: JSONObject };

function isObject(value: unknown): value is JSONObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/** Newline-delimited JSON-RPC 2.0, as spoken by `openclaw acp` on stdio. */
export const ACPCodec = {
  request(id: number, method: string, params: JSONObject): string {
    return line({ jsonrpc: '2.0', id, method, params });
  },

  notification(method: string, params: JSONObject): string {
    return line({ jsonrpc: '2.0', method, params });
  },

  response(id: RpcId, result: JSONObject): string {
    return line({ jsonrpc: '2.0', id, result });
  },

  textPrompt(sessionId: string, text: string): JSONObject {
    return { sessionId, prompt: [{ type: 'text', text }] };
  },

  decode(raw: string): ACPInbound | null {
    let object: unknown;
    try {
      object = JSON.parse(raw);
    } catch {
      return null;
    }
    if (!isObject(object)) return null;
    const method = str(object.method);
    const params = isObject(object.params) ? object.params : {};
    const id = object.id;
    if (method !== null && (typeof id === 'number' || typeof id === 'string')) {
      return { type: 'request', id, method, params };
    }
    if (method !== null) {
      if (method === 'session/update' && isObject(params.update)) {
        return { type: 'update', sessionId: str(params.sessionId), update: decodeUpdate(params.update) };
      }
      return { type: 'notification', method, params };
    }
    if (typeof id === 'number') {
      return {
        type: 'response',
        id,
        result: isObject(object.result) ? object.result : null,
        error: isObject(object.error) ? object.error : null,
      };
    }
    return null;
  },

  /** Why a request failed. OpenClaw's message is only "Internal error"; the reason comes in `data.details`. */
  errorReason(error: JSONObject): string {
    const details = isObject(error.data) ? str(error.data.details) : null;
    return details || str(error.message) || 'error';
  },

  /** Short Spanish status for the island while a tool runs. */
  statusForToolKind(kind: string | null | undefined): string {
    switch (kind) {
      case 'fetch':
        return 'Consultando la web';
      case 'search':
        return 'Buscando';
      case 'read':
        return 'Leyendo archivos';
      case 'edit':
        return 'Escribiendo';
      case 'delete':
      case 'move':
        return 'Ordenando archivos';
      case 'execute':
        return 'Trabajando en tu PC';
      case 'think':
        return 'Pensando';
      default:
        return 'Trabajando';
    }
  },
};

function line(object: JSONObject): string {
  return JSON.stringify(object) + '\n';
}

function toolText(content: unknown): string | null {
  if (!Array.isArray(content)) return null;
  const parts = content.map((c) => (isObject(c) && isObject(c.content) ? str(c.content.text) : null)).filter((t) => t !== null);
  return parts.length > 0 ? parts.join('\n') : null;
}

export function decodeUpdate(update: JSONObject): ACPUpdate {
  const kind = str(update.sessionUpdate) ?? '';
  switch (kind) {
    case 'agent_message_chunk': {
      const content = isObject(update.content) ? update.content : {};
      return { type: 'agentChunk', text: str(content.text) ?? '' };
    }
    case 'agent_thought_chunk':
      return { type: 'thoughtChunk' };
    case 'tool_call':
      return { type: 'toolCall', id: str(update.toolCallId) ?? '', kind: str(update.kind), title: str(update.title) };
    case 'tool_call_update':
    {
      const status = str(update.status);
      return { type: 'toolUpdate', id: str(update.toolCallId) ?? '', status, text: status === 'failed' ? toolText(update.content) : null };
    }
    default:
      return { type: 'other', kind };
  }
}
