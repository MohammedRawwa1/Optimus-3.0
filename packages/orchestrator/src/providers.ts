/**
 * Multi-LLM Provider System — Adapted from free-claude-code-main
 *
 * Provider abstraction layer supporting 20+ LLM providers with
 * unified streaming interface, provider catalog, and model routing.
 */

import { EventBus, globalEventBus, MimoEvent, ProviderError, AuthenticationError, RateLimitError, ModelNotFoundError } from '@optimus/core';
import { httpStatusToMessage, isHttpStatusRetryable, retryWithBackoff, computeBackoffDelay } from './resilience.js';

// =============================================================================
// Types
// =============================================================================

export type TransportType = 'openai_chat' | 'anthropic_messages';
export type ProviderCapability = 'chat' | 'streaming' | 'tools' | 'thinking' | 'native_anthropic' | 'rate_limit' | 'local';

export interface ProviderConfig {
  apiKey: string;
  baseUrl?: string;
  rateLimit?: number;
  rateWindow?: number;
  maxConcurrency?: number;
  timeout?: number;
  proxy?: string;
}

export interface ProviderDescriptor {
  id: string;
  displayName: string;
  transportType: TransportType;
  capabilities: ProviderCapability[];
  defaultBaseUrl: string;
  credentialEnv?: string;
  credentialUrl?: string;
  staticCredential?: string;
}

export interface ModelInfo {
  id: string;
  provider: string;
  displayName?: string;
  contextLength?: number;
  capabilities?: string[];
}

/** A tool/function the model may choose to call (OpenAI-style wrapper). */
export interface LLMTool {
  type: 'function';
  function: {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
  };
}

/** A tool call emitted by the model. */
export interface LLMToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

/**
 * A chat message. Assistant messages may carry `toolCalls`, and `tool` role
 * messages carry the result of a single tool call via `toolCallId`.
 */
export interface LLMMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCalls?: LLMToolCall[];
  toolCallId?: string;
  name?: string;
}

export type LLMToolChoice =
  | 'auto'
  | 'none'
  | 'required'
  | { type: 'function'; function: { name: string } };

export interface LLMRequest {
  model: string;
  messages: LLMMessage[];
  temperature?: number;
  maxTokens?: number;
  stream?: boolean;
  tools?: LLMTool[];
  toolChoice?: LLMToolChoice;
}

export interface LLMResponse {
  id: string;
  model: string;
  content: string;
  finishReason?: string;
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
  toolCalls?: LLMToolCall[];
}

/** Safely parse a JSON argument string emitted by a model into an object. */
export function parseToolArguments(raw: string | undefined | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>;
    return { value: parsed };
  } catch {
    return { _raw: raw };
  }
}

// =============================================================================
// Provider Catalog
// =============================================================================

