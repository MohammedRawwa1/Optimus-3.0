/**
 * @/api/providers/status — Health-check endpoint with API key verification
 *
 * Pings ALL AI providers server-side and returns their
 * real-time availability with key verification results.
 *
 * POST /api/providers/status (recommended — includes client keys for verification)
 * GET /api/providers/status (falls back to env-var keys only)
 *
 * POST Body (optional):
 * {
 *   keys: {
 *     groq?: string,
 *     gemini?: string,
 *     openai?: string,
 *     anthropic?: string,
 *     deepseek?: string,
 *     mistral?: string,
 *     openrouter?: string,
 *     cohere?: string,
 *     nvidia_nim?: string,
 *     together?: string,
 *     xai?: string,
 *     perplexity?: string,
 *   }
 * }
 *
 * Response: For each provider → { configured: boolean, keyPresent: boolean, keyValid: boolean }
 * For local providers (ollama, lmstudio) → { available: boolean, models: string[], status: string }
 */

import { NextRequest, NextResponse } from 'next/server';

const DEFAULT_OLLAMA_URL = 'http://localhost:11434';
const DEFAULT_LM_STUDIO_URL = 'http://localhost:1234';

// ═══════════════════════════════════════════════════════════════════════════
// Provider Key Verification — Each makes a lightweight API call to validate
// ═══════════════════════════════════════════════════════════════════════════

