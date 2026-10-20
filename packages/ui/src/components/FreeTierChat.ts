/**
 * @optimus/ui — Free-Tier Chat Integration
 *
 * Provides chat completion via:
 * 1. Ollama (local LLM)  → runs at localhost:11434, no API key needed
 * 2. Groq free tier      → requires GROQ_API_KEY (free, fast inference)
 * 3. Gemini free tier    → requires GEMINI_API_KEY (generous free tier)
 * 4. Anthropic Claude   → requires ANTHROPIC_API_KEY (paid, powerful)
 * 5. Simulated mode      → works without ANY API key
 *
 * API keys are loaded from two sources:
 * 1. localStorage (set via Settings UI) — used for direct browser-side API calls
 * 2. Server-side env vars (.env / .env.local) — proxied through the Next.js
 *    /api/chat route since the actual key values aren't exposed to the client.
 */

import { loadApiKeys, getEnvConfiguredProviders } from './ApiKeyUtils.js';

// =============================================================================
// Free-Tier Model Definitions
// =============================================================================

export interface FreeModelInfo {
  id: string;
  name: string;
  providerId: string;
  providerLabel: string;
  requiresKey: boolean;
  isFree: boolean;
  description: string;
  contextWindow: string;
  apiEndpoint: string;
}

export const FREE_TIER_MODELS: FreeModelInfo[] = [
  {
    id: 'ollama-local',
    name: 'Ollama (Local LLM)',
    providerId: 'ollama',
    providerLabel: 'Ollama',
    requiresKey: false,
    isFree: true,
    description: 'Run local models via Ollama — no API key, no data leaves your machine',
    contextWindow: 'Varies',
    apiEndpoint: 'http://localhost:11434/api/chat',
  },
  {
    id: 'llama3-8b-groq',
    name: 'Llama 3.1 8B (Groq Free)',
    providerId: 'groq',
    providerLabel: 'Groq',
    requiresKey: true,
    isFree: true,
    description: 'Fast inference via Groq LPU — free tier, 30 req/min',
    contextWindow: '8K',
    apiEndpoint: 'https://api.groq.com/openai/v1/chat/completions',
  },
  {
    id: 'mixtral-groq',
    name: 'Mixtral 8x7B (Groq Free)',
    providerId: 'groq',
    providerLabel: 'Groq',
    requiresKey: true,
    isFree: true,
    description: 'Mixtral via Groq free tier — 30 req/min',
    contextWindow: '32K',
    apiEndpoint: 'https://api.groq.com/openai/v1/chat/completions',
  },
  {
    id: 'gemini-flash',
    name: 'Gemini 1.5 Flash (Free)',
    providerId: 'gemini',
    providerLabel: 'Gemini',
    requiresKey: true,
    isFree: true,
    description: 'Google Gemini Flash — generous free tier, 60 req/min',
    contextWindow: '1M',
    apiEndpoint: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent',
  },
  {
    id: 'openai-gpt-mini',
    name: 'GPT-4o Mini (OpenAI)',
    providerId: 'openai',
    providerLabel: 'OpenAI',
    requiresKey: true,
    isFree: true,
    description: 'OpenAI GPT-4o Mini — affordable, capable, fast',
    contextWindow: '128K',
    apiEndpoint: 'https://api.openai.com/v1/chat/completions',
  },
  {
    id: 'anthropic-claude',
    name: 'Claude Sonnet 4 (Anthropic)',
    providerId: 'anthropic',
    providerLabel: 'Anthropic',
    requiresKey: true,
    isFree: true,
    description: 'Anthropic Claude Sonnet 4 — powerful reasoning, coding, and analysis',
    contextWindow: '200K',
    apiEndpoint: 'https://api.anthropic.com/v1/messages',
  },
  {
    id: 'simulated',
    name: 'MIMO Simulated (No API Key)',
    providerId: 'simulated',
    providerLabel: 'Local',
    requiresKey: false,
    isFree: true,
    description: 'Offline simulated responses — no API key needed',
    contextWindow: 'N/A',
    apiEndpoint: '',
  },
];

