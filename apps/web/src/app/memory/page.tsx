'use client';

import React, { useState } from 'react';
import { MemorySearch, KpiCard, Footer, HeaderBadge } from '@optimus/ui';
import type { MemoryEntry } from '@optimus/ui';

// Custom memory entries — hand-crafted, no DEMO_MEMORIES default
const CUSTOM_MEMORIES: MemoryEntry[] = [
  { id: 'cm1', type: 'knowledge', title: 'Multi-Agent Topology Design', summary: 'Hierarchical-mesh topology balances coordination overhead with agent autonomy. Queen coordinator handles cross-domain routing while mesh allows peer-to-peer within domains.', content: '', timestamp: '2026-07-14 10:23', relevance: 95, tags: ['architecture', 'topology', 'design'], source: 'System' },
  { id: 'cm2', type: 'experience', title: 'Microservice Deployment Recovery', summary: 'Deployment failure traced to missing ONNX runtime dependency. Installed via pip and retried — succeeded. Added dependency check to pre-deploy hook.', content: '', timestamp: '2026-07-14 09:15', relevance: 88, tags: ['deployment', 'microservice', 'recovery'], source: 'Beta-1' },
  { id: 'cm3', type: 'conversation', title: 'Model Cost Optimization Strategy', summary: 'Agreed to route all batch tasks through DeepSeek Chat ($0.27/M input) instead of Claude Sonnet 4 ($3.00/M input). Projected 72% cost reduction for non-urgent workloads.', content: '', timestamp: '2026-07-13 16:45', relevance: 82, tags: ['cost', 'optimization', 'deepseek', 'strategy'], source: 'Chat' },
  { id: 'cm4', type: 'task', title: 'Q3 Security Audit Report', summary: 'Completed audit of 6 agents. Found 2 medium-severity vulnerabilities in Delta-1 (patched) and 1 low-severity in Beta-1 (scheduled). Overall security score: 92/100.', content: '', timestamp: '2026-07-13 14:30', relevance: 78, tags: ['security', 'audit', 'vulnerability'], source: 'Delta-1' },
  { id: 'cm5', type: 'knowledge', title: 'API Key Rotation Policy v2', summary: 'Keys must rotate every 90 days via tenant rotation endpoint. Old keys invalidate immediately on rotation. Automated reminder triggers at T-14 days via hooks system.', content: '', timestamp: '2026-07-12 11:00', relevance: 76, tags: ['security', 'api-keys', 'rotation', 'policy'], source: 'System' },
  { id: 'cm6', type: 'skill', title: 'TypeScript Strict Mode Code Review', summary: 'Custom review skill enforces strict type checking, no-explicit-any rule, and exhaustive switch statements. Integrates with ESLint flat config and Prettier 3.0.', content: '', timestamp: '2026-07-12 09:20', relevance: 71, tags: ['skill', 'code-review', 'typescript', 'linting'], source: 'Gamma-1' },
  { id: 'cm7', type: 'experience', title: 'Gemini Free Tier Rate Limiting', summary: 'Gemini API free tier enforces 60 RPM and 1500 RPD. Exceeded during batch processing — switched to DeepSeek as fallback. Documented in runbook as known limitation.', content: '', timestamp: '2026-07-11 15:10', relevance: 65, tags: ['gemini', 'rate-limit', 'fallback'], source: 'Alpha-1' },
  { id: 'cm8', type: 'knowledge', title: 'Provider Pricing Reference — July 2026', summary: 'DeepSeek Chat: $0.27/M input, $1.10/M output · Claude Sonnet 4: $3.00/M input, $15.00/M output · GPT-4o-mini: $0.15/M input, $0.60/M output · Mistral Large: $2.00/M input, $6.00/M output', content: '', timestamp: '2026-07-10 12:00', relevance: 60, tags: ['pricing', 'models', 'reference', 'providers'], source: 'System' },
  { id: 'cm9', type: 'experience', title: 'HNSW Index Performance Tuning', summary: 'Increased efConstruction from 200 to 400 improved recall@10 from 0.94 to 0.99 at cost of 2.1x build time. Cached index reloads reduced query latency by 40%.', content: '', timestamp: '2026-07-09 17:30', relevance: 82, tags: ['hnsw', 'performance', 'vector-search', 'optimization'], source: 'System' },
  { id: 'cm10', type: 'conversation', title: 'Multi-Tenant Isolation Design', summary: 'Discussed tenant isolation strategy: per-tenant API keys, namespaced memory stores, and separate rate limit buckets. Agreed on shared infrastructure with logical isolation for MVP.', content: '', timestamp: '2026-07-08 11:20', relevance: 74, tags: ['multi-tenant', 'isolation', 'architecture'], source: 'Chat' },
];

