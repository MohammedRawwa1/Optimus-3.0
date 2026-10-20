import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { SearchBar } from './SearchBar.js';

export interface MemoryEntry {
  id: string;
  title: string;
  content?: string;
  type: string; // 'pattern' | 'fact' | 'insight' | 'reference' | 'knowledge' | 'experience' | 'conversation' | 'task' | 'skill'
  tags: string[];
  confidence?: number;
  timestamp?: string;
  summary?: string;
  source?: string;
  relevance?: number;
}

export const DEMO_MEMORIES: MemoryEntry[] = [
  { id: 'mem-1', title: 'Agent scaling patterns', content: 'Fan-out dispatch achieves 300+ parallel agents...', type: 'pattern', tags: ['scaling', 'parallel', 'agents'], confidence: 0.92, timestamp: '2h ago' },
  { id: 'mem-2', title: 'Optimal batch sizes by provider', content: 'Anthropic: 20, OpenAI: 30, Groq: 50...', type: 'fact', tags: ['providers', 'optimization'], confidence: 0.88, timestamp: '5h ago' },
  { id: 'mem-3', title: 'SSRF protection approach', content: 'URL-level + DNS-level IP resolution for attachment URLs...', type: 'pattern', tags: ['security', 'attachments'], confidence: 0.95, timestamp: '1d ago' },
  { id: 'mem-4', title: 'Cost governance thresholds', content: 'Opus: $0.10/K tokens, should be reserved for critical tasks...', type: 'insight', tags: ['cost', 'governance'], confidence: 0.78, timestamp: '3d ago' },
];

const typeColors: Record<string, string> = {
  pattern: 'bg-purple-500/10 text-purple-300 border-purple-500/20',
  fact: 'bg-blue-500/10 text-blue-300 border-blue-500/20',
  insight: 'bg-amber-500/10 text-amber-300 border-amber-500/20',
  reference: 'bg-slate-500/10 text-slate-300 border-slate-500/20',
  knowledge: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20',
  experience: 'bg-blue-500/10 text-blue-300 border-blue-500/20',
  conversation: 'bg-purple-500/10 text-purple-300 border-purple-500/20',
  task: 'bg-amber-500/10 text-amber-300 border-amber-500/20',
  skill: 'bg-rose-500/10 text-rose-300 border-rose-500/20',
};

interface MemorySearchProps {
  memories?: MemoryEntry[];
  onSelect?: (entry: MemoryEntry) => void;
}

export const MemorySearch: React.FC<MemorySearchProps> = ({ memories = DEMO_MEMORIES, onSelect }) => {
  const [query, setQuery] = useState('');
  const filtered = query
    ? memories.filter(m => m.title.toLowerCase().includes(query.toLowerCase()) || m.tags.some(t => t.includes(query.toLowerCase())))
    : memories;

  const displayContent = (m: MemoryEntry): string => m.summary || m.content || '';

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-2xl bg-slate-900/60 backdrop-blur-xl border border-slate-700/30 p-5"
    >
      <h3 className="text-sm font-semibold text-slate-200 mb-3">Memory Search</h3>
      <SearchBar placeholder="Search memories..." onSearch={setQuery} className="mb-4" />
      <div className="space-y-2 max-h-60 overflow-y-auto">
        <AnimatePresence mode="popLayout">
          {filtered.map((mem, i) => (
            <motion.div
              key={mem.id}
              layout
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ delay: i * 0.03 }}
              whileHover={{ x: 4 }}
              onClick={() => onSelect?.(mem)}
              className="cursor-pointer p-3 rounded-xl bg-slate-800/40 border border-slate-700/20 hover:bg-slate-800/60 transition-colors"
            >
              <div className="flex items-start justify-between mb-1">
                <p className="text-xs font-medium text-slate-200">{mem.title}</p>
                <span className={`text-[9px] font-medium px-1.5 py-0.5 rounded-full border ${typeColors[mem.type] || typeColors.pattern}`}>
                  {mem.type}
                </span>
              </div>
              <p className="text-[10px] text-slate-500 line-clamp-1">{displayContent(mem)}</p>
              <div className="flex items-center gap-2 mt-1.5">
                <div className="flex gap-1">
                  {mem.tags.map(t => (
                    <span key={t} className="text-[8px] text-slate-600 bg-slate-800 px-1.5 py-0.5 rounded">{t}</span>
                  ))}
                </div>
                {(mem.confidence || mem.relevance) && (
                  <motion.div
                    animate={{ scale: [1, 1.1, 1] }}
                    transition={{ duration: 2, repeat: Infinity }}
                    className="ml-auto text-[9px] font-mono text-slate-500"
                  >
                    {(mem.confidence !== undefined ? (mem.confidence * 100) : (mem.relevance || 0)).toFixed(0)}%
                  </motion.div>
                )}
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </motion.div>
  );
};

export default MemorySearch;