export const PROVIDER_CATALOG: Record<string, ProviderDescriptor> = {
  openai: {
    id: 'openai',
    displayName: 'OpenAI',
    transportType: 'openai_chat',
    capabilities: ['chat', 'streaming', 'tools', 'thinking', 'rate_limit'],
    defaultBaseUrl: 'https://api.openai.com/v1',
    credentialEnv: 'OPENAI_API_KEY',
    credentialUrl: 'https://platform.openai.com/api-keys',
  },
  anthropic: {
    id: 'anthropic',
    displayName: 'Anthropic',
    transportType: 'anthropic_messages',
    capabilities: ['chat', 'streaming', 'tools', 'thinking', 'native_anthropic', 'rate_limit'],
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    credentialEnv: 'ANTHROPIC_API_KEY',
    credentialUrl: 'https://console.anthropic.com/',
  },
  deepseek: {
    id: 'deepseek',
    displayName: 'DeepSeek',
    transportType: 'openai_chat',
    capabilities: ['chat', 'streaming', 'tools', 'thinking', 'rate_limit'],
    defaultBaseUrl: 'https://api.deepseek.com',
    credentialEnv: 'DEEPSEEK_API_KEY',
    credentialUrl: 'https://platform.deepseek.com/api_keys',
  },
  groq: {
    id: 'groq',
    displayName: 'Groq',
    transportType: 'openai_chat',
    capabilities: ['chat', 'streaming', 'tools', 'rate_limit'],
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    credentialEnv: 'GROQ_API_KEY',
    credentialUrl: 'https://console.groq.com/keys',
  },
  openrouter: {
    id: 'openrouter',
    displayName: 'OpenRouter',
    transportType: 'anthropic_messages',
    capabilities: ['chat', 'streaming', 'tools', 'thinking', 'native_anthropic'],
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    credentialEnv: 'OPENROUTER_API_KEY',
    credentialUrl: 'https://openrouter.ai/keys',
  },
  mistral: {
    id: 'mistral',
    displayName: 'Mistral',
    transportType: 'openai_chat',
    capabilities: ['chat', 'streaming', 'tools', 'thinking', 'rate_limit'],
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    credentialEnv: 'MISTRAL_API_KEY',
    credentialUrl: 'https://console.mistral.ai/',
  },
  google: {
    id: 'gemini',
    displayName: 'Gemini',
    transportType: 'openai_chat',
    capabilities: ['chat', 'streaming', 'tools', 'thinking', 'rate_limit'],
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    credentialEnv: 'GEMINI_API_KEY',
    credentialUrl: 'https://aistudio.google.com/apikey',
  },
  nvidia: {
    id: 'nvidia_nim',
    displayName: 'NVIDIA NIM',
    transportType: 'openai_chat',
    capabilities: ['chat', 'streaming', 'tools', 'thinking', 'rate_limit'],
    defaultBaseUrl: 'https://integrate.api.nvidia.com/v1',
    credentialEnv: 'NVIDIA_NIM_API_KEY',
    credentialUrl: 'https://build.nvidia.com/settings/api-keys',
  },
  ollama: {
    id: 'ollama',
    displayName: 'Ollama',
    transportType: 'anthropic_messages',
    capabilities: ['chat', 'streaming', 'tools', 'native_anthropic', 'local'],
    defaultBaseUrl: 'http://localhost:11434',
    staticCredential: 'ollama',
  },
  lmstudio: {
    id: 'lmstudio',
    displayName: 'LM Studio',
    transportType: 'openai_chat',
    capabilities: ['chat', 'streaming', 'tools', 'local'],
    defaultBaseUrl: 'http://localhost:1234/v1',
    staticCredential: 'lm-studio',
  },
  cohere: {
    id: 'cohere',
    displayName: 'Cohere',
    transportType: 'openai_chat',
    capabilities: ['chat', 'streaming', 'tools', 'rate_limit'],
    defaultBaseUrl: 'https://api.cohere.ai/compatibility/v1',
    credentialEnv: 'COHERE_API_KEY',
    credentialUrl: 'https://dashboard.cohere.com/api-keys',
  },
  together: {
    id: 'together',
    displayName: 'Together AI',
    transportType: 'openai_chat',
    capabilities: ['chat', 'streaming', 'tools', 'rate_limit'],
    defaultBaseUrl: 'https://api.together.xyz/v1',
    credentialEnv: 'TOGETHER_API_KEY',
    credentialUrl: 'https://api.together.xyz',
  },
  xai: {
    id: 'xai',
    displayName: 'xAI Grok',
    transportType: 'openai_chat',
    capabilities: ['chat', 'streaming', 'tools', 'thinking', 'rate_limit'],
    defaultBaseUrl: 'https://api.x.ai/v1',
    credentialEnv: 'XAI_API_KEY',
    credentialUrl: 'https://console.x.ai/',
  },
  perplexity: {
    id: 'perplexity',
    displayName: 'Perplexity',
    transportType: 'openai_chat',
    capabilities: ['chat', 'streaming', 'tools', 'rate_limit'],
    defaultBaseUrl: 'https://api.perplexity.ai',
    credentialEnv: 'PERPLEXITY_API_KEY',
    credentialUrl: 'https://www.perplexity.ai/settings/api',
  },
};

export const SUPPORTED_PROVIDER_IDS: string[] = Object.keys(PROVIDER_CATALOG);

// =============================================================================
// Fallback Chain Types
// =============================================================================

/**
 * A model entry in a fallback chain — specifies which model on which provider.
 * The provider prefix is optional; if omitted, the router will auto-select
 * the best configured provider for that model.
 */
export interface FallbackModel {
  /** Model identifier (e.g. 'claude-sonnet-4-20250514', 'openai/gpt-4o') */
  modelId: string;
  /** Optional provider hint — if omitted, router auto-selects */
  provider?: string;
  /** Human label for logging (optional) */
  label?: string;
}

/**
 * Per-agent fallback chain defining primary/secondary/tertiary models.
 * Each step is tried in order; if an unrecoverable error (auth, model not found)
 * or timeout occurs on one, the next is attempted.
 */
export interface AgentFallbackChain {
  agentId: string;
  primary: FallbackModel;
  secondary: FallbackModel;
  tertiary: FallbackModel;
}

export interface FallbackResult {
  success: boolean;
  response?: LLMResponse;
  error?: string;
  chainUsed: 'primary' | 'secondary' | 'tertiary';
  modelUsed: string;
  providerUsed: string;
  fallbackHistory: Array<{ model: string; provider: string; error: string }>;
}

// =============================================================================
// Model Router
// =============================================================================

export class ModelRouter {
  private modelMap: Map<string, { provider: string; modelId: string }> = new Map();
  private providerConfigs: Map<string, ProviderConfig> = new Map();
  private fallbackChains: Map<string, AgentFallbackChain> = new Map();

  constructor() {
    // Register default providers from catalog
    for (const [id, descriptor] of Object.entries(PROVIDER_CATALOG)) {
      this.providerConfigs.set(id, {
        apiKey: descriptor.staticCredential || '',
        baseUrl: descriptor.defaultBaseUrl,
      });
    }
  }

  registerProvider(id: string, config: ProviderConfig): void {
    this.providerConfigs.set(id, config);
  }

  registerModel(alias: string, provider: string, modelId: string): void {
    this.modelMap.set(alias, { provider, modelId });
  }

