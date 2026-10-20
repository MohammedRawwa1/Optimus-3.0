/**
 * @optimus/ui — API Key Utilities
 *
 * API keys can be configured either:
 * 1. In the browser UI (Settings page) → stored in localStorage under 'mimo_api_keys'
 * 2. Via environment variables (.env file) → loaded server-side
 *
 * This module provides client-side helpers for checking key status
 * and a canonical PROVIDERS constant as the single source of truth.
 */

const STORAGE_KEY = 'mimo_api_keys';

/** Provider metadata */
export interface ProviderInfo {
  id: string;
  label: string;
  envVar: string;
  placeholder: string;
  docsUrl: string;
  icon: string;
  models: string[];
}

/** Canonical list of supported LLM providers — single source of truth */
export const PROVIDERS: ProviderInfo[] = [
  { id: 'anthropic', label: 'Anthropic', envVar: 'ANTHROPIC_API_KEY', placeholder: 'sk-ant-...', docsUrl: 'https://console.anthropic.com/', icon: '◈', models: ['Claude Opus 4', 'Claude Sonnet 4', 'Claude Haiku'] },
  { id: 'openai', label: 'OpenAI', envVar: 'OPENAI_API_KEY', placeholder: 'sk-...', docsUrl: 'https://platform.openai.com/api-keys', icon: '▸', models: ['GPT-4o', 'GPT-4o Mini', 'GPT-4.1'] },
  { id: 'deepseek', label: 'DeepSeek', envVar: 'DEEPSEEK_API_KEY', placeholder: 'sk-...', docsUrl: 'https://platform.deepseek.com/api_keys', icon: '○', models: ['DeepSeek V3', 'DeepSeek R1'] },
  { id: 'groq', label: 'Groq', envVar: 'GROQ_API_KEY', placeholder: 'gsk_...', docsUrl: 'https://console.groq.com/keys', icon: '◇', models: ['Llama 3.1', 'Mixtral 8x7B'] },
  { id: 'gemini', label: 'Gemini', envVar: 'GEMINI_API_KEY', placeholder: 'AIza...', docsUrl: 'https://aistudio.google.com/app/apikey', icon: '◈', models: ['Gemini 2.0 Flash', 'Gemini 2.0 Pro'] },
  { id: 'mistral', label: 'Mistral', envVar: 'MISTRAL_API_KEY', placeholder: 'Lx...', docsUrl: 'https://console.mistral.ai/', icon: '◆', models: ['Mistral Large', 'Mistral Medium'] },
  { id: 'openrouter', label: 'OpenRouter', envVar: 'OPENROUTER_API_KEY', placeholder: 'sk-or-...', docsUrl: 'https://openrouter.ai/keys', icon: '◎', models: ['GPT-4o', 'Claude Sonnet 4'] },
  { id: 'cohere', label: 'Cohere', envVar: 'COHERE_API_KEY', placeholder: '...', docsUrl: 'https://dashboard.cohere.com/api-keys', icon: '⊚', models: ['Command R+', 'Command R'] },
  { id: 'nvidia_nim', label: 'NVIDIA NIM', envVar: 'NVIDIA_NIM_API_KEY', placeholder: 'nvapi-...', docsUrl: 'https://build.nvidia.com/settings/api-keys', icon: '◆', models: ['Llama 3 70B', 'Mistral 7B'] },
  { id: 'together', label: 'Together AI', envVar: 'TOGETHER_API_KEY', placeholder: '...', docsUrl: 'https://api.together.xyz', icon: '⊕', models: ['Mixtral 8x7B', 'Llama 3 70B'] },
  { id: 'xai', label: 'xAI Grok', envVar: 'XAI_API_KEY', placeholder: 'xai-...', docsUrl: 'https://console.x.ai/', icon: '✕', models: ['Grok-2', 'Grok-2 Mini'] },
  { id: 'perplexity', label: 'Perplexity', envVar: 'PERPLEXITY_API_KEY', placeholder: 'pplx-...', docsUrl: 'https://www.perplexity.ai/settings/api', icon: '⊡', models: ['Sonar Pro', 'Sonar Small'] },
  { id: 'ollama', label: 'Ollama (Local)', envVar: 'OLLAMA_BASE_URL', placeholder: 'http://localhost:11434', docsUrl: 'https://ollama.ai/', icon: '⚡', models: ['Llama 3', 'CodeLlama', 'Mistral'] },
  { id: 'lmstudio', label: 'LM Studio (Local)', envVar: 'LM_STUDIO_BASE_URL', placeholder: 'http://localhost:1234', docsUrl: 'https://lmstudio.ai/', icon: '⚡', models: ['Any local model'] },
];

/**
 * Check which providers are configured via server-side env vars
 * (.env / .env.local), exposed as NEXT_PUBLIC_OPTIMUS_<ID>_CONFIGURED
 * by next.config.js at build/dev time.
 *
 * The actual key values are NEVER exposed to the client — only a
 * boolean flag indicating whether each provider is configured.
 */
export function getEnvConfiguredProviders(): Record<string, boolean> {
  const result: Record<string, boolean> = {};
  for (const provider of PROVIDERS) {
    const envKey = `NEXT_PUBLIC_OPTIMUS_${provider.id.toUpperCase()}_CONFIGURED`;
    if (typeof process !== 'undefined' && (process as any).env?.[envKey] === 'true') {
      result[provider.id] = true;
    }
  }
  return result;
}

/** Load saved API keys from localStorage */
export function loadApiKeys(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) return JSON.parse(stored) as Record<string, string>;
  } catch { /* corrupted data */ }
  return {};
}

/** Save API keys to localStorage and notify listeners */
export function saveApiKeys(keys: Record<string, string>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(keys));
    // Dispatch a custom event so the ProviderStatusBar (and other
    // components) can re-check provider validity with the new keys.
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mimo:providers-changed', {
        detail: { keys },
      }));
    }
  } catch { /* storage full */ }
}

/**
 * Check if at least one API key is configured from ANY source:
 * - localStorage (set via Settings UI)
 * - Server-side env vars (.env / .env.local detected via NEXT_PUBLIC_* flags)
 */
export function hasApiKeysConfigured(): boolean {
  const localKeys = loadApiKeys();
  const envKeys = getEnvConfiguredProviders();
  return Object.values(localKeys).some(v => v && v.length > 0) ||
         Object.values(envKeys).some(v => v);
}

/**
 * Count unique providers configured from ANY source.
 * Merges localStorage keys and env-var-configured providers.
 */
export function countConfiguredProviders(): number {
  const localKeys = loadApiKeys();
  const envKeys = getEnvConfiguredProviders();
  const unique = new Set<string>();
  for (const id of Object.keys(localKeys)) {
    if (localKeys[id] && localKeys[id].length > 0) unique.add(id);
  }
  for (const id of Object.keys(envKeys)) {
    if (envKeys[id]) unique.add(id);
  }
  return unique.size;
}

/**
 * Get the complete map of configured providers with their source.
 * Combines localStorage keys and env-var flags into a single map.
 * localStorage values take precedence for display; env-flagged
 * providers that aren't in localStorage get the sentinel '__env__'.
 */
export function loadAllProviderKeys(): Record<string, string> {
  const localKeys = loadApiKeys();
  const envKeys = getEnvConfiguredProviders();
  const merged: Record<string, string> = { ...localKeys };
  for (const id of Object.keys(envKeys)) {
    if (envKeys[id] && !merged[id]) {
      merged[id] = '__env__'; // sentinel: configured via env var
    }
  }
  return merged;
}
