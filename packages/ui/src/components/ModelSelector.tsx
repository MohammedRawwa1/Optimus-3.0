import React from 'react';
import { motion } from 'framer-motion';

export interface ModelOption {
  id: string;
  name: string;
  provider: string;
  cost: 'low' | 'medium' | 'high';
  context: string;
}

export const DEFAULT_MODELS: ModelOption[] = [
  { id: 'opus', name: 'Claude Opus 4', provider: 'Anthropic', cost: 'high', context: '200K' },
  { id: 'sonnet', name: 'Claude Sonnet 4', provider: 'Anthropic', cost: 'medium', context: '200K' },
  { id: 'gpt4o', name: 'GPT-4o', provider: 'OpenAI', cost: 'medium', context: '128K' },
  { id: 'gpt4o-mini', name: 'GPT-4o Mini', provider: 'OpenAI', cost: 'low', context: '128K' },
  { id: 'deepseek', name: 'DeepSeek V3', provider: 'DeepSeek', cost: 'low', context: '64K' },
  { id: 'llama', name: 'Llama 3.1 8B', provider: 'Groq', cost: 'low', context: '128K' },
];

const costColors: Record<string, string> = {
  low: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20',
  medium: 'bg-amber-500/10 text-amber-300 border-amber-500/20',
  high: 'bg-rose-500/10 text-rose-300 border-rose-500/20',
};

interface ModelSelectorProps {
  models?: ModelOption[];
  selected?: string;
  onSelect?: (id: string) => void;
}

export const ModelSelector: React.FC<ModelSelectorProps> = ({
  models = DEFAULT_MODELS,
  selected,
  onSelect,
}) => (
  <motion.div
    initial={{ opacity: 0, y: 20 }}
    animate={{ opacity: 1, y: 0 }}
    className="rounded-2xl bg-slate-900/60 backdrop-blur-xl border border-slate-700/30 p-5"
  >
    <h3 className="text-sm font-semibold text-slate-200 mb-3">Model Selector</h3>
    <div className="space-y-1.5">
      {models.map((model, i) => (
        <motion.button
          key={model.id}
          initial={{ opacity: 0, x: -10 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: i * 0.05 }}
          whileHover={{ x: 4 }}
          whileTap={{ scale: 0.98 }}
          onClick={() => onSelect?.(model.id)}
          className={`w-full flex items-center justify-between p-3 rounded-xl text-left transition-all
            ${selected === model.id
              ? 'bg-blue-500/10 border border-blue-500/30'
              : 'bg-slate-800/40 border border-slate-700/20 hover:border-slate-600/40'
            }`}
        >
          <div>
            <p className={`text-sm font-medium ${selected === model.id ? 'text-blue-300' : 'text-slate-300'}`}>
              {model.name}
            </p>
            <p className="text-[10px] text-slate-500">{model.provider}</p>
          </div>
          <div className="flex items-center gap-2">
            <span className={`text-[9px] font-medium px-2 py-0.5 rounded-full border ${costColors[model.cost]}`}>
              {model.cost}
            </span>
            <span className="text-[10px] text-slate-600 font-mono">{model.context}</span>
          </div>
        </motion.button>
      ))}
    </div>
  </motion.div>
);

export default ModelSelector;
