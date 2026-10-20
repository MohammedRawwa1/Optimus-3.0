/**
 * @/api/chat/stream — Next.js API Route (SSE Streaming)
 *
 * Thin proxy to the MIMO orchestrator. All reasoning (agent routing, RAG
 * retrieval, tool use, provider fallback) happens in the Fastify backend at
 * /api/v1/chat — this route only translates the backend's SSE framing into the
 * event shape the chat UI consumes (meta / token / done / error).
 *
 * No simulated responses: if the orchestrator is unreachable or has no
 * provider configured, the real error is surfaced to the UI.
 */

import { NextRequest } from 'next/server';

const ORCHESTRATOR_API = process.env.ORCHESTRATOR_URL || 'http://localhost:3100';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

interface StreamRequest {
  modelId: string;
  messages: ChatMessage[];
  modelName?: string;
  useRag?: boolean;
  attachmentIds?: string[];
  conversationId?: string;
}

/** Map the UI's free-tier model ids to backend model identifiers. */
const MODEL_MAP: Record<string, string> = {
  'llama3-8b-groq': 'llama3-8b-8192',
  'mixtral-groq': 'mixtral-8x7b-32768',
  'gemini-flash': 'gemini-1.5-flash',
  'openai-gpt-mini': 'gpt-4o-mini',
  'anthropic-claude': 'claude-sonnet-4-20250514',
  'deepseek-chat': 'deepseek-chat',
};

function resolveModel(modelId: string, modelName?: string): string | undefined {
  if (modelId === 'ollama-local' && modelName) return `ollama/${modelName}`;
  return MODEL_MAP[modelId];
}

function sse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export async function POST(request: NextRequest): Promise<Response> {
  const start = Date.now();
  let body: StreamRequest;
  try {
    body = (await request.json()) as StreamRequest;
  } catch {
    return new Response(sse('error', { error: 'Invalid JSON body' }), {
      status: 400,
      headers: { 'Content-Type': 'text/event-stream' },
    });
  }

  const { modelId, messages, modelName, useRag, attachmentIds, conversationId } = body;
  if (!messages || !Array.isArray(messages) || messages.length === 0) {
    return new Response(sse('error', { error: 'No messages provided' }), {
      status: 400,
      headers: { 'Content-Type': 'text/event-stream' },
    });
  }

  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  const message = lastUser?.content ?? '';
  const history = messages.filter((m) => m.role !== 'system').slice(0, -1);

  let backendRes: Response;
  try {
    backendRes = await fetch(`${ORCHESTRATOR_API}/api/v1/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        model: resolveModel(modelId, modelName),
        stream: true,
        useRag: useRag !== false,
        attachmentIds,
        conversationId,
        history,
      }),
    });
  } catch (err) {
    return new Response(
      sse('error', {
        error:
          `Cannot reach the MIMO orchestrator at ${ORCHESTRATOR_API}. ` +
          `Start it with "pnpm --filter @optimus/api dev:start". ` +
          `(${err instanceof Error ? err.message : String(err)})`,
      }),
      { status: 502, headers: { 'Content-Type': 'text/event-stream' } },
    );
  }

  if (!backendRes.ok || !backendRes.body) {
    let detail = `orchestrator returned ${backendRes.status}`;
    try {
      const parsed = (await backendRes.json()) as { error?: { message?: string } };
      if (parsed?.error?.message) detail = parsed.error.message;
    } catch { /* keep default */ }
    return new Response(sse('error', { error: `Chat failed: ${detail}` }), {
      status: backendRes.status || 500,
      headers: { 'Content-Type': 'text/event-stream' },
    });
  }

  // Translate backend SSE → UI SSE.
  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      const reader = backendRes.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let tokenIndex = 0;
      let resolvedModel = modelId;
      let sources: unknown[] = [];

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split('\n\n');
          buffer = parts.pop() ?? '';

          for (const part of parts) {
            let eventType = '';
            let dataStr = '';
            for (const line of part.split('\n')) {
              if (line.startsWith('event:')) eventType = line.slice(6).trim();
              else if (line.startsWith('data:')) dataStr = line.slice(5).trim();
            }
            if (!eventType || !dataStr) continue;

            let data: Record<string, unknown>;
            try {
              data = JSON.parse(dataStr) as Record<string, unknown>;
            } catch {
              continue;
            }

            if (eventType === 'chat:start') {
              resolvedModel = String(data.model ?? modelId);
              sources = (data.sources as unknown[]) ?? [];
              controller.enqueue(encoder.encode(sse('meta', { model: resolvedModel, sources })));
            } else if (eventType === 'chat:stream:token') {
              controller.enqueue(encoder.encode(sse('token', { token: data.token ?? '', index: tokenIndex++ })));
            } else if (eventType === 'chat:stream:done') {
              controller.enqueue(
                encoder.encode(
                  sse('done', {
                    model: data.model ?? resolvedModel,
                    latency: (Date.now() - start) / 1000,
                    cost: data.cost ?? 0,
                    sources: (data.sources as unknown[]) ?? sources,
                  }),
                ),
              );
            } else if (eventType === 'chat:error') {
              controller.enqueue(encoder.encode(sse('error', { error: data.error ?? 'Stream error' })));
            }
          }
        }
      } catch (err) {
        try {
          controller.enqueue(
            encoder.encode(sse('error', { error: err instanceof Error ? err.message : 'Stream failed' })),
          );
        } catch { /* already closed */ }
      } finally {
        try { controller.close(); } catch { /* already closed */ }
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
