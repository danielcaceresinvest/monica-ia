import { describe, expect, it } from 'vitest';
import { ACPCodec } from '../../src/core';

describe('ACP codec', () => {
  it('decodes real frames', () => {
    const chunk = ACPCodec.decode(
      '{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"a23","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"En Sevilla h"}}}}',
    );
    expect(chunk).toEqual({ type: 'update', sessionId: 'a23', update: { type: 'agentChunk', text: 'En Sevilla h' } });

    const tool = ACPCodec.decode(
      '{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"a23","update":{"sessionUpdate":"tool_call","toolCallId":"toolu_1","title":"mcp__openclaw__web_fetch: url: https://wttr.in","status":"in_progress","kind":"fetch"}}}',
    );
    expect(tool?.type === 'update' && tool.update).toEqual({
      type: 'toolCall',
      id: 'toolu_1',
      kind: 'fetch',
      title: 'mcp__openclaw__web_fetch: url: https://wttr.in',
    });

    const done = ACPCodec.decode('{"jsonrpc":"2.0","id":3,"result":{"stopReason":"end_turn"}}');
    expect(done).toEqual({ type: 'response', id: 3, result: { stopReason: 'end_turn' }, error: null });

    const perm = ACPCodec.decode(
      '{"jsonrpc":"2.0","id":"p1","method":"session/request_permission","params":{"sessionId":"a23","options":[]}}',
    );
    expect(perm?.type === 'request' && perm.method).toBe('session/request_permission');
  });

  it('keeps what a tool said only when it did not run', () => {
    const update = (status: string) =>
      ACPCodec.decode(
        JSON.stringify({
          jsonrpc: '2.0',
          method: 'session/update',
          params: { sessionId: 'a', update: { sessionUpdate: 'tool_call_update', toolCallId: 'c1', status, content: [{ type: 'content', content: { type: 'text', text: 'falta el permiso' } }] } },
        }),
      );
    expect(update('failed')).toMatchObject({ update: { type: 'toolUpdate', id: 'c1', status: 'failed', text: 'falta el permiso' } });
    expect(update('completed')).toMatchObject({ update: { type: 'toolUpdate', text: null } });
  });

  it('ignores garbage', () => {
    expect(ACPCodec.decode('not json')).toBeNull();
    expect(ACPCodec.decode('[1,2]')).toBeNull();
    expect(ACPCodec.decode('{"jsonrpc":"2.0"}')).toBeNull();
  });

  it('encodes one line', () => {
    const line = ACPCodec.request(1, 'initialize', { protocolVersion: 1 });
    expect(line.endsWith('\n')).toBe(true);
    expect(line.split('\n').length).toBe(2);
  });
});