// =============================================================================
// Ollama Detection
// =============================================================================

/** Ping Ollama via server proxy to check if it's running. Uses server-side fetch to avoid CORS issues. */
async function pingOllama(_timeout = 3000): Promise<{ running: boolean; models: string[] }> {
  try {
    const proxyRes = await fetch('/api/providers/status');
    if (proxyRes.ok) {
      const data = await proxyRes.json();
      return { running: data.ollama?.available ?? false, models: data.ollama?.models ?? [] };
    }
  } catch { /* noop */ }
  return { running: false, models: [] };
}

/** Cached Ollama status — updated once on initOllamaDetection() */
export let ollamaAvailable = false;
export let ollamaModels: string[] = [];

/** Initialize Ollama detection. Call once on app mount. */
export async function initOllamaDetection(): Promise<void> {
  const result = await pingOllama(2500);
  ollamaAvailable = result.running;
  ollamaModels = result.models;
}

// =============================================================================
// Provider availability
// =============================================================================

export function getAvailableFreeModels(): FreeModelInfo[] {
  const localKeys = loadApiKeys();
  const envProviders = getEnvConfiguredProviders();

  const hasOllama = ollamaAvailable;
  const hasGroq =
    !!(localKeys.groq && localKeys.groq.length > 0 && localKeys.groq !== '__env__') ||
    !!envProviders.groq;
  const hasGemini =
    !!(localKeys.gemini && localKeys.gemini.length > 0 && localKeys.gemini !== '__env__') ||
    !!envProviders.gemini;
  const hasOpenAI =
    !!(localKeys.openai && localKeys.openai.length > 0 && localKeys.openai !== '__env__') ||
    !!envProviders.openai;
  const hasAnthropic =
    !!(localKeys.anthropic && localKeys.anthropic.length > 0 && localKeys.anthropic !== '__env__') ||
    !!envProviders.anthropic;

  return FREE_TIER_MODELS.filter((m) => {
    if (m.providerId === 'ollama' && hasOllama) return true;
    if (m.providerId === 'groq' && hasGroq) return true;
    if (m.providerId === 'gemini' && hasGemini) return true;
    if (m.providerId === 'openai' && hasOpenAI) return true;
    if (m.providerId === 'anthropic' && hasAnthropic) return true;
    if (m.providerId === 'simulated') return true; // always available
    return false;
  });
}

export function getDefaultFreeModel(): FreeModelInfo {
  const available = getAvailableFreeModels();
  // Prefer Ollama (no key, local), then Groq, then Gemini, then OpenAI, then simulated
  const ollamaModel = available.find((m) => m.providerId === 'ollama');
  if (ollamaModel) return ollamaModel;
  const groqModel = available.find((m) => m.providerId === 'groq');
  if (groqModel) return groqModel;
  const geminiModel = available.find((m) => m.providerId === 'gemini');
  if (geminiModel) return geminiModel;
  const openaiModel = available.find((m) => m.providerId === 'openai');
  if (openaiModel) return openaiModel;
  const anthropicModel = available.find((m) => m.providerId === 'anthropic');
  if (anthropicModel) return anthropicModel;
  return available[available.length - 1]; // fall back to simulated
}

// =============================================================================
// API Proxy — calls Next.js /api/chat route
// =============================================================================

async function callApiProxy(
  messages: ChatMessageInput[],
  modelId: string,
  modelName?: string,
  signal?: AbortSignal
): Promise<ChatResult & { mode: 'groq' | 'gemini' | 'ollama' | 'simulated' | 'openai' | 'anthropic' }> {
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      modelId,
      modelName: modelName || undefined,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
    }),
    signal,
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`Proxy error ${res.status}: ${errBody.slice(0, 150)}`);
  }

  const data = await res.json();
  return {
    content: data.content ?? '',
    model: data.model ?? 'unknown',
    cost: data.cost ?? 0,
    latency: data.latency ?? 0,
    mode: data.mode ?? 'simulated',
  };
}

