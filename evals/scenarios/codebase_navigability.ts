import { LspClient, encodeLspMessage, decodeLspMessages, type LspTransport } from '../../packages/orchestrator/src/lsp.js';
import type { EvalScenario } from '../harness.js';

/**
 * Failure mode: navigation (definition/references) returns fabricated or stale
 * locations, or hangs forever when a server is slow — the agent edits the wrong
 * symbol.
 */
export const codebaseNavigability: EvalScenario = {
  id: 'codebase_navigability',
  subsystem: 'lsp seam',
  failureMode: 'Fabricated/hanging language-server navigation',
  async run(ctx) {
    // Framing round-trips exactly, including multi-message streams.
    const framed = encodeLspMessage({ jsonrpc: '2.0', id: 1, method: 'x' }) +
      encodeLspMessage({ jsonrpc: '2.0', id: 2, method: 'y' });
    const { messages, rest } = decodeLspMessages(framed);
    ctx.equals('both messages decoded', messages.length, 2);
    ctx.equals('no trailing bytes', rest, '');

    // A real client over an injected transport that answers requests.
    const handlers: Array<(m: { id?: number | string; method?: string; result?: unknown }) => void> = [];
    const sent: Array<{ id?: number; method?: string }> = [];
    const transport: LspTransport = {
      send(message) {
        const m = message as { id?: number; method?: string };
        if (m.id === undefined) return; // notification
        sent.push(m);
        const result = m.method === 'initialize'
          ? { capabilities: {} }
          : [{ uri: 'file:///src/a.ts', range: { start: { line: 3, character: 1 }, end: { line: 3, character: 5 } } }];
        queueMicrotask(() => handlers.forEach((h) => h({ id: m.id, result })));
      },
      onMessage(handler) { handlers.push(handler); },
      onError() {},
      close() {},
    };

    const client = new LspClient({ command: 'fake', requestTimeoutMs: 200 }, transport);
    const defs = await client.definition('file:///src/a.ts', 3, 1);
    ctx.equals('one definition located', defs.length, 1);
    ctx.equals('definition uri surfaced', defs[0]?.uri, 'file:///src/a.ts');
    ctx.check('initialize was performed', sent.some((m) => m.method === 'initialize'));

    // Closed client must refuse, not resurrect or hang.
    client.close();
    await ctx.refuses('closed client refuses navigation', () => client.definition('file:///src/a.ts', 0, 0));
  },
};

export default codebaseNavigability;
