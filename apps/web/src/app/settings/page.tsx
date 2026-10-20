'use client';

import React, { useState, useEffect } from 'react';
import {
  PageTransition,
  SettingsPanel,
  ModelSelector,
  MemorySearch,
  CostBreakdown,
  DEFAULT_SETTINGS_GROUPS,
  DEFAULT_MODELS,
  DEFAULT_COST_BY_MODEL,
  useToast,
  PROVIDERS,
  loadAllProviderKeys,
  getEnvConfiguredProviders,
  saveApiKeys,
  initOllamaDetection,
  ollamaAvailable,
} from '@optimus/ui';
import type { ProviderInfo } from '@optimus/ui';
import { motion, AnimatePresence } from 'framer-motion';

export default function SettingsPage() {
  const { addToast } = useToast();
  // Initialize with empty — localStorage from client loaded in useEffect
  // to avoid SSR hydration mismatches
  const [apiKeys, setApiKeys] = useState<Record<string, string>>({});
  const [visibleKeys, setVisibleKeys] = useState<Record<string, boolean>>({});
  const [verifying, setVerifying] = useState<Record<string, boolean>>({});
  const [verified, setVerified] = useState<Record<string, boolean>>({});
  const envProviders = getEnvConfiguredProviders();

  const [ollamaOpen, setOllamaOpen] = useState(false);
  const [ollamaChecked, setOllamaChecked] = useState(false);

  // Hydration guard — don't persist empty state to localStorage before hydration completes
  const [hydrated, setHydrated] = useState(false);

  // Hydrate API keys from localStorage on client-side only (hydration-safe)
  useEffect(() => {
    setApiKeys(loadAllProviderKeys());
    setHydrated(true);
  }, []);

  // Detect Ollama on mount
  useEffect(() => {
    initOllamaDetection().then(() => {
      setOllamaChecked(true);
      // Auto-expand the install section if Ollama is not detected
      if (!ollamaAvailable) setOllamaOpen(true);
    });
  }, []);

  const configuredCount = Object.values(apiKeys).filter(v => v && v.length > 0).length;

  const updateKey = (id: string, value: string) => {
    setApiKeys(prev => ({ ...prev, [id]: value }));
    setVerified(prev => ({ ...prev, [id]: false }));
  };

  // Persist only UI-configured keys — skip until hydrated to avoid overwriting localStorage
  useEffect(() => {
    if (!hydrated) return;
    const toSave: Record<string, string> = {};
    for (const [id, val] of Object.entries(apiKeys)) {
      if (val !== '__env__') toSave[id] = val;
    }
    saveApiKeys(toSave);
  }, [apiKeys, hydrated]);

  const verifyKey = async (provider: ProviderInfo) => {
    const key = apiKeys[provider.id];
    if (!key || key.length < 8) {
      addToast({ type: 'error', title: 'Invalid Key', message: `${provider.label} key looks too short`, duration: 3000 });
      return;
    }
    setVerifying(prev => ({ ...prev, [provider.id]: true }));
    try {
      const res = await fetch('/api/providers/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keys: { [provider.id]: key } }),
      });
      const data = await res.json();
      const status = data[provider.id];

      // Local providers (Ollama, LM Studio) return { available, models, status }
      // Cloud providers return { configured, keyPresent, keyValid }
      const isLocal = provider.id === 'ollama' || provider.id === 'lmstudio';
      const isValid = isLocal
        ? status?.available === true
        : status?.keyValid === true;

      setVerified(prev => ({ ...prev, [provider.id]: isValid }));

      if (isValid) {
        if (isLocal) {
          const modelCount = status?.models?.length ?? 0;
          addToast({
            type: 'success',
            title: `${provider.label} Running`,
            message: `${status?.status === 'running' ? 'Online' : 'Available'} · ${modelCount} model${modelCount !== 1 ? 's' : ''} detected`,
            duration: 3000,
          });
        } else {
          addToast({
            type: 'success',
            title: `${provider.label} Verified`,
            message: 'API key verified via provider API',
            duration: 3000,
          });
        }
      } else {
        if (isLocal) {
          addToast({
            type: 'error',
            title: `${provider.label} Unreachable`,
            message: 'Could not connect to local server. Check the URL and ensure it\'s running.',
            duration: 5000,
          });
        } else {
          addToast({
            type: 'error',
            title: `${provider.label} Invalid`,
            message: 'Key rejected by provider. Check it and try again.',
            duration: 5000,
          });
        }
      }
    } catch {
      addToast({ type: 'error', title: 'Verification Failed', message: 'Could not reach verification server', duration: 4000 });
    } finally {
      setVerifying(prev => ({ ...prev, [provider.id]: false }));
    }
  };

  return (
    <PageTransition>
      <div className="flex items-center justify-between mb-6">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <h1 className="text-2xl font-bold text-white tracking-tight">Settings</h1>
            {configuredCount > 0 && (
              <span className="text-[9px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                {configuredCount} provider{configuredCount !== 1 ? 's' : ''} configured
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500 mt-1">Configure providers, API keys, and orchestration settings</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        {/* ═══ Ollama Install — collapsible banner when Ollama not detected ═══ */}
        {ollamaChecked && !ollamaAvailable && (
          <div className="lg:col-span-5">
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-2xl bg-gradient-to-r from-slate-900/80 via-blue-900/20 to-slate-900/80 backdrop-blur-xl border border-blue-500/20 p-0.5"
            >
              <div className="rounded-[calc(1rem-1px)] bg-slate-900/60">
                {/* Header */}
                <button
                  onClick={() => setOllamaOpen(!ollamaOpen)}
                  className="w-full flex items-center justify-between p-4 cursor-pointer group"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-purple-500/20 to-blue-500/20 border border-purple-500/20 flex items-center justify-center text-base">
                      🦙
                    </div>
                    <div className="text-left">
                      <h3 className="text-sm font-semibold text-slate-200 group-hover:text-white transition-colors">
                        Run AI Locally with Ollama
                      </h3>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        Ollama is not detected on your system. Install it for free, private, offline AI.
                      </p>
                    </div>
                  </div>
                  <motion.div
                    animate={{ rotate: ollamaOpen ? 180 : 0 }}
                    transition={{ duration: 0.2 }}
                    className="text-slate-500 group-hover:text-slate-300 transition-colors text-xs"
                  >
                    ▼
                  </motion.div>
                </button>

                {/* Collapsible install instructions */}
                <AnimatePresence initial={false}>
                  {ollamaOpen && (
                    <motion.div
                      key="ollama-instructions"
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.3, ease: 'easeInOut' }}
                      className="overflow-hidden"
                    >
                      <div className="px-4 pb-5 pt-1 border-t border-slate-700/20 space-y-4">
                        {/* Quick install */}
                        <div>
                          <h4 className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-2">Quick Install</h4>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            {/* macOS */}
                            <div className="rounded-xl bg-slate-800/40 border border-slate-700/20 p-3">
                              <div className="flex items-center gap-2 mb-1.5">
                                <span className="text-sm">🍎</span>
                                <span className="text-[10px] font-medium text-slate-300">macOS</span>
                              </div>
                              <code className="block text-[9px] text-emerald-300 font-mono bg-slate-900/60 rounded-lg px-2.5 py-1.5 border border-slate-700/20">
                                brew install ollama
                              </code>
                            </div>
                            {/* Linux */}
                            <div className="rounded-xl bg-slate-800/40 border border-slate-700/20 p-3">
                              <div className="flex items-center gap-2 mb-1.5">
                                <span className="text-sm">🐧</span>
                                <span className="text-[10px] font-medium text-slate-300">Linux</span>
                              </div>
                              <code className="block text-[9px] text-emerald-300 font-mono bg-slate-900/60 rounded-lg px-2.5 py-1.5 border border-slate-700/20">
                                curl -fsSL https://ollama.ai/install.sh | sh
                              </code>
                            </div>
                            {/* Windows */}
                            <div className="rounded-xl bg-slate-800/40 border border-slate-700/20 p-3">
                              <div className="flex items-center gap-2 mb-1.5">
                                <span className="text-sm">🪟</span>
                                <span className="text-[10px] font-medium text-slate-300">Windows</span>
                              </div>
                              <code className="block text-[9px] text-sky-300 font-mono bg-slate-900/60 rounded-lg px-2.5 py-1.5 border border-slate-700/20">
                                Download from ollama.ai/download
                              </code>
                            </div>
                          </div>
                        </div>

                        {/* Pull a model */}
                        <div>
                          <h4 className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-2">Pull a Model</h4>
                          <div className="flex flex-wrap gap-2">
                            {[
                              { name: 'Llama 3.2 3B', cmd: 'ollama pull llama3.2', desc: 'Fast, general purpose', size: '2.0 GB' },
                              { name: 'Llama 3.2 1B', cmd: 'ollama pull llama3.2:1b', desc: 'Lightweight, fastest', size: '0.7 GB' },
                              { name: 'Mistral 7B', cmd: 'ollama pull mistral', desc: 'Strong reasoning', size: '4.1 GB' },
                              { name: 'Phi-3 Mini', cmd: 'ollama pull phi3', desc: 'Efficient, small', size: '2.3 GB' },
                              { name: 'Gemma 2 2B', cmd: 'ollama pull gemma2:2b', desc: 'Google lightweight', size: '1.6 GB' },
                            ].map((model) => (
                              <div
                                key={model.name}
                                className="flex-1 min-w-[140px] rounded-xl bg-slate-800/40 border border-slate-700/20 p-3 hover:border-purple-500/20 transition-colors"
                              >
                                <div className="flex items-center justify-between mb-1">
                                  <p className="text-[10px] font-medium text-slate-300">{model.name}</p>
                                  <span className="text-[8px] text-slate-600 font-mono">{model.size}</span>
                                </div>
                                <p className="text-[8px] text-slate-500 mb-1.5">{model.desc}</p>
                                <code className="block text-[9px] text-emerald-300 font-mono bg-slate-900/60 rounded-lg px-2 py-1 border border-slate-700/20 select-all">
                                  {model.cmd}
                                </code>
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* After pulling */}
                        <div className="rounded-xl bg-blue-500/5 border border-blue-500/20 p-3">
                          <div className="flex items-start gap-2.5">
                            <span className="text-sm mt-0.5">💡</span>
                            <div>
                              <p className="text-[10px] font-medium text-slate-300 mb-0.5">After installing</p>
                              <p className="text-[9px] text-slate-500 leading-relaxed">
                                Once Ollama is running, refresh this page. MIMO will automatically detect it
                                and enable it as a chat option — no API key required. Your data stays local.
                              </p>
                            </div>
                          </div>
                        </div>

                        {/* Footer link */}
                        <div className="text-center">
                          <a
                            href="https://ollama.ai"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-[9px] text-blue-400 hover:text-blue-300 transition-colors"
                          >
                            <span>Visit ollama.ai</span>
                            <span>↗</span>
                          </a>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </motion.div>
          </div>
        )}

        <div className="lg:col-span-3 space-y-4">
          {/* ═══ API Key Configuration ═══ */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-2xl bg-slate-900/60 backdrop-blur-xl border border-slate-700/30 p-5"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-slate-200">API Keys &amp; Provider Config</h3>
              <span className="text-[10px] text-slate-500 font-mono">
                {PROVIDERS.length} providers · {configuredCount} configured
              </span>
            </div>
            <div className="space-y-2.5">
              {PROVIDERS.map((provider, i) => {
                const hasKey = !!apiKeys[provider.id] && apiKeys[provider.id].length > 0;
                const isFromEnv = envProviders[provider.id] && apiKeys[provider.id] === '__env__';
                const localKeyValue = isFromEnv ? '' : (apiKeys[provider.id] || '');

                return (
                  <motion.div
                    key={provider.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.03 }}
                    className={`rounded-xl border p-3.5 ${isFromEnv ? 'border-blue-500/20 bg-blue-500/5' : 'border-slate-700/20 bg-slate-800/30'}`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2.5">
                        <span className="text-base">{provider.icon}</span>
                        <div>
                          <p className="text-xs font-medium text-slate-200">{provider.label}</p>
                          <p className="text-[9px] text-slate-500 font-mono">{provider.envVar}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {isFromEnv && (
                          <span className="text-[9px] px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-300 border border-blue-500/20 font-medium">
                            From .env
                          </span>
                        )}
                        {hasKey && !isFromEnv && (
                          <span className={`text-[9px] px-2 py-0.5 rounded-full border font-medium
                            ${verified[provider.id]
                              ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20'
                              : 'bg-amber-500/10 text-amber-300 border-amber-500/20'
                            }`}
                          >
                            {verified[provider.id] ? 'Verified' : 'Set'}
                          </span>
                        )}
                        {!isFromEnv && (
                          <button
                            onClick={() => setVisibleKeys(prev => ({ ...prev, [provider.id]: !prev[provider.id] }))}
                            className="text-slate-500 hover:text-slate-300 transition-colors text-xs cursor-pointer p-1"
                          >
                            {visibleKeys[provider.id] ? '🔒' : '👁️'}
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {isFromEnv ? (
                        <div className="flex-1 bg-slate-900/40 border border-blue-500/15 rounded-lg px-3 py-2 text-xs text-blue-300/60 font-mono cursor-default select-none">
                          ●●●●●●●● configured via .env
                        </div>
                      ) : (
                        <>
                          <input
                            type={visibleKeys[provider.id] ? 'text' : 'password'}
                            value={localKeyValue}
                            onChange={e => updateKey(provider.id, e.target.value)}
                            placeholder={provider.placeholder}
                            className="flex-1 bg-slate-900/60 border border-slate-700/30 rounded-lg px-3 py-2 text-xs text-slate-200
                              placeholder:text-slate-600 outline-none focus:border-blue-500/40 transition-colors font-mono"
                          />
                          <button
                            onClick={() => verifyKey(provider)}
                            disabled={verifying[provider.id] || !hasKey}
                            className={`px-3 py-2 rounded-lg text-[10px] font-medium transition-all cursor-pointer whitespace-nowrap
                              ${hasKey
                                ? 'bg-blue-500/10 text-blue-300 border border-blue-500/20 hover:bg-blue-500/20'
                                : 'bg-slate-800/50 text-slate-600 border border-slate-700/20'
                              }`}
                          >
                            {verifying[provider.id] ? '···' : 'Verify'}
                          </button>
                        </>
                      )}
                    </div>
                    {hasKey && (
                      <div className="flex items-center gap-2 mt-1.5">
                        <span className="text-[9px] text-slate-600">Models: {provider.models.join(', ')}</span>
                        <a href={provider.docsUrl} target="_blank" rel="noopener noreferrer" className="text-[9px] text-blue-400 hover:text-blue-300 transition-colors">
                          Get key →
                        </a>
                      </div>
                    )}
                  </motion.div>
                );
              })}
            </div>
            <div className="mt-4 pt-3 border-t border-slate-700/20">
              <p className="text-[9px] text-slate-600 leading-relaxed">
                ℹ️ API keys can be set via <strong className="text-blue-400">Settings UI</strong> (stored in browser) or
                via <code className="text-blue-400">.env</code> file (detected automatically). Providers with a{' '}
                <span className="text-blue-300 font-medium">From .env</span> badge are configured server-side.
                Without any API key, MIMO runs in <strong className="text-amber-400">Local-Only Mode</strong>.
              </p>
            </div>
          </motion.div>

          <SettingsPanel groups={DEFAULT_SETTINGS_GROUPS} />
          <CostBreakdown items={DEFAULT_COST_BY_MODEL} title="Usage & Cost" />
        </div>
        <div className="lg:col-span-2 space-y-4">
          <ModelSelector models={DEFAULT_MODELS} />
          <MemorySearch />
        </div>
      </div>
    </PageTransition>
  );
}