// =============================================================================
// API Call Functions (direct browser-side)
// =============================================================================

interface ChatMessageInput {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

interface ChatResult {
  content: string;
  model: string;
  cost: number;
  latency: number;
}

async function callGroq(
  messages: ChatMessageInput[],
  modelId: string,
  apiKey: string,
  signal?: AbortSignal
): Promise<ChatResult> {
  const modelName = modelId === 'llama3-8b-groq' ? 'llama3-8b-8192' : 'mixtral-8x7b-32768';
  const start = Date.now();

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: modelName,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      max_tokens: 1024,
      temperature: 0.7,
    }),
    signal,
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`Groq API error ${res.status}: ${errBody || res.statusText}`);
  }

  const data = await res.json();
  const latency = (Date.now() - start) / 1000;
  return {
    content: data.choices?.[0]?.message?.content ?? '',
    model: data.model ?? modelName,
    cost: 0,
    latency,
  };
}

async function callOpenAI(
  messages: ChatMessageInput[],
  apiKey: string,
  signal?: AbortSignal
): Promise<ChatResult> {
  const start = Date.now();

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      max_tokens: 1024,
      temperature: 0.7,
    }),
    signal,
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`OpenAI API error ${res.status}: ${errBody || res.statusText}`);
  }

  const data = await res.json();
  const latency = (Date.now() - start) / 1000;
  return {
    content: data.choices?.[0]?.message?.content ?? '',
    model: data.model ?? 'gpt-4o-mini',
    cost: data.usage ? (data.usage.prompt_tokens * 0.00015 + data.usage.completion_tokens * 0.0006) / 1000 : 0,
    latency,
  };
}

async function callAnthropic(
  messages: ChatMessageInput[],
  _modelId: string,
  apiKey: string,
  signal?: AbortSignal
): Promise<ChatResult> {
  const start = Date.now();
  const modelName = 'claude-sonnet-4-20250514';

  // Extract system message for Anthropic's separate system field
  const systemMsg = messages.find(m => m.role === 'system');
  const nonSystemMsgs = messages.filter(m => m.role !== 'system');

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: modelName,
      messages: nonSystemMsgs.map(m => ({ role: m.role, content: m.content })),
      system: systemMsg?.content,
      max_tokens: 4096,
      temperature: 0.7,
    }),
    signal,
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`Anthropic API error ${res.status}: ${errBody || res.statusText}`);
  }

  const data = await res.json();
  const latency = (Date.now() - start) / 1000;
  const content = data.content?.[0]?.text || '';
  return {
    content,
    model: data.model || modelName,
    cost: data.usage ? (data.usage.input_tokens * 0.003 + data.usage.output_tokens * 0.015) / 1000 : 0,
    latency,
  };
}