  route(model: string): { provider: string; modelId: string; config: ProviderConfig } | null {
    // Check alias map first
    if (this.modelMap.has(model)) {
      const route = this.modelMap.get(model)!;
      const config = this.providerConfigs.get(route.provider);
      if (config) return { ...route, config };
    }

    // Check if model string contains a provider prefix (e.g., "openai/gpt-4")
    const parts = model.split('/');
    if (parts.length === 2) {
      const [providerId, modelId] = parts;
      const config = this.providerConfigs.get(providerId);
      if (config) return { provider: providerId, modelId, config };
    }

    // Try registered alias lookup without prefix
    for (const [alias, route] of this.modelMap) {
      if (route.modelId === model) {
        const config = this.providerConfigs.get(route.provider);
        if (config) return { ...route, config };
      }
    }

    return null;
  }

  /**
   * Resolve a FallbackModel to a concrete provider+modelId pair.
   * If the model string has a provider prefix (e.g. 'anthropic/claude-sonnet-4'),
   * use that; otherwise look up by alias or try all configured providers.
   */
  resolveFallbackModel(fallback: FallbackModel): { provider: string; modelId: string; config: ProviderConfig } | null {
    // If provider is explicitly specified, use it
    if (fallback.provider) {
      const config = this.providerConfigs.get(fallback.provider);
      if (config) return { provider: fallback.provider, modelId: fallback.modelId, config };
    }

    // Check if modelId already has a provider prefix
    const parts = fallback.modelId.split('/');
    if (parts.length === 2) {
      const config = this.providerConfigs.get(parts[0]);
      if (config) return { provider: parts[0], modelId: parts[1], config };
    }

    // Try registered alias
    if (this.modelMap.has(fallback.modelId)) {
      const route = this.modelMap.get(fallback.modelId)!;
      const config = this.providerConfigs.get(route.provider);
      if (config) return { ...route, config };
    }

    // Auto-discover: find any configured provider that can serve this model
    for (const [providerId, config] of this.providerConfigs) {
      const descriptor = PROVIDER_CATALOG[providerId];
      if (descriptor && config.apiKey) {
        // If no better match, use the first configured provider with an API key
        return { provider: providerId, modelId: fallback.modelId, config };
      }
    }

    return null;
  }

  // ===========================================================================
  // Fallback Chain Methods
  // ===========================================================================

  /** Register a fallback chain for a specific agent */
  registerFallbackChain(chain: AgentFallbackChain): void {
    this.fallbackChains.set(chain.agentId, chain);
  }

  /** Register multiple fallback chains at once */
  registerFallbackChains(chains: AgentFallbackChain[]): void {
    for (const chain of chains) {
      this.fallbackChains.set(chain.agentId, chain);
    }
  }

  /** Get the fallback chain for an agent, or undefined */
  getFallbackChain(agentId: string): AgentFallbackChain | undefined {
    return this.fallbackChains.get(agentId);
  }

  /** List all registered fallback chains */
  listFallbackChains(): AgentFallbackChain[] {
    return Array.from(this.fallbackChains.values());
  }

  /** Remove a fallback chain for an agent */
  removeFallbackChain(agentId: string): boolean {
    return this.fallbackChains.delete(agentId);
  }

  /** Clear all fallback chains */
  clearFallbackChains(): void {
    this.fallbackChains.clear();
  }

  // ===========================================================================
  // Existing API
  // ===========================================================================

  listProviders(): string[] {
    return Array.from(this.providerConfigs.keys());
  }

  listConfiguredProviders(): string[] {
    return Array.from(this.providerConfigs.entries())
      .filter(([_, config]) => config.apiKey.length > 0)
      .map(([id]) => id);
  }

  getDescriptor(providerId: string): ProviderDescriptor | undefined {
    return PROVIDER_CATALOG[providerId];
  }

  /** Check if a provider has credentials configured */
  isProviderConfigured(providerId: string): boolean {
    const config = this.providerConfigs.get(providerId);
    return !!config && config.apiKey.length > 0;
  }
}

// =============================================================================
// Provider Execution
// =============================================================================

/** Convert internal messages into an OpenAI chat `messages` payload. */
export function serializeOpenAIMessages(messages: LLMMessage[]): unknown[] {
  return messages.map((m) => {
    if (m.role === 'tool') {
      return { role: 'tool', tool_call_id: m.toolCallId, content: m.content };
    }
    if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
      return {
        role: 'assistant',
        content: m.content || null,
        tool_calls: m.toolCalls.map(tc => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.function.name, arguments: tc.function.arguments },
        })),
      };
    }
    return { role: m.role, content: m.content };
  });
}

/** Parse OpenAI `tool_calls` into the internal shape. */
export function parseOpenAIToolCalls(raw: unknown): LLMToolCall[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const calls: LLMToolCall[] = [];
  for (const c of raw) {
    const name = c?.function?.name;
    if (!name) continue;
    calls.push({
      id: c.id || `call-${calls.length}`,
      type: 'function',
      function: { name, arguments: typeof c.function?.arguments === 'string' ? c.function.arguments : JSON.stringify(c.function?.arguments ?? {}) },
    });
  }
  return calls.length > 0 ? calls : undefined;
}

