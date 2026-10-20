import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { loadApiKeys } from './ApiKeyUtils.js';

interface ProviderStatus {
  id: string;
  label: string;
  icon: string;
  status: 'ready' | 'setup' | 'offline' | 'invalid';
  source: 'localStorage' | 'env' | 'live' | 'none';
  models: string[];
  detail?: string;
}

/** Response from POST /api/providers/status with key verification */
interface ProvidersHealthResponse {
  ollama: { available: boolean; models: string[]; status: string };
  lmstudio: { available: boolean; models: string[]; status: string };
  groq: { configured: boolean; keyPresent: boolean; keyValid: boolean };
  gemini: { configured: boolean; keyPresent: boolean; keyValid: boolean };
  openai: { configured: boolean; keyPresent: boolean; keyValid: boolean };
  anthropic: { configured: boolean; keyPresent: boolean; keyValid: boolean };
  deepseek: { configured: boolean; keyPresent: boolean; keyValid: boolean };
  mistral: { configured: boolean; keyPresent: boolean; keyValid: boolean };
  openrouter: { configured: boolean; keyPresent: boolean; keyValid: boolean };
  cohere: { configured: boolean; keyPresent: boolean; keyValid: boolean };
  nvidia_nim: { configured: boolean; keyPresent: boolean; keyValid: boolean };
  together: { configured: boolean; keyPresent: boolean; keyValid: boolean };
  xai: { configured: boolean; keyPresent: boolean; keyValid: boolean };
  perplexity: { configured: boolean; keyPresent: boolean; keyValid: boolean };
  latency: number;
}

/** Map provider IDs to their server response key */
const STATUS_KEY_MAP: Record<string, string> = {
  ollama: 'ollama',
  lmstudio: 'lmstudio',
  groq: 'groq',
  gemini: 'gemini',
  openai: 'openai',
  anthropic: 'anthropic',
  deepseek: 'deepseek',
  mistral: 'mistral',
  openrouter: 'openrouter',
  cohere: 'cohere',
  nvidia_nim: 'nvidia_nim',
  together: 'together',
  xai: 'xai',
  perplexity: 'perplexity',
};

async function getProviderStatuses(): Promise<ProviderStatus[]> {
  const localKeys = loadApiKeys();

  // Send client-side keys to server for live verification
  let serverStatus: ProvidersHealthResponse = {
    ollama: { available: false, models: [], status: 'not_running' },
    lmstudio: { available: false, models: [], status: 'not_running' },
    groq: { configured: false, keyPresent: false, keyValid: false },
    gemini: { configured: false, keyPresent: false, keyValid: false },
    openai: { configured: false, keyPresent: false, keyValid: false },
    anthropic: { configured: false, keyPresent: false, keyValid: false },
    deepseek: { configured: false, keyPresent: false, keyValid: false },
    mistral: { configured: false, keyPresent: false, keyValid: false },
    openrouter: { configured: false, keyPresent: false, keyValid: false },
    cohere: { configured: false, keyPresent: false, keyValid: false },
    nvidia_nim: { configured: false, keyPresent: false, keyValid: false },
    together: { configured: false, keyPresent: false, keyValid: false },
    xai: { configured: false, keyPresent: false, keyValid: false },
    perplexity: { configured: false, keyPresent: false, keyValid: false },
    latency: 0,
  };

  try {
    // Use POST to send client-side keys for verification
    const res = await fetch('/api/providers/status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        keys: {
          groq: localKeys.groq || undefined,
          gemini: localKeys.gemini || undefined,
          openai: localKeys.openai || undefined,
          anthropic: localKeys.anthropic || undefined,
          deepseek: localKeys.deepseek || undefined,
          mistral: localKeys.mistral || undefined,
          openrouter: localKeys.openrouter || undefined,
          cohere: localKeys.cohere || undefined,
          nvidia_nim: localKeys.nvidia_nim || undefined,
          together: localKeys.together || undefined,
          xai: localKeys.xai || undefined,
          perplexity: localKeys.perplexity || undefined,
        },
      }),
    });
    if (res.ok) serverStatus = await res.json();
  } catch {
    // Fall back to GET
    try {
      const res = await fetch('/api/providers/status');
      if (res.ok) serverStatus = await res.json();
    } catch { /* fall back to defaults */ }
  }

  function makeCloudStatus(
    id: string,
    serverKey: { configured: boolean; keyPresent: boolean; keyValid: boolean },
    modelList: string[],
  ): ProviderStatus {
    const localHasKey = !!(localKeys[id] && localKeys[id].length > 0 && localKeys[id] !== '__env__');
    const envActive = serverKey.configured;
    const keyValid = serverKey.keyValid;

    // Map provider IDs to proper display labels
    const labelMap: Record<string, string> = {
      anthropic: 'Anthropic', openai: 'OpenAI', deepseek: 'DeepSeek',
      groq: 'Groq', gemini: 'Gemini', mistral: 'Mistral',
      openrouter: 'OpenRouter', cohere: 'Cohere',
      nvidia_nim: 'NVIDIA NIM', together: 'Together AI',
      xai: 'xAI Grok', perplexity: 'Perplexity',
    };

    return {
      id,
      label: labelMap[id] || id,
      icon: '◈',
      status: keyValid ? 'ready' : (localHasKey || envActive) ? 'invalid' : 'setup',
      source: localHasKey ? 'localStorage' : envActive ? 'env' : 'none',
      models: modelList,
      detail: keyValid ? 'Verified' : (localHasKey || envActive) ? 'Invalid key' : undefined,
    };
  }

  const providers: ProviderStatus[] = [
    // Local providers
    {
      id: 'ollama', label: 'Ollama', icon: '⚡',
      status: serverStatus.ollama.available ? 'ready' : 'setup',
      source: serverStatus.ollama.available ? 'live' : 'none',
      models: serverStatus.ollama.available
        ? serverStatus.ollama.models.slice(0, 2).map((m) => m.split(':')[0])
        : ['Install: ollama.ai'],
      detail: serverStatus.ollama.available ? `${serverStatus.ollama.models.length} models` : undefined,
    },
    {
      id: 'lmstudio', label: 'LM Studio', icon: '⚡',
      status: serverStatus.lmstudio.available ? 'ready' : 'setup',
      source: serverStatus.lmstudio.available ? 'live' : 'none',
      models: serverStatus.lmstudio.available
        ? serverStatus.lmstudio.models.slice(0, 2)
        : ['Install: lmstudio.ai'],
      detail: serverStatus.lmstudio.available ? `${serverStatus.lmstudio.models.length} models` : undefined,
    },
    // Cloud providers
    makeCloudStatus('anthropic', serverStatus.anthropic, ['Claude Sonnet 4']),
    makeCloudStatus('openai', serverStatus.openai, ['GPT-4o Mini']),
    makeCloudStatus('deepseek', serverStatus.deepseek, ['DeepSeek V3']),
    makeCloudStatus('groq', serverStatus.groq, ['Llama 3.1', 'Mixtral']),
    makeCloudStatus('gemini', serverStatus.gemini, ['Flash 2.0']),
    makeCloudStatus('mistral', serverStatus.mistral, ['Mistral Large']),
    makeCloudStatus('openrouter', serverStatus.openrouter, ['Multi-model']),
    makeCloudStatus('cohere', serverStatus.cohere, ['Command R+']),
    makeCloudStatus('nvidia_nim', serverStatus.nvidia_nim, ['Llama 3 70B']),
    makeCloudStatus('together', serverStatus.together, ['Mixtral 8x7B']),
    makeCloudStatus('xai', serverStatus.xai, ['Grok-2']),
    makeCloudStatus('perplexity', serverStatus.perplexity, ['Sonar Pro']),
  ];

  return providers;
}