async function callGemini(
  messages: ChatMessageInput[],
  _modelId: string,
  apiKey: string,
  signal?: AbortSignal
): Promise<ChatResult> {
  const start = Date.now();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`;

  const geminiContents = messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : m.role,
    parts: [{ text: m.content }],
  }));

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: geminiContents }),
    signal,
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`Gemini API error ${res.status}: ${errBody || res.statusText}`);
  }

  const data = await res.json();
  const latency = (Date.now() - start) / 1000;
  return {
    content: data.candidates?.[0]?.content?.parts?.[0]?.text ?? '',
    model: 'gemini-1.5-flash',
    cost: 0,
    latency,
  };
}

// =============================================================================
// Simulated responses
// =============================================================================

const SIMULATED_RESPONSES: Record<string, string> = {
  hello: "Hey! I'm running in **Simulated Mode** — no API keys needed. Try `/help` to see what's available.",
  help: "### Available Commands\n\n| Command | Description |\n|---------|-------------|\n| `/swarm status` | Check swarm health |\n| `/task create <desc>` | Create a new task |\n| `/agents list` | List registered agents |\n| `/metrics` | Show performance metrics |\n| `/cost dashboard` | View cost breakdown |\n| `/memory search <query>` | Search agent memory |\n\n💡 **Free Tier Tip**: Install [Ollama](https://ollama.ai) for local AI, or configure **Groq** / **Gemini** / **Anthropic** in Settings!",
  '/swarm': "## Swarm Status 🟢\n\n| Metric | Value |\n|--------|-------|\n| Mode | Simulated |\n| Topology | Hierarchical Mesh |\n| Agents | 6/6 online |\n| Queue Depth | 3 tasks |\n| Avg Latency | 1.2s |\n| Uptime | 12h 34m |\n\nAll agents operating within normal parameters.",
  '/metrics': "## Performance Metrics (Last Hour)\n\n| Metric | Avg | P95 | P99 |\n|--------|-----|-----|-----|\n| Task Duration | 1.2s | 2.8s | 4.2s |\n| LLM Latency | 0.8s | 1.9s | 3.1s |\n| Success Rate | 97.2% | — | — |",
  '/cost': "## Cost Dashboard\n\n| Period | Cost |\n|--------|------|\n| Today | $0.00 (simulated) |\n| This Week | $0.00 (simulated) |\n| This Month | $0.00 (simulated) |\n\nCosts are zero in simulated mode.",
};

function getSimulatedResponse(text: string): string {
  const trimmed = text.toLowerCase().trim();
  if (SIMULATED_RESPONSES[trimmed]) return SIMULATED_RESPONSES[trimmed];
  const cmd = Object.keys(SIMULATED_RESPONSES).find((k) => trimmed.startsWith(k));
  if (cmd) return SIMULATED_RESPONSES[cmd];
  return `🤖 **Simulated Response**\n\nRouting "${text}" through local agent coordinator.\n\n**Mode**: Offline simulation\n**Model**: MIMO Local\n\n> Install **Ollama** for local AI, or add **Groq** / **Gemini** / **OpenAI** / **Anthropic** keys in Settings for real AI responses.`;
}

// =============================================================================
// Streaming — SSE-based chat completion via /api/chat/stream
// =============================================================================

/**
 * A chunk yielded during streaming — either a content token or metadata.
 */
export type StreamChunk =
  | { type: 'token'; content: string; index: number }
  | { type: 'meta'; model: string }
  | { type: 'error'; error: string };

/**
 * The final result returned after streaming completes.
 */
export interface StreamResult {
  content: string;
  model: string;
  latency: number;
  cost: number;
  mode: 'simulated' | 'groq' | 'gemini' | 'ollama' | 'openai' | 'anthropic';
}

/**
 * Streaming chat completion via /api/chat/stream (SSE) or direct browser-side streaming.
 *
 * When the user configured their API keys via Settings UI (localStorage),
 * the browser does direct streaming to the provider instead of proxying through
 * the server (which only has access to .env vars).
 *
 * Yields tokens as they arrive, then returns the final result.
 *
 * Usage:
 * ```ts
 * const stream = getChatCompletionStream({ messages, modelId });
 * for await (const chunk of stream) {
 *   if (chunk.type === 'token') updateUI(chunk.content);
 * }
 * const result = await stream.return(); // not needed; just catch the return value
 * ```
 */
export async function* getChatCompletionStream(
  options: ChatCompletionOptions
): AsyncGenerator<StreamChunk, StreamResult, void> {
  const { messages, modelId, modelName, signal } = options;
  const localKeys = loadApiKeys();
  const startTime = Date.now();

  // ── Try direct browser-side streaming first (for localStorage keys) ────
  if (modelId === 'llama3-8b-groq' || modelId === 'mixtral-groq') {
    const groqKey = localKeys.groq;
    if (groqKey && groqKey.length > 0 && groqKey !== '__env__') {
      try {
        const result = yield* directGroqStream(messages, modelId, groqKey, startTime);
        return result;
      } catch (err: any) {
        console.warn('[getChatCompletionStream] Direct Groq stream failed:', err.message);
      }
    }
  }

  if (modelId === 'gemini-flash') {
    const geminiKey = localKeys.gemini;
    if (geminiKey && geminiKey.length > 0 && geminiKey !== '__env__') {
      try {
        const result = yield* directGeminiStream(messages, geminiKey, startTime);
        return result;
      } catch (err: any) {
        console.warn('[getChatCompletionStream] Direct Gemini stream failed:', err.message);
      }
    }
  }

  if (modelId === 'openai-gpt-mini') {
    const openaiKey = localKeys.openai;
    if (openaiKey && openaiKey.length > 0 && openaiKey !== '__env__') {
      try {
        const result = yield* directOpenAIStream(messages, openaiKey, startTime);
        return result;
      } catch (err: any) {
        console.warn('[getChatCompletionStream] Direct OpenAI stream failed:', err.message);
      }
    }
  }

  // ── Try direct Anthropic streaming (browser-side, for localStorage keys) ──
  if (modelId === 'anthropic-claude') {
    const anthropicKey = localKeys.anthropic;
    if (anthropicKey && anthropicKey.length > 0 && anthropicKey !== '__env__') {
      try {
        const result = yield* directAnthropicStream(messages, anthropicKey, startTime);
        return result;
      } catch (err: any) {
        console.warn('[getChatCompletionStream] Direct Anthropic stream failed:', err.message);
      }
    }
  }

  // ── Fallback: server-side SSE streaming (for .env keys or no keys) ─────
  // ═══ BEFORE hitting the SSE proxy: if user has a localStorage key, skip SSE ═══
  // ═══ entirely and go straight to non-streaming (which can use localStorage)   ═══
  if (hasLocalStorageKeyForModel(modelId, localKeys)) {
    console.warn('[getChatCompletionStream] User has localStorage key — skipping SSE proxy, using non-streaming call');
    const fallback = await getChatCompletion({ messages, modelId, modelName, signal });
    yield { type: 'token', content: fallback.content, index: 0 } as const;
    return fallback;
  }

  try {
    const res = await fetch('/api/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        modelId,
        modelName: modelName || undefined,
        messages: messages.map((m) => ({ role: m.role, content: m.content })),
      }),
      signal,
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Stream error ${res.status}: ${errBody.slice(0, 150)}`);
    }

    const reader = res.body?.getReader();
    if (!reader) throw new Error('Stream returned no body');

    const decoder = new TextDecoder();
    let buffer = '';
    let fullContent = '';
    let resolvedModel = modelId;
    let resolvedLatency = 0;
    let resolvedCost = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() || '';

      for (const part of parts) {
        const lines = part.split('\n');
        let eventType = '';
        let dataStr = '';

        for (const line of lines) {
          if (line.startsWith('event: ')) eventType = line.slice(7).trim();
          if (line.startsWith('data: ')) dataStr = line.slice(6).trim();
        }

        if (!dataStr) continue;

        try {
          const data = JSON.parse(dataStr);

          if (eventType === 'token') {
            const token = data.token ?? '';
            const idx = data.index ?? 0;
            fullContent += token;
            yield { type: 'token', content: token, index: idx } as const;
          } else if (eventType === 'meta') {
            if (data.model) resolvedModel = data.model;
          } else if (eventType === 'done') {
            if (data.model) resolvedModel = data.model;
            resolvedLatency = data.latency ?? 0;
            resolvedCost = data.cost ?? 0;
          } else if (eventType === 'error') {
            throw new Error(data.error || 'Stream error');
          }
        } catch (parseErr: any) {
          if (eventType === 'error') throw parseErr;
        }
      }
    }

    // Determine mode from resolved model
    let mode: StreamResult['mode'] = 'simulated';
    if (resolvedModel === 'simulated') mode = 'simulated';
    else if (resolvedModel.includes('groq') || resolvedModel === 'llama3-8b-8192' || resolvedModel === 'mixtral-8x7b-32768') mode = 'groq';
    else if (resolvedModel === 'gemini-1.5-flash') mode = 'gemini';
    else if (resolvedModel.includes('gpt-4o') || resolvedModel.includes('gpt-4')) mode = 'openai';
    else if (resolvedModel.includes('claude') || resolvedModel.includes('anthropic')) mode = 'anthropic';
    else if (modelId === 'ollama-local') mode = 'ollama';

    return {
      content: fullContent,
      model: resolvedModel,
      latency: resolvedLatency,
      cost: resolvedCost,
      mode,
    };
  } catch (err: any) {
    // Final fallback: try non-streaming
    console.warn('[getChatCompletionStream] SSE streaming failed, using non-streaming:', err.message);
    const fallback = await getChatCompletion({ messages, modelId, modelName, signal });
    yield { type: 'token', content: fallback.content, index: 0 } as const;
    return fallback;
  }
}

