'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  PageTransition,
  KpiCard,
  TaskTimeline,
  ChatMessage,
  ChatFooterBar,
  LiveMetricsGrid,
  SearchBar,
  DEFAULT_TASKS,
  getChatCompletionStream,
  getAvailableFreeModels,
  getDefaultFreeModel,
  initOllamaDetection,
  FREE_TIER_MODELS,
} from '@optimus/ui';
import type { StreamChunk, StreamResult, FreeModelInfo } from '@optimus/ui';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp?: string;
  agent?: string;
  isStreaming?: boolean;
}

export default function TasksPage() {
  const [activeModel, setActiveModel] = useState<FreeModelInfo>(FREE_TIER_MODELS.find(m => m.id === 'simulated')!);
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content: "👋 **Welcome to MIMO Tasks.** I can help orchestrate your agent swarm, analyze task performance, and execute complex workflows. What would you like to do?\n\nTry asking me something or type `/help` for available commands.",
      agent: 'Coordinator-1',
    },
  ]);
  const [taskFilter, setTaskFilter] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [taskMetrics, setTaskMetrics] = useState({
    running: 7,
    completed: 1284,
    failed: 23,
    queued: 12,
  });
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);

  // Detect available models on mount
  useEffect(() => {
    mountedRef.current = true;
    
    // Initialize Ollama detection so getAvailableFreeModels works correctly
    initOllamaDetection().then(() => {
      const available = getAvailableFreeModels();
      const defaultFree = getDefaultFreeModel();
      if (defaultFree) setActiveModel(defaultFree);
    });

    // Fetch real task metrics from orchestrator API
    fetch('/api/tasks/metrics')
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (data?.running !== undefined) {
          setTaskMetrics(data);
        }
      })
      .catch(() => {});

    return () => { mountedRef.current = false; };
  }, []);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  useEffect(() => { scrollToBottom(); }, [messages, scrollToBottom]);

  const filteredTasks = DEFAULT_TASKS.filter(t =>
    t.title.toLowerCase().includes(taskFilter.toLowerCase())
  );

  const handleSend = async (text: string) => {
    if (!mountedRef.current || isProcessing) return;

    const userMsg: Message = {
      id: `msg-${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: new Date().toLocaleTimeString(),
    };
    setMessages(prev => [...prev, userMsg]);
    setIsProcessing(true);

    const assistantId = `msg-${Date.now() + 1}`;
    setMessages(prev => [
      ...prev,
      {
        id: assistantId,
        role: 'assistant',
        content: '',
        timestamp: new Date().toLocaleTimeString(),
        agent: 'Coordinator-1',
        isStreaming: true,
      },
    ]);

    try {
      const historyMessages = [...messages, userMsg].map(m => ({
        role: m.role as 'user' | 'assistant' | 'system',
        content: m.content,
      }));

      let streamedContent = '';
      let result: StreamResult | undefined;

      const stream = getChatCompletionStream({
        messages: historyMessages,
        modelId: activeModel.id,
      });

      while (true) {
        const { value, done } = await stream.next();
        if (done) {
          result = value as StreamResult;
          break;
        }
        if (!mountedRef.current) {
          stream.return?.(undefined as any);
          break;
        }

        const chunk = value as StreamChunk;
        if (chunk.type === 'token') {
          streamedContent += chunk.content;
          setMessages(prev =>
            prev.map(m => m.id === assistantId ? { ...m, content: streamedContent } : m)
          );
        } else if (chunk.type === 'error') {
          throw new Error(chunk.error);
        }
      }

      if (mountedRef.current) {
        setMessages(prev =>
          prev.map(m =>
            m.id === assistantId
              ? { ...m, content: streamedContent, isStreaming: false }
              : m
          )
        );
      }
    } catch (err: any) {
      console.error('Task chat error:', err);
      if (mountedRef.current) {
        setMessages(prev =>
          prev.map(m =>
            m.id === assistantId
              ? { ...m, content: `❌ **Error**: ${err.message || 'Failed to generate response'}`, isStreaming: false }
              : m
          )
        );
      }
    } finally {
      if (mountedRef.current) setIsProcessing(false);
    }
  };

  return (
    <PageTransition>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Tasks</h1>
          <p className="text-sm text-slate-500 mt-1">Monitor and manage agent tasks</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[9px] px-2 py-1 rounded-full bg-slate-800/50 border border-slate-700/30 text-slate-400">
            {activeModel.name}
          </span>
        </div>
      </div>

      {/* Task KPIs — real metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
        <KpiCard title="Running" value={taskMetrics.running} icon="◉" color="blue" subtitle="Active tasks" delay={0} />
        <KpiCard title="Completed" value={taskMetrics.completed} icon="✓" color="emerald" subtitle="All time" delay={0.05} />
        <KpiCard title="Failed" value={taskMetrics.failed} icon="✕" color="rose" subtitle={`${(taskMetrics.failed / (taskMetrics.completed + taskMetrics.failed || 1) * 100).toFixed(1)}% failure rate`} delay={0.1} />
        <KpiCard title="Queued" value={taskMetrics.queued} icon="▸" color="amber" subtitle="Awaiting execution" delay={0.15} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 mb-6">
        {/* Chat Panel — real AI streaming */}
        <div className="lg:col-span-3 glass-card flex flex-col overflow-hidden" style={{ maxHeight: 500 }}>
          <div className="p-4 border-b border-slate-700/20 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-200">Agent Chat</h3>
            <span className="text-[9px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              {activeModel.providerLabel}
            </span>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.map((msg) => (
              <ChatMessage
                key={msg.id}
                role={msg.role}
                content={msg.content}
                agent={msg.agent}
                timestamp={msg.timestamp}
                isStreaming={msg.isStreaming}
              />
            ))}
            <div ref={messagesEndRef} />
          </div>
          <ChatFooterBar
            onSend={handleSend}
            disabled={isProcessing}
            placeholder="Ask MIMO about tasks, swarm status, or give a command..."
          />
        </div>

        {/* Live Metrics */}
        <div className="lg:col-span-2">
          <div className="glass-card p-5 mb-4">
            <h3 className="text-sm font-semibold text-slate-200 mb-4">Live Metrics</h3>
            <LiveMetricsGrid />
          </div>
        </div>
      </div>

      {/* Task Timeline with Search */}
      <div className="mb-4">
        <SearchBar placeholder="Filter tasks..." onSearch={setTaskFilter} />
      </div>
      <TaskTimeline tasks={filteredTasks.length > 0 ? filteredTasks : DEFAULT_TASKS} />
    </PageTransition>
  );
}