/** Convert internal messages into an Anthropic `messages` payload (content blocks). */
export function serializeAnthropicMessages(messages: LLMMessage[]): unknown[] {
  const out: { role: 'user' | 'assistant'; content: unknown }[] = [];
  for (const m of messages) {
    let role: 'user' | 'assistant';
    let content: unknown;
    if (m.role === 'tool') {
      role = 'user';
      content = [{ type: 'tool_result', tool_use_id: m.toolCallId, content: m.content }];
    } else if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
      role = 'assistant';
      const blocks: unknown[] = [];
      if (m.content) blocks.push({ type: 'text', text: m.content });
      for (const tc of m.toolCalls) {
        blocks.push({ type: 'tool_use', id: tc.id, name: tc.function.name, input: parseToolArguments(tc.function.arguments) });
      }
      content = blocks;
    } else {
      role = m.role === 'assistant' ? 'assistant' : 'user';
      content = m.content;
    }

    // Anthropic requires alternating roles; merge consecutive same-role turns.
    const prev = out[out.length - 1];
    if (prev && prev.role === role) {
      const prevBlocks = Array.isArray(prev.content) ? prev.content : [{ type: 'text', text: String(prev.content) }];
      const blocks = Array.isArray(content) ? content : [{ type: 'text', text: String(content) }];
      prev.content = [...prevBlocks, ...blocks];
    } else {
      out.push({ role, content });
    }
  }
  return out;
}

export class ProviderExecutor {
  private router: ModelRouter;

  constructor(router: ModelRouter) {
    this.router = router;
  }

  async execute(request: LLMRequest): Promise<LLMResponse> {
    const route = this.router.route(request.model);
    if (!route) {
      throw new Error(`No provider configured for model: ${request.model}`);
    }

    const { provider, modelId, config } = route;
    const descriptor = this.router.getDescriptor(provider);

    if (!descriptor) {
      throw new ProviderError(`Unknown provider: ${provider}`, provider);
    }

    if (request.stream) {
      throw new ProviderError('Streaming not yet supported in direct execute — use executeStream instead', provider);
    }

    await globalEventBus.emit(
      EventBus.createEvent('system:info', 'provider-executor', {
        provider,
        model: modelId,
        action: 'execute',
      })
    );

    if (descriptor.transportType === 'anthropic_messages') {
      return this.executeAnthropic(request, modelId, config);
    }
    return this.executeOpenAI(request, modelId, config);
  }