/**
 * Check if the user has a localStorage API key for the given model.
 * Used to skip the SSE proxy (which needs .env keys) when we can use localStorage keys directly.
 */
function hasLocalStorageKeyForModel(modelId: string, localKeys: Record<string, string>): boolean {
  const modelKeyMap: Record<string, string> = {
    'llama3-8b-groq': 'groq',
    'mixtral-groq': 'groq',
    'gemini-flash': 'gemini',
    'openai-gpt-mini': 'openai',
    'anthropic-claude': 'anthropic',
  };
  const keyName = modelKeyMap[modelId];
  if (!keyName) return false;
  const key = localKeys[keyName];
  return !!(key && key.length > 0 && key !== '__env__');
}

// =============================================================================
// Direct Browser-Side Streaming Helpers
// =============================================================================

/**
 * Direct Groq streaming from the browser (OpenAI-compatible API).
 */
async function* directGroqStream(
  messages: ChatMessageInput[],
  modelId: string,
  apiKey: string,
  startTime: number
): AsyncGenerator<StreamChunk, StreamResult, void> {
  const modelName = modelId === 'llama3-8b-groq' ? 'llama3-8b-8192' : 'mixtral-8x7b-32768';

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: modelName,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      max_tokens: 1024,
      temperature: 0.7,
      stream: true,
    }),
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`Groq stream error ${res.status}: ${errBody.slice(0, 150)}`);
  }

  const { fullContent, resolvedModel } = yield* readOpenAIStream(res, modelName);
  const latency = (Date.now() - startTime) / 1000;

  return {
    content: fullContent,
    model: resolvedModel,
    latency,
    cost: 0,
    mode: 'groq',
  };
}

