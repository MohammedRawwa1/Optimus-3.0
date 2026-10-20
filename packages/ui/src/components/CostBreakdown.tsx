import React, { useState } from 'react';
import { motion } from 'framer-motion';

export interface CostItem {
  label: string;
  value: number;
  color: string;
}

export const DEFAULT_COST_BY_MODEL: CostItem[] = [
  { label: 'Claude Opus', value: 45.20, color: '#8b5cf6' },
  { label: 'GPT-4o', value: 28.40, color: '#3b82f6' },
  { label: 'Claude Sonnet', value: 18.60, color: '#a78bfa' },
  { label: 'GPT-4o-mini', value: 12.30, color: '#60a5fa' },
  { label: 'DeepSeek', value: 8.10, color: '#06b6d4' },
  { label: 'Groq Llama', value: 4.50, color: '#10b981' },
];

export const DEFAULT_COST_BY_AGENT: CostItem[] = [
  { label: 'Gamma-9', value: 38.40, color: '#f59e0b' },
  { label: 'Alpha-7', value: 29.80, color: '#3b82f6' },
  { label: 'Beta-3', value: 22.10, color: '#10b981' },
  { label: 'Delta-1', value: 15.60, color: '#8b5cf6' },
  { label: 'Epsilon-5', value: 11.20, color: '#ef4444' },
];

interface CostBreakdownProps {
  items?: CostItem[];
  title?: string;
  total?: number;
}

export const CostBreakdown: React.FC<CostBreakdownProps> = ({
  items = DEFAULT_COST_BY_MODEL,
  title = 'Cost by Model',
  total,
}) => {
  const [hovered, setHovered] = useState<number | null>(null);
  const sum = total ?? items.reduce((a, b) => a + b.value, 0);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="rounded-2xl bg-slate-900/60 backdrop-blur-xl border border-slate-700/30 p-5"
    >
      <h3 className="text-sm font-semibold text-slate-200 mb-4">{title}</h3>
      <div className="space-y-2.5">
        {items.map((item, i) => {
          const pct = (item.value / sum) * 100;
          const isHovered = hovered === i;
          return (
            <div
              key={item.label}
              onMouseEnter={() => setHovered(i)}
              onMouseLeave={() => setHovered(null)}
              className="group cursor-pointer"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs text-slate-400 group-hover:text-slate-200 transition-colors">
                  {item.label}
                </span>
                <motion.span
                  animate={isHovered ? { scale: 1.1 } : { scale: 1 }}
                  className="text-xs font-mono font-medium text-slate-300"
                >
                  ${item.value.toFixed(2)}
                </motion.span>
              </div>
              <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${pct}%` }}
                  transition={{ delay: i * 0.1, duration: 0.8, ease: 'easeOut' }}
                  className="h-full rounded-full"
                  style={{
                    background: item.color,
                    opacity: isHovered ? 1 : 0.7,
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-4 pt-3 border-t border-slate-700/20 flex items-center justify-between">
        <span className="text-xs text-slate-500">Total</span>
        <span className="text-sm font-bold text-slate-200 font-mono">${sum.toFixed(2)}</span>
      </div>
    </motion.div>
  );
};

export default CostBreakdown;
