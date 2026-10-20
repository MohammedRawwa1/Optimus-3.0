import React, { useState } from 'react';
import { motion } from 'framer-motion';

export interface MetricDataPoint {
  label: string;
  value: number;
  secondary?: number;
}

export function generateHourlyLabels(count = 24): string[] {
  return Array.from({ length: count }, (_, i) => `${i.toString().padStart(2, '0')}:00`);
}

export function generateRandomData(points: number, max = 100): number[] {
  return Array.from({ length: points }, () => Math.floor(Math.random() * max));
}

interface MetricChartProps {
  title: string;
  data: MetricDataPoint[];
  color?: string;
  gradientFrom?: string;
  gradientTo?: string;
  height?: number;
  showGrid?: boolean;
  /** Format a value for the grid labels and tooltip (e.g. currency). */
  formatValue?: (value: number) => string;
  /** Small badge next to the title, replacing the default "Live" tag. */
  badge?: string;
}

export const MetricChart: React.FC<MetricChartProps> = ({
  title, data, color = '#3b82f6',
  gradientFrom = 'rgba(59,130,246,0.3)',
  gradientTo = 'rgba(59,130,246,0)',
  height = 160, showGrid = true,
  formatValue = (v) => String(v),
  badge = 'Live',
}) => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const maxVal = Math.max(...data.map(d => d.value), 1);
  const chartWidth = 100;
  const barWidth = chartWidth / data.length;

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="rounded-2xl bg-slate-900/60 backdrop-blur-xl border border-slate-700/30 p-5"
    >
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold text-slate-200">{title}</h3>
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full" style={{ background: color }} />
          <span className="text-[10px] text-slate-500">{badge}</span>
        </div>
      </div>

      <div className="relative" style={{ height }}>
        {/* Grid lines */}
        {showGrid && [0, 25, 50, 75, 100].map(pct => (
          <div
            key={pct}
            className="absolute left-0 right-0 border-t border-slate-800/50"
            style={{ top: `${100 - pct}%` }}
          >
            <span className="absolute -top-2.5 -left-1 text-[9px] text-slate-600 font-mono">
              {formatValue(Math.round(maxVal * pct / 100))}
            </span>
          </div>
        ))}

        {/* Bars */}
        <svg className="w-full h-full" preserveAspectRatio="none" viewBox={`0 0 ${chartWidth} 100`}>
          <defs>
            <linearGradient id={`grad-${title.replace(/\s/g, '')}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={gradientFrom} />
              <stop offset="100%" stopColor={gradientTo} />
            </linearGradient>
          </defs>
          <motion.g
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.6 }}
          >
            {data.map((d, i) => {
              const barH = (d.value / maxVal) * 100;
              const x = (i / data.length) * 100;
              const w = barWidth * 0.7;
              return (
                <motion.rect
                  key={i}
                  x={x}
                  y={100 - barH}
                  width={w}
                  height={barH}
                  rx={1}
                  fill={`url(#grad-${title.replace(/\s/g, '')})`}
                  initial={{ y: 100, height: 0 }}
                  animate={{ y: 100 - barH, height: barH }}
                  transition={{ delay: i * 0.01, duration: 0.5, ease: 'easeOut' }}
                  onMouseEnter={() => setHoveredIndex(i)}
                  onMouseLeave={() => setHoveredIndex(null)}
                  style={{ cursor: 'pointer' }}
                />
              );
            })}
          </motion.g>
        </svg>

        {/* Tooltip */}
        {hoveredIndex !== null && data[hoveredIndex] && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="absolute top-0 left-1/2 -translate-x-1/2 bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 shadow-xl z-10 whitespace-nowrap"
          >
            <p className="text-xs font-medium text-slate-200">{data[hoveredIndex].label}</p>
            <p className="text-lg font-bold" style={{ color }}>{formatValue(data[hoveredIndex].value)}</p>
          </motion.div>
        )}
      </div>

      {/* Labels */}
      <div className="flex justify-between mt-2">
        {data.filter((_, i) => i % Math.max(1, Math.floor(data.length / 6)) === 0).map(d => (
          <span key={d.label} className="text-[9px] text-slate-600 font-mono">{d.label}</span>
        ))}
      </div>
    </motion.div>
  );
};

export default MetricChart;