/**
 * Direct Gemini streaming from the browser.
 */
async function* directGeminiStream(
  messages: ChatMessageInput[],
  apiKey: string,
  startTime: number
): AsyncGenerator<StreamChunk, StreamResult, void> {
  const modelName = 'gemini-1.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:streamGenerateContent?alt=sse&key=${apiKey}`;

  const geminiContents = messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : m.role,
    parts: [{ text: m.content }],
  }));

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: geminiContents }),
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`Gemini stream error ${res.status}: ${errBody.slice(0, 150)}`);
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error('Gemini returned no body');

  const decoder = new TextDecoder();
  let buffer = '';
  let fullContent = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith('data: ')) continue;
      const jsonStr = trimmed.slice(6);

      try {
        const data = JSON.parse(jsonStr);
        const parts = data.candidates?.[0]?.content?.parts;
        if (parts) {
          for (const part of parts) {
            if (part.text) {
              fullContent += part.text;
              yield { type: 'token', content: part.text, index: fullContent.length } as const;
            }
          }
        }
      } catch { /* skip malformed JSON */ }
    }
  }

  const latency = (Date.now() - startTime) / 1000;

  return {
    content: fullContent,
    model: modelName,
    latency,
    cost: 0,
    mode: 'gemini',
  };
}

/**
 * Direct Anthropic streaming from the browser (Anthropic SSE format).
 */