/** Generic OpenAI-compatible key verifier (list models) */
async function verifyOpenAICompatibleKey(apiKey: string, baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout?.(8000) ?? AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Verify a Groq API key */
async function verifyGroqKey(apiKey: string): Promise<boolean> {
  return verifyOpenAICompatibleKey(apiKey, 'https://api.groq.com/openai/v1');
}

/** Verify a Gemini API key */
async function verifyGeminiKey(apiKey: string): Promise<boolean> {
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`,
      { signal: AbortSignal.timeout?.(8000) ?? AbortSignal.timeout(8000) }
    );
    return res.ok;
  } catch {
    return false;
  }
}

/** Verify an Anthropic API key */
async function verifyAnthropicKey(apiKey: string): Promise<boolean> {
  try {
    const res = await fetch('https://api.anthropic.com/v1/models', {
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      signal: AbortSignal.timeout?.(8000) ?? AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Verify an OpenAI API key with real server-side checks.
 *
 * Strategy:
 * 1. Try GET /v1/models (fast, works for most key types)
 * 2. If that fails, try POST /v1/chat/completions with max_tokens=1
 *    (catches project-scoped keys `sk-proj-*` and other restricted key types)
 * 3. If the chat endpoint returns 200 or 400 with 'insufficient_quota',
 *    the key is valid but out of credits — still counts as valid.
 */
async function verifyOpenAIKey(apiKey: string): Promise<boolean> {
  // Step 1: Try models endpoint (fast, no cost)
  const modelsOk = await verifyOpenAICompatibleKey(apiKey, 'https://api.openai.com/v1');
  if (modelsOk) return true;

  // Step 2: Fallback — lightweight chat completion (1 token)
  // This works with project-scoped keys (`sk-proj-*`), test keys,
  // and org-scoped keys that may not have /models access.
  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: '.' }],
        max_tokens: 1,
        temperature: 0,
      }),
      signal: AbortSignal.timeout?.(10000) ?? AbortSignal.timeout(10000),
    });

    // 200 = key works and has credits
    if (res.ok) return true;

    // 400 with 'insufficient_quota' = key is valid but out of credits
    // 400 with 'context_length_exceeded' = key works (unlikely with 1 token)
    // 429 = rate limited, but key is valid
    if (res.status === 429) return true;

    if (res.status === 400) {
      const errorBody = await res.text().catch(() => '');
      // 'insufficient_quota' means the key is valid but has no credits left
      // 'invalid_api_key' means the key is bad
      if (errorBody.includes('insufficient_quota') ||
          errorBody.includes('insufficient') ||
          errorBody.includes('rate_limit') ||
          errorBody.includes('deactivated')) {
        return true;
      }
      // Only reject if the key is explicitly flagged as invalid
      // Check for the specific error codes, not the broad 'invalid' string
      // because 'invalid_request_error' appears for many non-auth 400s
      if (errorBody.includes('invalid_api_key') ||
          errorBody.includes('Incorrect API key') ||
          errorBody.includes('no such organization') ||
          errorBody.includes('organization') && errorBody.includes('not found')) {
        return false;
      }
      // Other 400 errors (model not found, content filter, etc.) — key is valid but request failed
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

/** Verify a DeepSeek API key */
async function verifyDeepSeekKey(apiKey: string): Promise<boolean> {
  return verifyOpenAICompatibleKey(apiKey, 'https://api.deepseek.com');
}

/** Verify a Mistral API key */
async function verifyMistralKey(apiKey: string): Promise<boolean> {
  return verifyOpenAICompatibleKey(apiKey, 'https://api.mistral.ai/v1');
}

/** Verify an OpenRouter API key */
async function verifyOpenRouterKey(apiKey: string): Promise<boolean> {
  try {
    const res = await fetch('https://openrouter.ai/api/v1/auth/key', {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout?.(8000) ?? AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Verify a Cohere API key (uses Cohere's compatibility endpoint) */
async function verifyCohereKey(apiKey: string): Promise<boolean> {
  return verifyOpenAICompatibleKey(apiKey, 'https://api.cohere.ai/compatibility/v1');
}

/** Verify an NVIDIA NIM API key */
async function verifyNvidiaKey(apiKey: string): Promise<boolean> {
  try {
    const res = await fetch('https://integrate.api.nvidia.com/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout?.(8000) ?? AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Verify a Together AI API key */
async function verifyTogetherKey(apiKey: string): Promise<boolean> {
  return verifyOpenAICompatibleKey(apiKey, 'https://api.together.xyz/v1');
}

/** Verify an xAI Grok API key */
async function verifyXaiKey(apiKey: string): Promise<boolean> {
  return verifyOpenAICompatibleKey(apiKey, 'https://api.x.ai/v1');
}

/** Verify a Perplexity API key */
async function verifyPerplexityKey(apiKey: string): Promise<boolean> {
  return verifyOpenAICompatibleKey(apiKey, 'https://api.perplexity.ai');
}

// ═══════════════════════════════════════════════════════════════════════════
// Local Provider Checks
// ═══════════════════════════════════════════════════════════════════════════

async function checkOllama(): Promise<{ available: boolean; models: string[] }> {
  const baseUrl = process.env.OLLAMA_BASE_URL || DEFAULT_OLLAMA_URL;
  try {
    const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/api/tags`, {
      signal: AbortSignal.timeout?.(3000) ?? AbortSignal.timeout(3000),
    });
    if (!res.ok) return { available: false, models: [] };
    const data = await res.json();
    const models: string[] = (data.models || []).map((m: any) => m.name || '').filter(Boolean);
    return { available: models.length > 0, models };
  } catch {
    return { available: false, models: [] };
  }
}

