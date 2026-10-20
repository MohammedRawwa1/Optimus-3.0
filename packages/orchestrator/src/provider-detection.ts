/**
 * Provider Auto-Detection — Auto-detect available LLM providers
 *
 * Adapted from free-claude-code-main/api/detection.py patterns.
 * Detects configured providers, available models, and request types.
 */

// =============================================================================
// Types
// =============================================================================

export interface DetectedProvider {
  id: string;
  displayName: string;
  configured: boolean;
  models: string[];
  endpoint: string;
  type: 'cloud' | 'local';
  status: 'available' | 'unavailable' | 'unconfigured';
}

export interface DetectionResult {
  providers: DetectedProvider[];
  defaultProvider: string | null;
  totalAvailable: number;
  timestamp: string;
}

// =============================================================================
// Provider Detection
// =============================================================================

const PROVIDER_ENDPOINTS: Record<string, { url: string; type: 'cloud' | 'local'; defaultModels: string[] }> = {
  openai: { url: 'https://api.openai.com/v1/models', type: 'cloud', defaultModels: ['gpt-4o', 'gpt-4o-mini', 'gpt-4-turbo'] },
  anthropic: { url: 'https://api.anthropic.com/v1/models', type: 'cloud', defaultModels: ['claude-sonnet-4-20250514', 'claude-3-5-haiku-20241022'] },
  deepseek: { url: 'https://api.deepseek.com/models', type: 'cloud', defaultModels: ['deepseek-chat', 'deepseek-reasoner'] },
  groq: { url: 'https://api.groq.com/openai/v1/models', type: 'cloud', defaultModels: ['llama-3.3-70b-versatile', 'mixtral-8x7b-32768'] },
  openrouter: { url: 'https://openrouter.ai/api/v1/models', type: 'cloud', defaultModels: ['openai/gpt-4o', 'anthropic/claude-sonnet-4'] },
  mistral: { url: 'https://api.mistral.ai/v1/models', type: 'cloud', defaultModels: ['mistral-large-latest', 'mistral-medium'] },
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/models', type: 'cloud', defaultModels: ['gemini-2.0-flash', 'gemini-2.0-pro'] },
  nvidia_nim: { url: 'https://integrate.api.nvidia.com/v1/models', type: 'cloud', defaultModels: ['meta/llama-3.1-8b-instruct', 'mistralai/mistral-7b-instruct-v0.3'] },
  cohere: { url: 'https://api.cohere.ai/v1/models', type: 'cloud', defaultModels: ['command-r-plus', 'command-r'] },
  ollama: { url: 'http://localhost:11434/api/tags', type: 'local', defaultModels: ['llama3', 'mistral', 'codellama'] },
  lmstudio: { url: 'http://localhost:1234/v1/models', type: 'local', defaultModels: ['local-model'] },
};

// =============================================================================
// Auto-Detection
// =============================================================================

export class ProviderDetector {
  private apiKeys: Map<string, string>;
  private endpoints: Map<string, string>;

  constructor() {
    this.apiKeys = new Map();
    this.endpoints = new Map();

    // Auto-detect API keys from environment
    const keyMap: Record<string, string> = {
      openai: 'OPENAI_API_KEY',
      anthropic: 'ANTHROPIC_API_KEY',
      deepseek: 'DEEPSEEK_API_KEY',
      groq: 'GROQ_API_KEY',
      openrouter: 'OPENROUTER_API_KEY',
      mistral: 'MISTRAL_API_KEY',
      gemini: 'GEMINI_API_KEY',
      nvidia_nim: 'NVIDIA_NIM_API_KEY',
      cohere: 'COHERE_API_KEY',
    };

    for (const [providerId, envVar] of Object.entries(keyMap)) {
      const key = process.env[envVar];
      if (key) {
        this.apiKeys.set(providerId, key);
      }
    }
  }

  /**
   * Register a custom base URL for a provider
   */
  setEndpoint(providerId: string, url: string): void {
    this.endpoints.set(providerId, url);
  }