async function* directAnthropicStream(
  messages: ChatMessageInput[],
  apiKey: string,
  startTime: number
): AsyncGenerator<StreamChunk, StreamResult, void> {
  const modelName = 'claude-sonnet-4-20250514';

  // Extract system message for Anthropic's separate system field
  const systemMsg = messages.find(m => m.role === 'system');
  const nonSystemMsgs = messages.filter(m => m.role !== 'system');

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: modelName,
      messages: nonSystemMsgs.map(m => ({ role: m.role, content: m.content })),
      system: systemMsg?.content,
      max_tokens: 4096,
      temperature: 0.7,
      stream: true,
    }),
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`Anthropic stream error ${res.status}: ${errBody.slice(0, 150)}`);
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error('Anthropic returned no body');

  const decoder = new TextDecoder();
  let buffer = '';
  let fullContent = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith('data: ')) continue;
      const jsonStr = trimmed.slice(6);
      if (jsonStr === '[DONE]') break;

      try {
        const data = JSON.parse(jsonStr);
        // Anthropic SSE format: type: content_block_delta, delta.text
        if (data.type === 'content_block_delta' && data.delta?.text) {
          fullContent += data.delta.text;
          yield { type: 'token', content: data.delta.text, index: fullContent.length } as const;
        }
        // Also handle ping/keepalive events
      } catch { /* skip malformed JSON */ }
    }
  }

  const latency = (Date.now() - startTime) / 1000;

  return {
    content: fullContent,
    model: modelName,
    latency,
    cost: 0,
    mode: 'anthropic',
  };
}

/**
 * Direct OpenAI streaming from the browser.
 */
async function* directOpenAIStream(
  messages: ChatMessageInput[],
  apiKey: string,
  startTime: number
): AsyncGenerator<StreamChunk, StreamResult, void> {
  const modelName = 'gpt-4o-mini';
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: modelName,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      max_tokens: 1024,
      temperature: 0.7,
      stream: true,
    }),
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`OpenAI stream error ${res.status}: ${errBody.slice(0, 150)}`);
  }

  const { fullContent, resolvedModel } = yield* readOpenAIStream(res, modelName);
  const latency = (Date.now() - startTime) / 1000;

  return {
    content: fullContent,
    model: resolvedModel,
    latency,
    cost: 0,
    mode: 'openai',
  };
}

/**
 * Read an OpenAI-compatible streaming response (used by Groq and OpenAI).
 * Yields tokens and returns the fully accumulated content.
 * Exits cleanly on [DONE] signal or stream end.
 */
async function* readOpenAIStream(
  res: Response,
  defaultModel: string
): AsyncGenerator<StreamChunk, { fullContent: string; resolvedModel: string }, void> {
  const reader = res.body?.getReader();
  if (!reader) throw new Error('Response returned no body');

  const decoder = new TextDecoder();
  let buffer = '';
  let fullContent = '';
  let resolvedModel = defaultModel;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith('data: ')) continue;
      const jsonStr = trimmed.slice(6);
      // [DONE] signal means the stream is complete — return immediately
      if (jsonStr === '[DONE]') return { fullContent, resolvedModel };

      try {
        const data = JSON.parse(jsonStr);
        if (data.model) resolvedModel = data.model;
        const content = data.choices?.[0]?.delta?.content || '';
        if (content) {
          fullContent += content;
          yield { type: 'token', content, index: fullContent.length } as const;
        }
      } catch { /* skip malformed JSON */ }
    }
  }

  return { fullContent, resolvedModel };
}

// =============================================================================
// Main Chat Completion Function (non-streaming)
// =============================================================================

export interface ChatCompletionOptions {
  messages: ChatMessageInput[];
  modelId: string;
  /** Optional specific model name to use within a provider (e.g. Ollama model like 'llama3.2:3b') */
  modelName?: string;
  signal?: AbortSignal;
}

export interface ChatCompletionResult {
  content: string;
  model: string;
  cost: number;
  latency: number;
  mode: 'simulated' | 'groq' | 'gemini' | 'ollama' | 'openai' | 'anthropic';
}