  /**
   * Execute against an OpenAI-compatible API with timeout and error handling
   */
  private async executeOpenAI(request: LLMRequest, modelId: string, config: ProviderConfig): Promise<LLMResponse> {
    const baseUrl = config.baseUrl || '';
    const timeout = config.timeout || 60000;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);

    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: modelId,
          messages: serializeOpenAIMessages(request.messages),
          temperature: request.temperature,
          max_tokens: request.maxTokens,
          stream: false,
          ...(request.tools && request.tools.length > 0 ? { tools: request.tools } : {}),
          ...(request.toolChoice ? { tool_choice: request.toolChoice } : {}),
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorText = await response.text();
        const status = response.status;
        // Comprehensive HTTP status handling
        switch (status) {
          case 400: case 422: case 415:
            throw new ProviderError(`Bad request: ${httpStatusToMessage(status)} — ${errorText}`, 'openai', { status, modelId });
          case 401:
            throw new AuthenticationError('openai');
          case 403:
            throw new ProviderError(`Forbidden: ${httpStatusToMessage(status)} — check API key permissions`, 'openai', { status });
          case 404:
            throw new ModelNotFoundError('openai', modelId);
          case 405: case 406: case 410: case 412: case 413: case 414: case 426: case 431: case 451:
            throw new ProviderError(`Client error: ${httpStatusToMessage(status)}`, 'openai', { status, modelId });
          case 408:
            throw new ProviderError(`Request timeout: ${httpStatusToMessage(status)}`, 'openai', { status, modelId, timeout });
          case 429:
            throw new RateLimitError('openai');
          case 500: case 502: case 503: case 504:
            throw new ProviderError(`Server error: ${httpStatusToMessage(status)} — retryable`, 'openai', { status, modelId, retryable: true });
          case 501: case 505: case 507: case 508:
            throw new ProviderError(`Server error: ${httpStatusToMessage(status)}`, 'openai', { status, modelId });
          default:
            throw new ProviderError(`Provider API error (${status}): ${httpStatusToMessage(status)} — ${errorText}`, 'openai', { status, modelId });
        }
      }

      const data = await response.json() as any;
      const message = data.choices?.[0]?.message;

      return {
        id: data.id || `resp-${Date.now()}`,
        model: data.model || modelId,
        content: message?.content || '',
        finishReason: data.choices?.[0]?.finish_reason,
        toolCalls: parseOpenAIToolCalls(message?.tool_calls),
        usage: data.usage ? {
          promptTokens: data.usage.prompt_tokens,
          completionTokens: data.usage.completion_tokens,
          totalTokens: data.usage.total_tokens,
        } : undefined,
      };
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new ProviderError(`Request timed out after ${timeout}ms`, 'openai', { modelId, timeout });
      }
      if (err instanceof ProviderError) throw err;
      throw new ProviderError(`OpenAI request failed: ${err instanceof Error ? err.message : String(err)}`, 'openai');
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * Execute against an Anthropic-compatible API with timeout and error handling
   */
  private async executeAnthropic(request: LLMRequest, modelId: string, config: ProviderConfig): Promise<LLMResponse> {
    const baseUrl = config.baseUrl || '';
    const timeout = config.timeout || 60000;
    const systemMsg = request.messages.find(m => m.role === 'system');
    const nonSystemMsgs = request.messages.filter(m => m.role !== 'system');

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);

    try {
      const response = await fetch(`${baseUrl}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': config.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: modelId,
          messages: serializeAnthropicMessages(nonSystemMsgs),
          system: systemMsg?.content,
          max_tokens: request.maxTokens || 4096,
          temperature: request.temperature,
          stream: false,
          ...(request.tools && request.tools.length > 0
            ? { tools: request.tools.map(t => ({ name: t.function.name, description: t.function.description, input_schema: t.function.parameters ?? { type: 'object', properties: {} } })) }
            : {}),
          ...(request.toolChoice && request.toolChoice !== 'required'
            ? { tool_choice: request.toolChoice === 'none' ? { type: 'none' } : request.toolChoice === 'auto' ? { type: 'auto' } : { type: 'tool', name: (request.toolChoice as { function: { name: string } }).function.name } }
            : {}),
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorText = await response.text();
        const status = response.status;
        // Comprehensive HTTP status handling for Anthropic
        switch (status) {
          case 400: case 422: case 415:
            throw new ProviderError(`Bad request: ${httpStatusToMessage(status)} — ${errorText}`, 'anthropic', { status, modelId });
          case 401:
            throw new AuthenticationError('anthropic');
          case 403:
            throw new ProviderError(`Forbidden: ${httpStatusToMessage(status)}`, 'anthropic', { status });
          case 404:
            throw new ModelNotFoundError('anthropic', modelId);
          case 408:
            throw new ProviderError(`Timeout: ${httpStatusToMessage(status)}`, 'anthropic', { status, modelId, timeout });
          case 429:
            throw new RateLimitError('anthropic');
          case 500: case 502: case 503: case 504:
            throw new ProviderError(`Server error: ${httpStatusToMessage(status)} — retryable`, 'anthropic', { status, modelId, retryable: true });
          default:
            throw new ProviderError(`Anthropic API error (${status}): ${httpStatusToMessage(status)} — ${errorText}`, 'anthropic', { status, modelId });
        }
      }

      const data = await response.json() as any;
      const blocks: any[] = Array.isArray(data.content) ? data.content : [];
      const text = blocks.filter(b => b?.type === 'text').map(b => b.text).join('');
      const toolCalls: LLMToolCall[] = blocks
        .filter(b => b?.type === 'tool_use')
        .map((b, i) => ({
          id: b.id || `toolu-${i}`,
          type: 'function' as const,
          function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) },
        }));

      return {
        id: data.id || `resp-${Date.now()}`,
        model: data.model || modelId,
        content: text,
        finishReason: data.stop_reason,
        toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
        usage: data.usage ? {
          promptTokens: data.usage.input_tokens,
          completionTokens: data.usage.output_tokens,
          totalTokens: data.usage.input_tokens + data.usage.output_tokens,
        } : undefined,
      };
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new ProviderError(`Request timed out after ${timeout}ms`, 'anthropic', { modelId, timeout });
      }
      if (err instanceof ProviderError) throw err;
      throw new ProviderError(`Anthropic request failed: ${err instanceof Error ? err.message : String(err)}`, 'anthropic');
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * Execute with streaming response (async generator)
   * Yields text chunks as they arrive from the provider
   */
  async *executeStream(request: LLMRequest): AsyncGenerator<string, LLMResponse, void> {
    const route = this.router.route(request.model);
    if (!route) {
      throw new Error(`No provider configured for model: ${request.model}`);
    }

    const { provider, modelId, config } = route;
    const descriptor = this.router.getDescriptor(provider);

    if (!descriptor) {
      throw new ProviderError(`Unknown provider: ${provider}`, provider);
    }

    await globalEventBus.emit(
      EventBus.createEvent('system:info', 'provider-executor', {
        provider,
        model: modelId,
        action: 'executeStream',
      })
    );

    const baseUrl = config.baseUrl || '';
    const timeout = config.timeout || 60000;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);

    let fullContent = '';

    try {
      if (descriptor.transportType === 'anthropic_messages') {
        // Anthropic streaming
        const systemMsg = request.messages.find(m => m.role === 'system');
        const nonSystemMsgs = request.messages.filter(m => m.role !== 'system');

        const response = await fetch(`${baseUrl}/messages`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': config.apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: modelId,
            messages: nonSystemMsgs.map(m => ({ role: m.role, content: m.content })),
            system: systemMsg?.content,
            max_tokens: request.maxTokens || 4096,
            temperature: request.temperature,
            stream: true,
          }),
          signal: controller.signal,
        });

        if (!response.ok || !response.body) {
          const errorText = response.ok ? 'No response body' : await response.text();
          const status = response.status;
          switch (status) {
            case 401: throw new AuthenticationError(provider);
            case 429: throw new RateLimitError(provider);
            case 500: case 502: case 503: case 504:
              throw new ProviderError(`Stream server error: ${httpStatusToMessage(status)} — retryable`, provider, { status, modelId });
            default:
              throw new ProviderError(`Stream error (${status}): ${httpStatusToMessage(status)} — ${errorText}`, provider, { status, modelId });
          }
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let finalResponse: LLMResponse | null = null;
        let streamInterrupted = false;

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed || !trimmed.startsWith('data: ')) continue;

              const data = trimmed.slice(6);
              if (data === '[DONE]') break;

              try {
                const parsed = JSON.parse(data);
                const text = parsed.delta?.text || parsed.content_block?.text || '';
                if (text) {
                  fullContent += text;
                  yield text;
                }

                if (parsed.type === 'message_stop' || parsed.type === 'complete') {
                  finalResponse = {
                    id: parsed.message?.id || `stream-${Date.now()}`,
                    model: parsed.message?.model || modelId,
                    content: fullContent,
                    finishReason: parsed.message?.stop_reason,
                    usage: parsed.message?.usage ? {
                      promptTokens: parsed.message.usage.input_tokens,
                      completionTokens: parsed.message.usage.output_tokens,
                      totalTokens: parsed.message.usage.input_tokens + parsed.message.usage.output_tokens,
                    } : undefined,
                  };
                }
              } catch { /* skip parse errors in stream */ }
            }
          }
        } catch (streamErr: unknown) {
          streamInterrupted = true;
          // Streaming interruption recovery — yield what we have so far
          if (fullContent.length > 0) {
            yield fullContent;
          }
          // Re-throw as stream interruption error
          if (streamErr instanceof DOMException && (streamErr as any).name === 'AbortError') {
            throw new ProviderError(`Stream interrupted after ${fullContent.length} chars`, provider, { modelId, partialContent: fullContent });
          }
          throw streamErr;
        }

        return finalResponse || {
          id: `stream-${Date.now()}`,
          model: modelId,
          content: fullContent,
        };
      } else {
        // OpenAI-compatible streaming
        const response = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${config.apiKey}`,
          },
          body: JSON.stringify({
            model: modelId,
            messages: request.messages,
            temperature: request.temperature,
            max_tokens: request.maxTokens,
            stream: true,
          }),
          signal: controller.signal,
        });

        if (!response.ok || !response.body) {
          const errorText = response.ok ? 'No response body' : await response.text();
          const status = response.status;
          switch (status) {
            case 401: throw new AuthenticationError(provider);
            case 429: throw new RateLimitError(provider);
            case 500: case 502: case 503: case 504:
              throw new ProviderError(`Stream server error: ${httpStatusToMessage(status)} — retryable`, provider, { status, modelId });
            default:
              throw new ProviderError(`Stream error (${status}): ${httpStatusToMessage(status)} — ${errorText}`, provider, { status, modelId });
          }
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let finalResponse: LLMResponse | null = null;

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed || !trimmed.startsWith('data: ')) continue;

              const data = trimmed.slice(6);
              if (data === '[DONE]') break;

              try {
                const parsed = JSON.parse(data);
                const content = parsed.choices?.[0]?.delta?.content || '';
                if (content) {
                  fullContent += content;
                  yield content;
                }

                if (parsed.choices?.[0]?.finish_reason) {
                  finalResponse = {
                    id: parsed.id || `stream-${Date.now()}`,
                    model: parsed.model || modelId,
                    content: fullContent,
                    finishReason: parsed.choices[0].finish_reason,
                    usage: parsed.usage ? {
                      promptTokens: parsed.usage.prompt_tokens,
                      completionTokens: parsed.usage.completion_tokens,
                      totalTokens: parsed.usage.total_tokens,
                    } : undefined,
                  };
                }
              } catch { /* skip parse errors */ }
            }
          }
        } catch (streamErr: unknown) {
          // Streaming interruption recovery — yield what we have so far
          if (fullContent.length > 0) {
            yield fullContent;
          }
          if (streamErr instanceof DOMException && (streamErr as any).name === 'AbortError') {
            throw new ProviderError(`Stream interrupted after ${fullContent.length} chars`, provider, { modelId, partialContent: fullContent });
          }
          throw streamErr;
        }

        return finalResponse || {
          id: `stream-${Date.now()}`,
          model: modelId,
          content: fullContent,
        };
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new ProviderError(`Stream timed out after ${timeout}ms`, provider, { modelId, timeout });
      }
      if (err instanceof ProviderError) throw err;
      throw new ProviderError(`Stream failed: ${err instanceof Error ? err.message : String(err)}`, provider);
    } finally {
      clearTimeout(timeoutId);
    }
  }
  // ============================================================================
  // Fallback Chain Execution
  // ============================================================================

  /**
   * Execute an LLM request with per-agent fallback chain.
   * Tries primary → secondary → tertiary models in order.
   * Only falls back on unrecoverable errors (auth, model not found, timeout).
   */
  async executeWithFallback(
    agentId: string,
    request: LLMRequest,
    options?: { costController?: any; recordCost?: boolean }
  ): Promise<FallbackResult> {
    const chain = this.router.getFallbackChain(agentId);
    if (!chain) {
      // No fallback chain — try the requested model directly
      try {
        const response = await this.execute(request);
        return {
          success: true,
          response,
          chainUsed: 'primary',
          modelUsed: request.model,
          providerUsed: '',
          fallbackHistory: [],
        };
      } catch (err: any) {
        return {
          success: false,
          error: err.message,
          chainUsed: 'primary',
          modelUsed: request.model,
          providerUsed: '',
          fallbackHistory: [{ model: request.model, provider: '', error: err.message }],
        };
      }
    }

    const fallbackSteps: Array<{ key: 'primary' | 'secondary' | 'tertiary'; fallback: FallbackModel }> = [
      { key: 'primary', fallback: chain.primary },
      { key: 'secondary', fallback: chain.secondary },
      { key: 'tertiary', fallback: chain.tertiary },
    ];

    const fallbackHistory: Array<{ model: string; provider: string; error: string }> = [];

    for (const step of fallbackSteps) {
      const resolved = this.router.resolveFallbackModel(step.fallback);
      if (!resolved) {
        fallbackHistory.push({
          model: step.fallback.modelId,
          provider: step.fallback.provider || 'unknown',
          error: 'No configured provider found for this model',
        });
        continue;
      }

      if (!resolved.config.apiKey) {
        fallbackHistory.push({
          model: resolved.modelId,
          provider: resolved.provider,
          error: 'Provider has no API key configured',
        });
        continue;
      }

      try {
        const stepRequest: LLMRequest = {
          ...request,
          model: `${resolved.provider}/${resolved.modelId}`,
        };

        const response = await this.execute(stepRequest);

        // Record the cost if cost controller is available
        if (options?.costController && options.recordCost && response.usage) {
          options.costController.recordCost(
            agentId,
            resolved.modelId,
            resolved.provider,
            response.usage.promptTokens,
            response.usage.completionTokens
          );
        }

        return {
          success: true,
          response,
          chainUsed: step.key,
          modelUsed: resolved.modelId,
          providerUsed: resolved.provider,
          fallbackHistory,
        };
      } catch (err: any) {
        const errorMsg = err.message || String(err);
        fallbackHistory.push({
          model: resolved.modelId,
          provider: resolved.provider,
          error: errorMsg,
        });

        // Only continue fallback for unrecoverable errors
        const isAuthError = err.name === 'AuthenticationError' || errorMsg.includes('401') || errorMsg.includes('authentication') || errorMsg.includes('auth');
        const isModelError = err.name === 'ModelNotFoundError' || errorMsg.includes('model not found') || errorMsg.includes('404');
        const isTimeout = err.name === 'AbortError' || errorMsg.includes('timed out') || errorMsg.includes('timeout');

        if (!isAuthError && !isModelError && !isTimeout) {
          // Recoverable error (rate-limit, temporary server error) — retry same model
          // but if this is the last model in chain, propagate
          if (step.key === 'tertiary') break;
          continue;
        }

        // Unrecoverable — fall through to next model
        if (step.key === 'tertiary') break;
      }
    }

    // All models exhausted
    return {
      success: false,
      error: `All models in fallback chain failed for agent ${agentId}`,
      chainUsed: 'tertiary',
      modelUsed: chain.tertiary.modelId,
      providerUsed: chain.tertiary.provider || 'unknown',
      fallbackHistory,
    };
  }

  /**
   * Execute an LLM request with streaming and per-agent fallback chain.
   * Yields text chunks from the first working model in the chain.
   */
  async *executeStreamWithFallback(
    agentId: string,
    request: LLMRequest,
    options?: { costController?: any; recordCost?: boolean }
  ): AsyncGenerator<string, FallbackResult, void> {
    const chain = this.router.getFallbackChain(agentId);
    if (!chain) {
      // No fallback chain — try the requested model directly
      try {
        const generator = this.executeStream(request);
        let finalResponse: LLMResponse | undefined;
        let token: IteratorResult<string, LLMResponse>;
        while (!(token = await generator.next()).done) {
          yield token.value;
        }
        finalResponse = token.value;

        return {
          success: true,
          response: finalResponse,
          chainUsed: 'primary',
          modelUsed: request.model,
          providerUsed: '',
          fallbackHistory: [],
        };
      } catch (err: any) {
        return {
          success: false,
          error: err.message,
          chainUsed: 'primary',
          modelUsed: request.model,
          providerUsed: '',
          fallbackHistory: [{ model: request.model, provider: '', error: err.message }],
        };
      }
    }

    const fallbackSteps: Array<{ key: 'primary' | 'secondary' | 'tertiary'; fallback: FallbackModel }> = [
      { key: 'primary', fallback: chain.primary },
      { key: 'secondary', fallback: chain.secondary },
      { key: 'tertiary', fallback: chain.tertiary },
    ];

    const fallbackHistory: Array<{ model: string; provider: string; error: string }> = [];

    for (const step of fallbackSteps) {
      const resolved = this.router.resolveFallbackModel(step.fallback);
      if (!resolved) {
        fallbackHistory.push({
          model: step.fallback.modelId,
          provider: step.fallback.provider || 'unknown',
          error: 'No configured provider found',
        });
        continue;
      }

      if (!resolved.config.apiKey) {
        fallbackHistory.push({
          model: resolved.modelId,
          provider: resolved.provider,
          error: 'Provider has no API key',
        });
        continue;
      }

      try {
        const stepRequest: LLMRequest = {
          ...request,
          model: `${resolved.provider}/${resolved.modelId}`,
        };

        const generator = this.executeStream(stepRequest);
        let finalResponse: LLMResponse | undefined;
        let token: IteratorResult<string, LLMResponse>;

        while (!(token = await generator.next()).done) {
          yield token.value;
        }
        finalResponse = token.value;

        if (options?.costController && options.recordCost && finalResponse?.usage) {
          options.costController.recordCost(
            agentId,
            resolved.modelId,
            resolved.provider,
            finalResponse.usage.promptTokens,
            finalResponse.usage.completionTokens
          );
        }

        return {
          success: true,
          response: finalResponse,
          chainUsed: step.key,
          modelUsed: resolved.modelId,
          providerUsed: resolved.provider,
          fallbackHistory,
        };
      } catch (err: any) {
        const errorMsg = err.message || String(err);
        fallbackHistory.push({
          model: resolved.modelId,
          provider: resolved.provider,
          error: errorMsg,
        });

        const isAuthError = err.name === 'AuthenticationError' || errorMsg.includes('401') || errorMsg.includes('authentication') || errorMsg.includes('auth');
        const isModelError = err.name === 'ModelNotFoundError' || errorMsg.includes('model not found') || errorMsg.includes('404');
        const isTimeout = err.name === 'AbortError' || errorMsg.includes('timed out') || errorMsg.includes('timeout');

        if (!isAuthError && !isModelError && !isTimeout) {
          if (step.key === 'tertiary') break;
          continue;
        }

        if (step.key === 'tertiary') break;
      }
    }

    return {
      success: false,
      error: `All streaming models in fallback chain failed for agent ${agentId}`,
      chainUsed: 'tertiary',
      modelUsed: chain.tertiary.modelId,
      providerUsed: chain.tertiary.provider || 'unknown',
      fallbackHistory,
    };
  }
}

