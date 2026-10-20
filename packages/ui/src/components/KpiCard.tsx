import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';

export interface KpiCardProps {
  title?: string;
  label?: string;
  value: number | string;
  unit?: string;
  icon?: string | React.ReactNode;
  trend?: { value: number | string; positive: boolean; direction?: 'up' | 'down' };
  subtitle?: string;
  color?: 'blue' | 'emerald' | 'amber' | 'purple' | 'rose' | 'cyan';
  delay?: number;
}

const colorMap = {
  blue: { bg: 'from-blue-500/20 to-blue-600/5', border: 'border-blue-500/20', text: 'text-blue-400', glow: 'rgba(59,130,246,0.15)' },
  emerald: { bg: 'from-emerald-500/20 to-emerald-600/5', border: 'border-emerald-500/20', text: 'text-emerald-400', glow: 'rgba(52,211,153,0.15)' },
  amber: { bg: 'from-amber-500/20 to-amber-600/5', border: 'border-amber-500/20', text: 'text-amber-400', glow: 'rgba(251,191,36,0.15)' },
  purple: { bg: 'from-purple-500/20 to-purple-600/5', border: 'border-purple-500/20', text: 'text-purple-400', glow: 'rgba(168,85,247,0.15)' },
  rose: { bg: 'from-rose-500/20 to-rose-600/5', border: 'border-rose-500/20', text: 'text-rose-400', glow: 'rgba(244,63,94,0.15)' },
  cyan: { bg: 'from-cyan-500/20 to-cyan-600/5', border: 'border-cyan-500/20', text: 'text-cyan-400', glow: 'rgba(34,211,238,0.15)' },
};

function useCountUp(target: number, duration = 1.5): number {
  const [count, setCount] = useState(0);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    let start = 0;
    const step = target / (duration * 60);
    const timer = setInterval(() => {
      start += step;
      if (start >= target) {
        setCount(target);
        clearInterval(timer);
      } else {
        setCount(Math.floor(start));
      }
    }, 16);
    return () => clearInterval(timer);
  }, [target, duration]);

  return count;
}

export const KpiCard: React.FC<KpiCardProps> = ({
  title, label, value, unit, icon, trend, subtitle, color = 'blue', delay = 0,
}) => {
  const c = colorMap[color];
  const displayTitle = title || label || '';
  const isNumericValue = typeof value === 'number';
  const animatedValue = isNumericValue ? useCountUp(value) : 0;
  const [isHovered, setIsHovered] = useState(false);

  const displayValue = isNumericValue
    ? animatedValue.toLocaleString()
    : String(value);

  return (
    <motion.div
      initial={{ opacity: 0, y: 30 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay, duration: 0.5, ease: [0.25, 0.1, 0.25, 1] }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      whileHover={{ y: -4, scale: 1.01 }}
      className={`relative overflow-hidden rounded-2xl bg-gradient-to-br ${c.bg} border ${c.border}
        p-5 metric-card cursor-pointer`}
      style={{ boxShadow: isHovered ? `0 8px 32px ${c.glow}` : '0 1px 3px rgba(0,0,0,0.3)' }}
    >
      {/* Background glow */}
      <motion.div
        animate={isHovered ? { opacity: 0.6, scale: 1.5 } : { opacity: 0, scale: 1 }}
        transition={{ duration: 0.4 }}
        className="absolute -top-6 -right-6 w-24 h-24 rounded-full blur-2xl pointer-events-none"
        style={{ background: c.glow }}
      />

      <div className="flex items-start justify-between relative z-10">
        <div className="space-y-1">
          <p className="text-xs text-slate-500 font-medium tracking-wide uppercase">{displayTitle}</p>
          <div className="flex items-baseline gap-1">
            <motion.span
              className={`text-3xl font-bold tracking-tight ${c.text}`}
              layout
            >
              {displayValue}
            </motion.span>
            {unit && <span className="text-sm text-slate-500 font-medium">{unit}</span>}
          </div>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
        <motion.div
          animate={isHovered ? { rotate: 15, scale: 1.2 } : { rotate: 0, scale: 1 }}
          transition={{ duration: 0.3, ease: 'easeOut' }}
          className="text-2xl opacity-60"
        >
          {icon}
        </motion.div>
      </div>

      {trend && (
        <motion.div
          initial={{ opacity: 0, x: -10 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: delay + 0.3 }}
          className="mt-3 flex items-center gap-1.5 text-xs"
        >
          <motion.span
            animate={trend.positive ? { y: [0, -2, 0] } : { y: [0, 2, 0] }}
            transition={{ duration: 2, repeat: Infinity }}
            className={trend.positive ? 'text-emerald-400' : 'text-rose-400'}
          >
            {trend.positive ? '↑' : '↓'}
          </motion.span>
          <span className={trend.positive ? 'text-emerald-400' : 'text-rose-400'}>
            {Math.abs(Number(trend.value))}%
          </span>
          <span className="text-slate-500">vs last hour</span>
        </motion.div>
      )}
    </motion.div>
  );
};

export default KpiCard;