const DOT_COLORS: Record<string, { dot: string; bg: string; text: string; label: string }> = {
  ready: { dot: 'bg-emerald-400', bg: 'bg-emerald-500/10', text: 'text-emerald-300', label: 'Ready' },
  setup: { dot: 'bg-amber-400', bg: 'bg-amber-500/10', text: 'text-amber-300', label: 'Setup' },
  offline: { dot: 'bg-slate-500', bg: 'bg-slate-500/10', text: 'text-slate-400', label: 'Off' },
  invalid: { dot: 'bg-rose-400', bg: 'bg-rose-500/10', text: 'text-rose-300', label: 'Invalid' },
};

interface ProviderStatusBarProps {
  collapsed?: boolean;
}

export const ProviderStatusBar: React.FC<ProviderStatusBarProps> = ({ collapsed = false }) => {
  const [statuses, setStatuses] = useState<ProviderStatus[]>([]);
  const [mounted, setMounted] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [providersExpanded, setProvidersExpanded] = useState(true);

  const fetchStatuses = useCallback(async () => {
    setRefreshing(true);
    try {
      const result = await getProviderStatuses();
      setStatuses(result);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    setMounted(true);
    fetchStatuses();
  }, [fetchStatuses]);

  // Re-check on focus, visibility changes, and key imports
  useEffect(() => {
    // Re-fetch when user returns to the tab
    window.addEventListener('focus', fetchStatuses);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') fetchStatuses();
    });

    // Re-fetch when API keys are saved/imported in settings
    const onProvidersChanged = () => fetchStatuses();
    window.addEventListener('mimo:providers-changed', onProvidersChanged);

    // Periodic refresh every 30s as a fallback so status stays fresh
    const pollInterval = setInterval(fetchStatuses, 30000);

    return () => {
      window.removeEventListener('focus', fetchStatuses);
      document.removeEventListener('visibilitychange', fetchStatuses);
      window.removeEventListener('mimo:providers-changed', onProvidersChanged);
      clearInterval(pollInterval);
    };
  }, [fetchStatuses]);

  if (!mounted) return null;

  const readyCount = statuses.filter(s => s.status === 'ready').length;
  const invalidCount = statuses.filter(s => s.status === 'invalid').length;
  const totalCount = statuses.length;

  return (
    <div className={`px-4 py-3 border-t border-slate-700/20 ${collapsed ? 'px-3' : ''}`}>
      {/* Header row with expand arrow — hidden when sidebar collapsed */}
      {!collapsed && (
      <div className="flex items-center justify-between mb-2">
        <motion.button
          onClick={() => setProvidersExpanded(!providersExpanded)}
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
          className="flex items-center gap-1.5 text-[9px] font-semibold text-slate-500 uppercase tracking-wider
            hover:text-slate-300 transition-colors cursor-pointer"
        >
          <motion.span
            animate={{ rotate: providersExpanded ? 90 : 0 }}
            transition={{ duration: 0.2, ease: 'easeInOut' }}
            className="text-[8px] inline-block"
          >
            ▸
          </motion.span>
          AI Providers
          {!providersExpanded && (
            <motion.span
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              className="text-[9px] font-mono text-slate-600 normal-case font-normal"
            >
              {readyCount}/{totalCount}
            </motion.span>
          )}
        </motion.button>
        <div className="flex items-center gap-2">
          {providersExpanded && (
            <motion.span
              key={`${readyCount}-${invalidCount}`}
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="text-[9px] font-mono text-slate-600"
            >
              {readyCount}/{totalCount}
              {invalidCount > 0 && (
                <span className="text-rose-400 ml-1">({invalidCount} invalid)</span>
              )}
            </motion.span>
          )}
          <motion.button
            onClick={fetchStatuses}
            disabled={refreshing}
            whileHover={{ scale: 1.15 }}
            whileTap={{ scale: 0.9 }}
            className="text-[10px] text-slate-600 hover:text-slate-300 transition-colors disabled:opacity-40"
            title="Refresh provider status"
          >
            <motion.span
              animate={refreshing ? { rotate: 360 } : { rotate: 0 }}
              transition={refreshing ? { duration: 1, repeat: Infinity, ease: 'linear' } : { duration: 0.2 }}
              className="inline-block"
            >
              ↻
            </motion.span>
          </motion.button>
        </div>
      </div>
      )}

      {/* Collapsed mode: just a refresh dot */}
      {collapsed && (
        <button
          onClick={fetchStatuses}
          disabled={refreshing}
          className="w-full flex justify-center py-1 text-slate-600 hover:text-slate-300 transition-colors disabled:opacity-40"
          title="Refresh provider status"
        >
          <motion.span
            animate={refreshing ? { rotate: 360 } : { rotate: 0 }}
            transition={refreshing ? { duration: 1, repeat: Infinity, ease: 'linear' } : { duration: 0.2 }}
            className="inline-block text-xs"
          >
            ↻
          </motion.span>
        </button>
      )}
      <AnimatePresence initial={false}>
      {providersExpanded && (
      <motion.div
        key="providers-list"
        initial={{ height: 0, opacity: 0 }}
        animate={{ height: 'auto', opacity: 1 }}
        exit={{ height: 0, opacity: 0 }}
        transition={{ duration: 0.2, ease: 'easeInOut' }}
        className={`overflow-hidden space-y-1.5 ${collapsed ? 'flex flex-col items-center gap-2' : ''}`}
      >
        {statuses.map((provider, i) => {
          const dc = DOT_COLORS[provider.status];
          return (
            <motion.div
              key={provider.id}
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: i * 0.025 }}
              className={`flex items-center gap-2.5 ${collapsed ? 'justify-center w-full' : ''}`}
              title={collapsed
                ? `${provider.label}: ${dc.label}${provider.detail ? ` · ${provider.detail}` : ''}${provider.source !== 'none' ? ` (${provider.source})` : ''} · ${provider.models.join(', ')}`
                : undefined}
            >
              <motion.div
                animate={provider.status === 'ready'
                  ? { scale: [1, 1.3, 1] }
                  : provider.status === 'invalid'
                    ? { scale: [1, 1.15, 1] }
                    : { scale: 1 }
                }
                transition={provider.status === 'ready' ? { duration: 2, repeat: Infinity } : provider.status === 'invalid' ? { duration: 0.5 } : {}}
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${dc.dot}`}
              />

              {!collapsed && (
                <>
                  <span className="text-[10px] text-slate-500 w-[68px] shrink-0 truncate">{provider.icon} {provider.label}</span>

                  <span className={`text-[8px] px-1.5 py-0.5 rounded-full font-medium ${dc.bg} ${dc.text}`}>
                    {provider.status === 'ready' && provider.source === 'env' ? 'Env' :
                     provider.status === 'ready' && provider.source === 'live' ? 'Live' :
                     provider.status === 'invalid' ? 'Invalid' :
                     provider.status === 'setup' ? 'Setup' : dc.label}
                  </span>

                  <span className="text-[8px] text-slate-600 ml-auto truncate max-w-[80px]">
                    {provider.detail || ''}
                  </span>
                </>
              )}
            </motion.div>
          );
        })}
      </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
};

export default ProviderStatusBar;