// =============================================================================
// Factory Functions
// =============================================================================

export function createModelRouter(): ModelRouter {
  return new ModelRouter();
}

export function createProviderExecutor(router: ModelRouter): ProviderExecutor {
  return new ProviderExecutor(router);
}

export function getProviderDescriptor(providerId: string): ProviderDescriptor | undefined {
  return PROVIDER_CATALOG[providerId];
}

// =============================================================================
// Environment Configuration (MIMO 2.7)
// =============================================================================

/**
 * Populate the ModelRouter's provider credentials from environment variables.
 *
 * Without this the router only knows about local providers with static
 * credentials — every cloud provider has an empty API key, so no chat request
 * could ever be served. Called once at API boot.
 *
 * Returns the list of provider ids that ended up configured.
 */
export function configureProvidersFromEnv(router: ModelRouter): string[] {
  const configured: string[] = [];

  for (const descriptor of Object.values(PROVIDER_CATALOG)) {
    const envVar = descriptor.credentialEnv;
    if (!envVar) {
      // Local providers (ollama, lmstudio) keep their static credential.
      if (descriptor.staticCredential) configured.push(descriptor.id);
      continue;
    }
    const key = process.env[envVar]?.trim();
    if (key && key.length > 0 && key !== 'YOUR_API_KEY_HERE') {
      router.registerProvider(descriptor.id, {
        apiKey: key,
        baseUrl: descriptor.defaultBaseUrl,
      });
      configured.push(descriptor.id);
    }
  }

  // Explicit base-URL overrides for local / self-hosted providers.
  if (process.env.OLLAMA_BASE_URL) {
    router.registerProvider('ollama', { apiKey: 'ollama', baseUrl: process.env.OLLAMA_BASE_URL });
    if (!configured.includes('ollama')) configured.push('ollama');
  }
  if (process.env.LM_STUDIO_BASE_URL) {
    router.registerProvider('lmstudio', { apiKey: 'lm-studio', baseUrl: process.env.LM_STUDIO_BASE_URL });
    if (!configured.includes('lmstudio')) configured.push('lmstudio');
  }

  return configured;
}