export async function getChatCompletion(
  options: ChatCompletionOptions
): Promise<ChatCompletionResult> {
  const { messages, modelId, modelName, signal } = options;
  const localKeys = loadApiKeys();
  const envProviders = getEnvConfiguredProviders();

  // ── Try Ollama (via proxy) ───────────────────────────────────────────────
  if (modelId === 'ollama-local') {
    try {
      const result = await callApiProxy(messages, modelId, modelName, signal);
      return { ...result, mode: result.mode };
    } catch (err: any) {
      console.warn('Ollama proxy call failed:', err.message);
    }
  }

  // ── Try Groq ─────────────────────────────────────────────────────────────
  if (modelId === 'llama3-8b-groq' || modelId === 'mixtral-groq') {
    const groqKey = localKeys.groq;
    if (groqKey && groqKey.length > 0 && groqKey !== '__env__') {
      try {
        const result = await callGroq(messages, modelId, groqKey, signal);
        return { ...result, mode: 'groq' };
      } catch (err: any) {
        console.warn('Groq direct call failed, trying proxy:', err.message);
      }
    }
    if (envProviders.groq || groqKey === '__env__') {
      try {
        const result = await callApiProxy(messages, modelId, undefined, signal);
        return { ...result, mode: result.mode };
      } catch (err: any) {
        console.warn('Groq proxy call failed:', err.message);
      }
    }
  }

  // ── Try Gemini ───────────────────────────────────────────────────────────
  if (modelId === 'gemini-flash') {
    const geminiKey = localKeys.gemini;
    if (geminiKey && geminiKey.length > 0 && geminiKey !== '__env__') {
      try {
        const result = await callGemini(messages, modelId, geminiKey, signal);
        return { ...result, mode: 'gemini' };
      } catch (err: any) {
        console.warn('Gemini direct call failed, trying proxy:', err.message);
      }
    }
    if (envProviders.gemini || geminiKey === '__env__') {
      try {
        const result = await callApiProxy(messages, modelId, undefined, signal);
        return { ...result, mode: result.mode };
      } catch (err: any) {
        console.warn('Gemini proxy call failed:', err.message);
      }
    }
  }

  // ── Try OpenAI (direct browser + proxy fallback) ─────────────────────────
  if (modelId === 'openai-gpt-mini') {
    const openaiKey = localKeys.openai;
    if (openaiKey && openaiKey.length > 0 && openaiKey !== '__env__') {
      try {
        const result = await callOpenAI(messages, openaiKey, signal);
        return { ...result, mode: 'openai' };
      } catch (err: any) {
        console.warn('OpenAI direct call failed, trying proxy:', err.message);
      }
    }
    if (envProviders.openai || openaiKey === '__env__') {
      try {
        const result = await callApiProxy(messages, modelId, undefined, signal);
        return { ...result, mode: result.mode };
      } catch (err: any) {
        console.warn('OpenAI proxy call failed:', err.message);
      }
    }
  }

  // ── Try Anthropic (direct browser + proxy fallback) ──────────────────────
  if (modelId === 'anthropic-claude') {
    const anthropicKey = localKeys.anthropic;
    if (anthropicKey && anthropicKey.length > 0 && anthropicKey !== '__env__') {
      try {
        const result = await callAnthropic(messages, modelId, anthropicKey, signal);
        return { ...result, mode: 'anthropic' };
      } catch (err: any) {
        console.warn('Anthropic direct call failed, trying proxy:', err.message);
      }
    }
    if (envProviders.anthropic || anthropicKey === '__env__') {
      try {
        const result = await callApiProxy(messages, modelId, undefined, signal);
        return { ...result, mode: result.mode };
      } catch (err: any) {
        console.warn('Anthropic proxy call failed:', err.message);
      }
    }
  }

  // ── Fallback: simulated mode ─────────────────────────────────────────────
  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user');
  const content = lastUserMsg ? getSimulatedResponse(lastUserMsg.content) : getSimulatedResponse('');
  return {
    content,
    model: 'simulated',
    cost: 0,
    latency: 0.05,
    mode: 'simulated',
  };
}
