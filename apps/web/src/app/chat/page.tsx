'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  ChatMessage,
  ModelSelector,
  DEFAULT_MODELS,
  ChatFooterBar,
  useToast,
  FREE_TIER_MODELS,
  getAvailableFreeModels,
  getDefaultFreeModel,
  hasApiKeysConfigured,
} from '@optimus/ui';
import type { FreeModelInfo } from '@optimus/ui';
import {
  streamChat,
  uploadFiles,
  type RagSource,
  type UploadRecord,
} from '@/lib/api';

interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  agent?: string;
  model?: string;
  cost?: number;
  isStreaming?: boolean;
  sources?: RagSource[];
  attachments?: Array<{ id: string; filename: string; indexed: boolean }>;
}

export default function ChatPage() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [showModelPanel, setShowModelPanel] = useState(false);
  const [chatMode, setChatMode] = useState<'free' | 'paid'>('free');
  const SIMULATED_MODEL = FREE_TIER_MODELS.find((m) => m.id === 'simulated')!;
  const [activeModel, setActiveModel] = useState<FreeModelInfo>(SIMULATED_MODEL);
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [selectedOllamaModel, setSelectedOllamaModel] = useState<string>('');

  // Uploads
  const [attachments, setAttachments] = useState<UploadRecord[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [useRag, setUseRag] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);
  const { addToast } = useToast();

  // Detect available models + Ollama on mount
  useEffect(() => {
    mountedRef.current = true;
    const defaultFree = getDefaultFreeModel();
    setActiveModel(defaultFree);

    fetch('/api/providers/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.ollama?.models?.length) {
          const models = data.ollama.models.map((m: string) => m.split(':')[0] || m);
          setOllamaModels(models);
          setSelectedOllamaModel(models[0]);
        }
      })
      .catch(() => {});

    if (hasApiKeysConfigured()) setChatMode('paid');

    setMessages([
      {
        id: 'welcome',
        role: 'assistant',
        content:
          "👋 **Welcome to Optimus 3.0**\n\n" +
          "I run through the real orchestrator: agent routing, knowledge-base retrieval, and multi-provider fallback. " +
          "**Upload files** with the 📎 button and I'll index them so I can answer from your documents.\n\n" +
          "Try: `/swarm status`, `/metrics`, `/agents list`, or ask a question about an uploaded file.",
        timestamp: new Date().toLocaleTimeString(),
        agent: 'Coordinator-1',
        model: defaultFree.name,
      },
    ]);

    return () => { mountedRef.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  useEffect(() => { scrollToBottom(); }, [messages, scrollToBottom]);

  // ─── File upload ──────────────────────────────────────────────────────
  const handleUpload = useCallback(async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsUploading(true);
    try {
      const res = await uploadFiles(Array.from(files));
      if (!res.success || !res.data) {
        throw new Error(res.error?.message || 'Upload failed');
      }
      const uploaded = res.data.uploads;
      setAttachments((prev) => [...prev, ...uploaded]);
      const indexed = uploaded.filter((u) => u.indexed).length;
      addToast({
        type: 'success',
        title: `Uploaded ${uploaded.length} file${uploaded.length > 1 ? 's' : ''}`,
        message: indexed > 0 ? `${indexed} indexed for retrieval` : 'Stored (no extractable text)',
        duration: 3500,
      });
      for (const u of uploaded) {
        if (u.warning) addToast({ type: 'info', title: u.filename, message: u.warning, duration: 5000 });
      }
    } catch (err: any) {
      addToast({ type: 'error', title: 'Upload failed', message: err.message || 'Unknown error', duration: 5000 });
    } finally {
      if (mountedRef.current) setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }, [addToast]);

  const removeAttachment = useCallback((id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  }, []);

  // ─── Send ─────────────────────────────────────────────────────────────
  const handleSend = async (text: string) => {
    if (!mountedRef.current || isProcessing) return;

    const userMsg: Message = {
      id: `msg-${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: new Date().toLocaleTimeString(),
      attachments: attachments.map((a) => ({ id: a.id, filename: a.filename, indexed: a.indexed })),
    };
    setMessages((prev) => [...prev, userMsg]);
    setIsProcessing(true);

    const assistantId = `msg-${Date.now() + 1}`;
    setMessages((prev) => [
      ...prev,
      {
        id: assistantId,
        role: 'assistant',
        content: '',
        timestamp: new Date().toLocaleTimeString(),
        agent: 'Coordinator-1',
        model: activeModel.name,
        isStreaming: true,
      },
    ]);

    // Snapshot attachments for this turn, then clear the tray.
    const turnAttachmentIds = attachments.filter((a) => a.indexed).map((a) => a.id);
    setAttachments([]);

    try {
      const history = [...messages, userMsg].map((m) => ({
        role: m.role as 'user' | 'assistant' | 'system',
        content: m.content,
      }));

      let streamedContent = '';
      let result: { content: string; model: string; sources: RagSource[] } | undefined;

      const stream = streamChat({
        messages: history,
        modelId: activeModel.id,
        modelName: activeModel.providerId === 'ollama' && selectedOllamaModel ? selectedOllamaModel : undefined,
        useRag,
        attachmentIds: turnAttachmentIds,
      });

      while (true) {
        const { value, done } = await stream.next();
        if (done) { result = value; break; }
        if (!mountedRef.current) { stream.return?.(undefined as any); break; }

        if (value.type === 'token') {
          streamedContent += value.content ?? '';
          setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, content: streamedContent } : m)));
        } else if (value.type === 'meta') {
          setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, model: value.model ?? m.model } : m)));
        } else if (value.type === 'error') {
          throw new Error(value.error || 'Stream error');
        }
      }

      if (mountedRef.current && result) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: streamedContent, isStreaming: false, model: result!.model, sources: result!.sources }
              : m,
          ),
        );
      }
    } catch (err: any) {
      if (mountedRef.current) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: `❌ **Error**: ${err.message || 'Failed to generate response'}`, isStreaming: false }
              : m,
          ),
        );
      }
    } finally {
      if (mountedRef.current) setIsProcessing(false);
    }
  };

  const modeColors: Record<string, { dot: string; bg: string; label: string; text: string }> = {
    free: { dot: 'bg-emerald-400', bg: 'bg-emerald-500/10', label: 'Orchestrator', text: 'text-emerald-300' },
    paid: { dot: 'bg-blue-400', bg: 'bg-blue-500/10', label: 'Live', text: 'text-blue-300' },
  };
  const mc = modeColors[chatMode];

  return (
    <div className="flex flex-col h-full min-h-0 gap-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-3 mb-0.5">
            <h2 className="text-xl sm:text-2xl font-bold text-white">Agent Chat</h2>
            <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full ${mc.bg}`}>
              <div className={`w-1.5 h-1.5 rounded-full ${mc.dot} animate-pulse shadow-lg`} />
              <span className={`text-[10px] font-semibold ${mc.text}`}>{mc.label}</span>
            </div>
            <button
              onClick={() => setUseRag((v) => !v)}
              className={`text-[9px] px-2 py-0.5 rounded-full border transition-colors cursor-pointer ${
                useRag
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20'
                  : 'bg-slate-800/50 text-slate-500 border-slate-700/30'
              }`}
              title="Toggle knowledge-base retrieval"
            >
              RAG {useRag ? 'ON' : 'OFF'}
            </button>
          </div>
          <p className="text-slate-400 text-xs sm:text-sm">
            Server-side orchestrator — agent routing, retrieval, and provider fallback
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowModelPanel(!showModelPanel)}
            className="text-[10px] px-3 py-1.5 rounded-lg bg-slate-800/50 border border-slate-700/30 text-slate-400
              hover:text-slate-200 hover:border-slate-600/40 transition-all cursor-pointer"
          >
            {showModelPanel ? 'Hide Models' : activeModel.name}
          </button>
        </div>
      </div>

      {/* Model selector panel */}
      {showModelPanel && (
        <div className="glass rounded-xl p-4 animate-slide-down">
          <h3 className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-2">Free Tier</h3>
          <div className="space-y-1">
            {FREE_TIER_MODELS.map((model) => {
              const available = getAvailableFreeModels().some((m) => m.id === model.id);
              return (
                <button
                  key={model.id}
                  disabled={!available}
                  onClick={() => { setActiveModel(model); setShowModelPanel(false); }}
                  className={`w-full flex items-center justify-between p-2.5 rounded-xl text-left transition-all
                    ${activeModel.id === model.id ? 'bg-blue-500/10 border border-blue-500/30' : 'bg-slate-800/40 border border-slate-700/20 hover:border-slate-600/40'}
                    ${!available ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className={`text-[9px] px-1.5 py-0.5 rounded font-medium ${model.isFree ? 'bg-emerald-500/10 text-emerald-300' : 'bg-amber-500/10 text-amber-300'}`}>
                      {model.requiresKey ? 'FREE*' : 'FREE'}
                    </span>
                    <div>
                      <p className={`text-xs font-medium ${activeModel.id === model.id ? 'text-blue-300' : 'text-slate-300'}`}>{model.name}</p>
                      <p className="text-[9px] text-slate-500">{model.description}</p>
                    </div>
                  </div>
                  <span className="text-[9px] text-slate-600">{model.contextWindow}</span>
                </button>
              );
            })}
          </div>

          {activeModel.providerId === 'ollama' && ollamaModels.length > 0 && (
            <div className="mt-2 pl-4 border-l-2 border-purple-500/20 space-y-1">
              <p className="text-[9px] font-medium text-purple-300/70 uppercase tracking-wider mb-1.5">🦙 Installed Models</p>
              {ollamaModels.map((modelName) => (
                <button
                  key={modelName}
                  onClick={() => setSelectedOllamaModel(modelName)}
                  className={`w-full flex items-center gap-2.5 p-2 rounded-lg text-left transition-all cursor-pointer
                    ${selectedOllamaModel === modelName ? 'bg-purple-500/10 border border-purple-500/30' : 'bg-slate-800/30 border border-transparent hover:border-slate-600/30'}`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${selectedOllamaModel === modelName ? 'bg-purple-400' : 'bg-slate-600'}`} />
                  <span className={`text-[10px] font-mono ${selectedOllamaModel === modelName ? 'text-purple-300' : 'text-slate-400'}`}>{modelName}</span>
                </button>
              ))}
            </div>
          )}

          <div className="pt-2 border-t border-slate-700/20">
            <h3 className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-2 mt-2">Paid Models</h3>
            <ModelSelector models={DEFAULT_MODELS} selected={undefined} />
          </div>
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto space-y-5 min-h-0 pb-2 scrollbar-thin">
        {messages.map((msg) => (
          <div key={msg.id}>
            {msg.attachments && msg.attachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mb-1.5 justify-end">
                {msg.attachments.map((a) => (
                  <span key={a.id} className="text-[10px] px-2 py-1 rounded-lg bg-slate-800/60 border border-slate-700/30 text-slate-400">
                    📄 {a.filename}{a.indexed ? '' : ' (stored)'}
                  </span>
                ))}
              </div>
            )}
            <ChatMessage
              role={msg.role}
              content={msg.content}
              timestamp={msg.timestamp}
              agent={msg.agent}
              isStreaming={msg.isStreaming}
            />
            {msg.sources && msg.sources.length > 0 && (
              <div className="mt-2 ml-1 flex flex-wrap gap-1.5">
                <span className="text-[9px] uppercase tracking-wider text-slate-600 self-center">Sources</span>
                {msg.sources.map((s, i) => (
                  <span
                    key={`${s.source}-${i}`}
                    title={s.source}
                    className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-300"
                  >
                    {s.title} · {s.score.toFixed(2)}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
        <div ref={messagesEndRef} />
      </div>

      {/* Attachment tray — sits directly above the footer */}
      {attachments.length > 0 && (
        <div className="shrink-0 flex flex-wrap gap-2">
          {attachments.map((a) => (
            <span key={a.id} className="group flex items-center gap-1.5 text-[10px] px-2 py-1 rounded-lg bg-slate-800/60 border border-slate-700/30 text-slate-300">
              📄 {a.filename}
              {a.indexed && <span className="text-emerald-400">indexed</span>}
              <button
                onClick={() => removeAttachment(a.id)}
                className="text-slate-500 hover:text-red-400 cursor-pointer"
                aria-label={`Remove ${a.filename}`}
              >
                ✕
              </button>
            </span>
          ))}
        </div>
      )}

      {/*
        Prompt footer. Pinned to the bottom of the content area and bled to the
        page padding (`-mx-* -mb-*`) so it reads as a footer bar rather than a
        floating card. It owns the only attachment control; the hidden file
        input lives here too.
      */}
      <footer
        className="sticky bottom-0 z-10 shrink-0 -mx-5 -mb-5 sm:-mx-6 sm:-mb-6
          border-t border-slate-700/40 bg-[#0f172a]/95 backdrop-blur px-5 sm:px-6 pt-3 pb-4"
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => handleUpload(e.target.files)}
        />

        <ChatFooterBar
          onSend={handleSend}
          disabled={isProcessing}
          onAttach={() => fileInputRef.current?.click()}
          attaching={isUploading}
          placeholder={isProcessing ? 'Thinking…' : 'Ask anything — I can search your uploaded files…'}
        />

        <div className="flex items-center justify-between mt-1.5 px-1">
          <span className="text-[10px] sm:text-xs text-slate-600">
            {messages.length} messages this session · RAG {useRag ? 'on' : 'off'}
          </span>
          <span className="text-[10px] sm:text-xs text-slate-600">
            {activeModel.providerId === 'ollama' && selectedOllamaModel
              ? `Model: ${selectedOllamaModel} (Ollama)`
              : `Model: ${activeModel.name}`}
          </span>
        </div>
      </footer>
    </div>
  );
}
