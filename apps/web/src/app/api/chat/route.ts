/**
 * @/api/chat — Next.js API Route (non-streaming)
 *
 * Proxies a single chat completion to the MIMO orchestrator
 * (Fastify, POST /api/v1/chat). The orchestrator owns agent routing, RAG
 * retrieval, provider selection, and fallback — this route is just a transport
 * shim so the browser doesn't need CORS access to :3100.
 *
 * There is no simulated fallback: failures are returned as real errors.
 */

import { NextRequest, NextResponse } from 'next/server';

const ORCHESTRATOR_API = process.env.ORCHESTRATOR_URL || 'http://localhost:3100';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

interface ProxyRequest {
  modelId: string;
  messages: ChatMessage[];
  modelName?: string;
  useRag?: boolean;
  attachmentIds?: string[];
  conversationId?: string;
}

interface ProxyResponse {
  content: string;
  model: string;
  cost: number;
  latency: number;
  sources?: Array<{ title: string; source: string; score: number }>;
}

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

export async function POST(request: NextRequest): Promise<NextResponse<ProxyResponse | { error: string }>> {
  const start = Date.now();
  try {
    const body = (await request.json()) as ProxyRequest;
    const { modelId, messages, modelName, useRag, attachmentIds, conversationId } = body;
    if (!messages || !Array.isArray(messages)) {
      return NextResponse.json({ error: 'messages is required' }, { status: 400 });
    }

    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    const history = messages.filter((m) => m.role !== 'system').slice(0, -1);

    const res = await fetch(`${ORCHESTRATOR_API}/api/v1/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: lastUser?.content ?? '',
        model: resolveModel(modelId, modelName),
        stream: false,
        useRag: useRag !== false,
        attachmentIds,
        conversationId,
        history,
      }),
    });

    const json = await res.json() as {
      success?: boolean;
      data?: { reply: string; model: string; cost?: number; sources?: ProxyResponse['sources'] };
      error?: { message?: string };
    };

    if (!res.ok || !json.success || !json.data) {
      return NextResponse.json(
        { error: json.error?.message || `Orchestrator returned ${res.status}` },
        { status: res.status || 502 },
      );
    }

    return NextResponse.json({
      content: json.data.reply,
      model: json.data.model,
      cost: json.data.cost ?? 0,
      latency: (Date.now() - start) / 1000,
      sources: json.data.sources,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          `Cannot reach the MIMO orchestrator at ${ORCHESTRATOR_API}. ` +
          `Start it with "pnpm --filter @optimus/api dev:start". ` +
          `(${err instanceof Error ? err.message : String(err)})`,
      },
      { status: 502 },
    );
  }
}