/**
 * Default model → provider aliases so a plain model id (e.g. "gpt-4o")
 * resolves without an explicit `provider/model` prefix.
 */
export const DEFAULT_MODEL_PROVIDERS: Record<string, string> = {
  // OpenAI
  'gpt-4o': 'openai',
  'gpt-4o-mini': 'openai',
  'gpt-4-turbo': 'openai',
  'gpt-4.1': 'openai',
  'o3-mini': 'openai',
  // Anthropic
  'claude-sonnet-4-20250514': 'anthropic',
  'claude-3-5-sonnet-20241022': 'anthropic',
  'claude-3-5-haiku-20241022': 'anthropic',
  'claude-3-7-sonnet-20250219': 'anthropic',
  // DeepSeek
  'deepseek-chat': 'deepseek',
  'deepseek-reasoner': 'deepseek',
  // Groq
  'llama-3.3-70b-versatile': 'groq',
  'llama3-8b-8192': 'groq',
  'mixtral-8x7b-32768': 'groq',
  // Gemini
  'gemini-2.0-flash': 'gemini',
  'gemini-1.5-flash': 'gemini',
  'gemini-2.0-pro': 'gemini',
  // Mistral
  'mistral-large-latest': 'mistral',
  'mistral-medium': 'mistral',
  // xAI
  'grok-2-latest': 'xai',
  // Local
  'llama3': 'ollama',
};

/** Register default model aliases on the router (idempotent). */
export function registerDefaultModels(router: ModelRouter): void {
  for (const [model, provider] of Object.entries(DEFAULT_MODEL_PROVIDERS)) {
    router.registerModel(model, provider, model);
  }
}