export default function MemoryPage() {
  const [selectedMemory, setSelectedMemory] = useState<MemoryEntry | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const totalMemories = CUSTOM_MEMORIES.length;
  const avgRelevance = Math.round(CUSTOM_MEMORIES.reduce((s, m) => s + (m.relevance || 0), 0) / totalMemories);
  const knowledgeCount = CUSTOM_MEMORIES.filter((m) => m.type === 'knowledge').length;
  const experienceCount = CUSTOM_MEMORIES.filter((m) => m.type === 'experience').length;

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2500);
  };

  return (
    <div className="space-y-5 sm:space-y-6 lg:space-y-8 stagger-children">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <h2 className="text-xl sm:text-2xl font-bold text-white">Memory Browser</h2>
            <HeaderBadge label="HNSW Vector DB" variant="cyan" />
          </div>
          <p className="text-slate-400 text-xs sm:text-sm">
            Semantic search across agent knowledge, experiences, conversations, and learned patterns
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] sm:text-xs px-3 py-1.5 rounded-full bg-blue-500/10 text-blue-300 font-mono">
            {totalMemories} entries
          </span>
          <span className="text-[10px] sm:text-xs px-3 py-1.5 rounded-full bg-emerald-500/10 text-emerald-300 font-mono">
            {avgRelevance}% avg relevance
          </span>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 lg:gap-5">
        <KpiCard label="Total Memories" value={String(totalMemories)} color="blue"
          icon={<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" /></svg>} />
        <KpiCard label="Avg Relevance" value={`${avgRelevance}%`} color="emerald"
          icon={<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" /></svg>} />
        <KpiCard label="Knowledge Base" value={String(knowledgeCount)} color="purple"
          icon={<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4" /></svg>} />
        <KpiCard label="Experiences" value={String(experienceCount)} color="cyan"
          icon={<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" /></svg>} />
      </div>

      {/* Search + Detail */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 lg:gap-6">
        {/* Search panel */}
        <div className="lg:col-span-2">
          <div className="glass rounded-xl p-4 sm:p-5">
            <MemorySearch onSelect={(entry) => setSelectedMemory(entry)} />
          </div>
        </div>

        {/* Detail panel */}
        <div>
          {selectedMemory ? (
            <div className="glass rounded-xl p-4 sm:p-5 animate-slide-up">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-semibold text-white text-sm sm:text-base">Memory Detail</h3>
                <button onClick={() => setSelectedMemory(null)} className="text-slate-400 hover:text-slate-200 transition-colors cursor-pointer p-1">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              <div className="space-y-3.5">
                <div>
                  <span className="text-[10px] sm:text-xs text-slate-400 block mb-0.5">Type</span>
                  <span className={`px-2.5 py-1 rounded text-xs font-medium capitalize ${
                    selectedMemory.type === 'knowledge' ? 'bg-emerald-500/10 text-emerald-300' :
                    selectedMemory.type === 'experience' ? 'bg-blue-500/10 text-blue-300' :
                    selectedMemory.type === 'conversation' ? 'bg-purple-500/10 text-purple-300' :
                    selectedMemory.type === 'task' ? 'bg-amber-500/10 text-amber-300' :
                    'bg-rose-500/10 text-rose-300'
                  }`}>{selectedMemory.type}</span>
                </div>

                <div>
                  <span className="text-[10px] sm:text-xs text-slate-400 block mb-0.5">Title</span>
                  <div className="text-xs sm:text-sm font-medium text-white">{selectedMemory.title}</div>
                </div>

                <div>
                  <span className="text-[10px] sm:text-xs text-slate-400 block mb-0.5">Summary</span>
                  <div className="text-xs sm:text-sm text-slate-300 leading-relaxed">{selectedMemory.summary}</div>
                </div>

                <div className="flex justify-between">
                  <div>
                    <span className="text-[10px] sm:text-xs text-slate-400 block mb-0.5">Source</span>
                    <div className="text-xs sm:text-sm text-slate-300">{selectedMemory.source}</div>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] sm:text-xs text-slate-400 block mb-0.5">Relevance</span>
                    <div className="text-xs sm:text-sm font-mono text-white">{selectedMemory.relevance}%</div>
                  </div>
                </div>

                {selectedMemory.tags.length > 0 && (
                  <div>
                    <span className="text-[10px] sm:text-xs text-slate-400 block mb-1">Tags</span>
                    <div className="flex gap-1.5 flex-wrap">
                      {selectedMemory.tags.map((tag) => (
                        <span key={tag} className="px-2 py-0.5 rounded text-[10px] bg-slate-700/30 text-slate-400">#{tag}</span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-700/30">
                  <span className="text-[10px] sm:text-xs text-slate-400 block mb-0.5">Timestamp</span>
                  <div className="text-xs sm:text-sm text-slate-300 font-mono">{selectedMemory.timestamp}</div>
                </div>
              </div>
            </div>
          ) : (
            <div className="glass rounded-xl p-6 sm:p-8 text-center">
              <svg className="w-10 h-10 sm:w-12 sm:h-12 text-slate-600 mx-auto mb-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              <p className="text-slate-500 text-xs sm:text-sm">Select a memory entry to view details</p>
              <p className="text-slate-600 text-[10px] sm:text-xs mt-1">Search or filter above to browse {totalMemories} entries</p>
            </div>
          )}
        </div>
      </div>

      {/* Toast message */}
      {toastMessage && (
        <div className="fixed bottom-8 right-8 z-50 rounded-xl bg-slate-800/90 backdrop-blur-xl border border-slate-700/30 px-4 py-2.5 shadow-2xl animate-slide-up">
          <p className="text-xs text-slate-200">{toastMessage}</p>
        </div>
      )}

      {/* Footer */}
      <Footer
        page="Memory"
        statusDot="online"
        statusText="HNSW index online"
        stats={[
          { label: 'Entries', value: String(totalMemories), color: 'text-blue-400' },
          { label: 'Avg Relevance', value: `${avgRelevance}%`, color: 'text-emerald-400' },
          { label: 'Knowledge', value: String(knowledgeCount), color: 'text-purple-400' },
          { label: 'Vector Dims', value: '384', color: 'text-cyan-400' },
        ]}
        actions={[
          { label: 'Re-index', variant: 'ghost', onClick: () => showToast('Re-indexing HNSW vector store... rebuilding index with 384 dims') },
          { label: 'Export', variant: 'ghost', onClick: () => showToast('Exporting memory database... generating JSON snapshot') },
        ]}
      />
    </div>
  );
}