  /**
   * Detect all available providers
   */
  async detectAll(timeoutMs = 5000): Promise<DetectionResult> {
    const providers: DetectedProvider[] = [];

    for (const [id, info] of Object.entries(PROVIDER_ENDPOINTS)) {
      const apiKey = this.apiKeys.get(id);
      const endpoint = this.endpoints.get(id) || info.url;

      if (!apiKey && info.type === 'cloud') {
        providers.push({
          id,
          displayName: id.charAt(0).toUpperCase() + id.slice(1),
          configured: false,
          models: info.defaultModels,
          endpoint,
          type: info.type,
          status: 'unconfigured',
        });
        continue;
      }

      if (info.type === 'local') {
        // Local providers are always 'available' if they respond
        const available = await this.pingEndpoint(endpoint, timeoutMs, id);
        providers.push({
          id,
          displayName: id === 'lmstudio' ? 'LM Studio' : 'Ollama',
          configured: true,
          models: info.defaultModels,
          endpoint,
          type: 'local',
          status: available ? 'available' : 'unavailable',
        });
        continue;
      }

      // Cloud provider with API key — check availability
      const available = await this.pingEndpoint(endpoint, timeoutMs, id, apiKey!);
      providers.push({
        id,
        displayName: id.charAt(0).toUpperCase() + id.slice(1),
        configured: true,
        models: info.defaultModels,
        endpoint,
        type: 'cloud',
        status: available ? 'available' : 'unavailable',
      });
    }

    const available = providers.filter((p) => p.status === 'available');
    const defaultProvider = available.length > 0 ? available[0].id : null;

    return {
      providers,
      defaultProvider,
      totalAvailable: available.length,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Quick detection (no network calls)
   */
  detectLocal(): DetectedProvider[] {
    const result: DetectedProvider[] = [];

    for (const [id, info] of Object.entries(PROVIDER_ENDPOINTS)) {
      const apiKey = this.apiKeys.get(id);

      if (info.type === 'local') {
        result.push({
          id,
          displayName: id === 'lmstudio' ? 'LM Studio' : 'Ollama',
          configured: true,
          models: info.defaultModels,
          endpoint: info.url,
          type: 'local',
          status: 'available',
        });
      } else if (apiKey) {
        result.push({
          id,
          displayName: id.charAt(0).toUpperCase() + id.slice(1),
          configured: true,
          models: info.defaultModels,
          endpoint: info.url,
          type: 'cloud',
          status: 'available',
        });
      } else {
        result.push({
          id,
          displayName: id.charAt(0).toUpperCase() + id.slice(1),
          configured: false,
          models: info.defaultModels,
          endpoint: info.url,
          type: 'cloud',
          status: 'unconfigured',
        });
      }
    }

    return result;
  }

  /**
   * Detect request types (adapted from free-claude-code-main detection patterns)
   */
  detectRequestType(messages: Array<{ role: string; content: string }>, maxTokens?: number): string {
    if (!messages || messages.length === 0) return 'unknown';

    // Quota check: single message, max_tokens=1, content contains "quota"
    if (messages.length === 1 && maxTokens === 1) {
      const content = messages[0].content.toLowerCase();
      if (content.includes('quota')) return 'quota-check';
    }

    // Title generation: system prompt with title instructions
    const systemMsg = messages.find((m) => m.role === 'system');
    if (systemMsg) {
      const sys = systemMsg.content.toLowerCase();
      if (sys.includes('title') && sys.includes('extract')) return 'title-generation';
      if (sys.includes('sentence-case title') || (sys.includes('return json') && sys.includes('coding session'))) {
        return 'title-generation';
      }
    }

    // Code generation: has user message with code-related content
    const userMsgs = messages.filter((m) => m.role === 'user');
    for (const msg of userMsgs) {
      const content = msg.content.toLowerCase();
      if (content.includes('```') || content.includes('function') || content.includes('class ')) {
        return 'code-generation';
      }
    }

    return 'general-chat';
  }

  /**
   * Detect prefix/prefill in messages (first user message)
   */
  detectPrefix(messages: Array<{ role: string; content: string }>): string {
    const firstUser = messages.find((m) => m.role === 'user');
    if (!firstUser) return '';
    // Return the first 200 chars as prefix
    return firstUser.content.slice(0, 200);
  }

  /**
   * Ping a provider endpoint to check availability
   */
  private async pingEndpoint(url: string, timeoutMs: number, providerId: string, apiKey?: string): Promise<boolean> {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);

      const headers: Record<string, string> = {};
      if (apiKey) {
        headers['Authorization'] = `Bearer ${apiKey}`;
      }

      // Check based on provider type
      if (providerId === 'ollama') {
        // Ollama uses a different model listing endpoint
        const ollamaUrl = url; // Already /api/tags
        const response = await fetch(ollamaUrl, { signal: controller.signal });
        clearTimeout(timeout);
        return response.ok;
      }

      const response = await fetch(url, { headers, signal: controller.signal });
      clearTimeout(timeout);
      return response.ok;
    } catch {
      return false;
    }
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createProviderDetector(): ProviderDetector {
  return new ProviderDetector();
}
