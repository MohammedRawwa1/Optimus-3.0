import React from 'react';
import { motion } from 'framer-motion';

interface HeaderBadgeProps {
  label: string;
  count?: number;
  dotColor?: 'emerald' | 'amber' | 'red' | 'blue';
  variant?: 'emerald' | 'amber' | 'red' | 'blue' | 'cyan' | 'purple';
}

const dotColors = {
  emerald: 'bg-emerald-400 shadow-emerald-400/50',
  amber: 'bg-amber-400 shadow-amber-400/50',
  red: 'bg-red-400 shadow-red-400/50',
  blue: 'bg-blue-400 shadow-blue-400/50',
  cyan: 'bg-cyan-400 shadow-cyan-400/50',
  purple: 'bg-purple-400 shadow-purple-400/50',
};

const variantTitles: Record<string, string> = {
  emerald: 'text-emerald-300',
  amber: 'text-amber-300',
  red: 'text-red-300',
  blue: 'text-blue-300',
  cyan: 'text-cyan-300',
  purple: 'text-purple-300',
};

export const HeaderBadge: React.FC<HeaderBadgeProps> = ({ label, count, dotColor, variant }) => {
  const effectiveDotColor = dotColor || (variant as 'emerald' | 'amber' | 'red' | 'blue' | 'cyan' | 'purple' | undefined) || 'blue';
  const val = effectiveDotColor as keyof typeof dotColors;
  const dotClass = dotColors[val] || dotColors.blue;
  const textClass = variant ? (variantTitles[variant] || 'text-slate-400') : 'text-slate-400';

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800/50 border border-slate-700/30"
    >
      <motion.div
        animate={{ scale: [1, 1.3, 1] }}
        transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
        className={`w-1.5 h-1.5 rounded-full ${dotClass} shadow-lg`}
      />
      <span className={`text-xs font-medium ${textClass}`}>{label}</span>
      {count !== undefined && (
        <span className="text-xs font-bold text-slate-200 bg-slate-700/50 px-1.5 py-0.5 rounded">{count}</span>
      )}
    </motion.div>
  );
};

export const LiveDot: React.FC<{ pulse?: boolean }> = ({ pulse = true }) => (
  <motion.div
    animate={pulse ? { scale: [1, 1.4, 1], opacity: [0.7, 1, 0.7] } : {}}
    transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
    className="w-2 h-2 rounded-full bg-emerald-400 shadow-lg shadow-emerald-400/50"
  />
);

export default HeaderBadge;