async function checkLMStudio(): Promise<{ available: boolean; models: string[] }> {
  // Normalize: strip trailing /v1 or /v1/ if user included it in their env var
  let baseUrl = (process.env.LM_STUDIO_BASE_URL || DEFAULT_LM_STUDIO_URL).replace(/\/+$/, '');
  baseUrl = baseUrl.replace(/\/v1$/, '');
  try {
    const res = await fetch(`${baseUrl}/v1/models`, {
      signal: AbortSignal.timeout?.(3000) ?? AbortSignal.timeout(3000),
    });
    if (!res.ok) return { available: false, models: [] };
    const data = await res.json();
    const models: string[] = (data.data || []).map((m: any) => m.id || '').filter(Boolean);
    return { available: models.length > 0, models };
  } catch {
    return { available: false, models: [] };
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// Helper: verify a single cloud provider
// ═══════════════════════════════════════════════════════════════════════════

type VerifyFn = (key: string) => Promise<boolean>;

async function verifyProvider(
  envVar: string | undefined,
  clientKey: string | undefined,
  verifyFn: VerifyFn,
): Promise<{ configured: boolean; keyPresent: boolean; keyValid: boolean }> {
  const apiKey = envVar || clientKey || '';
  if (!apiKey) {
    return { configured: false, keyPresent: false, keyValid: false };
  }
  const valid = await verifyFn(apiKey).catch(() => false);
  return {
    configured: true,
    keyPresent: true,
    keyValid: valid,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// Route Handlers
// ═══════════════════════════════════════════════════════════════════════════

export async function GET(): Promise<NextResponse> {
  return handleRequest({ keys: {} });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  let body: { keys?: Record<string, string> } = { keys: {} };
  try {
    body = await request.json();
  } catch {
    // No body or invalid JSON — use only env vars
  }
  return handleRequest(body);
}

async function handleRequest(body: { keys?: Record<string, string> }): Promise<NextResponse> {
  const start = Date.now();
  const clientKeys = body.keys || {};

  // Check local providers in parallel
  const [ollamaResult, lmstudioResult] = await Promise.all([
    checkOllama(),
    checkLMStudio(),
  ]);

  // Verify all cloud providers in parallel
  const [
    groqResult, geminiResult, openaiResult, anthropicResult,
    deepseekResult, mistralResult, openrouterResult, cohereResult,
    nvidiaResult, togetherResult, xaiResult, perplexityResult,
  ] = await Promise.all([
    verifyProvider(process.env.GROQ_API_KEY, clientKeys.groq, verifyGroqKey),
    verifyProvider(process.env.GEMINI_API_KEY, clientKeys.gemini, verifyGeminiKey),
    verifyProvider(process.env.OPENAI_API_KEY, clientKeys.openai, verifyOpenAIKey),
    verifyProvider(process.env.ANTHROPIC_API_KEY, clientKeys.anthropic, verifyAnthropicKey),
    verifyProvider(process.env.DEEPSEEK_API_KEY, clientKeys.deepseek, verifyDeepSeekKey),
    verifyProvider(process.env.MISTRAL_API_KEY, clientKeys.mistral, verifyMistralKey),
    verifyProvider(process.env.OPENROUTER_API_KEY, clientKeys.openrouter, verifyOpenRouterKey),
    verifyProvider(process.env.COHERE_API_KEY, clientKeys.cohere, verifyCohereKey),
    verifyProvider(process.env.NVIDIA_NIM_API_KEY, clientKeys.nvidia_nim, verifyNvidiaKey),
    verifyProvider(process.env.TOGETHER_API_KEY, clientKeys.together, verifyTogetherKey),
    verifyProvider(process.env.XAI_API_KEY, clientKeys.xai, verifyXaiKey),
    verifyProvider(process.env.PERPLEXITY_API_KEY, clientKeys.perplexity, verifyPerplexityKey),
  ]);

  return NextResponse.json({
    // Local providers
    ollama: {
      available: ollamaResult.available,
      models: ollamaResult.models,
      status: ollamaResult.available ? 'running' : 'not_running',
    },
    lmstudio: {
      available: lmstudioResult.available,
      models: lmstudioResult.models,
      status: lmstudioResult.available ? 'running' : 'not_running',
    },
    // Cloud providers
    groq: groqResult,
    gemini: geminiResult,
    openai: openaiResult,
    anthropic: anthropicResult,
    deepseek: deepseekResult,
    mistral: mistralResult,
    openrouter: openrouterResult,
    cohere: cohereResult,
    nvidia_nim: nvidiaResult,
    together: togetherResult,
    xai: xaiResult,
    perplexity: perplexityResult,
    // Metadata
    latency: (Date.now() - start) / 1000,
  });
}
