import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

export type AlertSeverity = 'critical' | 'warning' | 'info';

export interface AlertItem {
  id: string;
  severity: AlertSeverity;
  title: string;
  message?: string;
  timestamp: string;
  dismissed?: boolean;
}

interface AlertBadgeProps {
  severity: AlertSeverity;
  count: number;
  onClick?: () => void;
}

const severityConfig: Record<AlertSeverity, { color: string; glow: string; icon: string; bg: string }> = {
  critical: { color: 'bg-rose-500', glow: 'shadow-rose-500/50', icon: '⚠', bg: 'bg-rose-500/10 text-rose-300 border-rose-500/20' },
  warning: { color: 'bg-amber-500', glow: 'shadow-amber-500/50', icon: '⚡', bg: 'bg-amber-500/10 text-amber-300 border-amber-500/20' },
  info: { color: 'bg-blue-500', glow: 'shadow-blue-500/50', icon: 'ℹ', bg: 'bg-blue-500/10 text-blue-300 border-blue-500/20' },
};

export const AlertBadge: React.FC<AlertBadgeProps> = ({ severity, count, onClick }) => {
  const cfg = severityConfig[severity];
  return (
    <motion.button
      whileHover={{ scale: 1.1 }}
      whileTap={{ scale: 0.9 }}
      onClick={onClick}
      className="relative"
    >
      <span className={`w-2 h-2 rounded-full ${cfg.color} ${cfg.glow} shadow-lg block`} />
      {count > 0 && (
        <motion.span
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          className={`absolute -top-2 -right-2 text-[9px] font-bold px-1.5 py-0.5 rounded-full ${cfg.bg}`}
        >
          {count}
        </motion.span>
      )}
    </motion.button>
  );
};

// ─── Alert List ─────────────────────────────────────────────────────────────

interface AlertListProps {
  alerts: AlertItem[];
  onDismiss?: (id: string) => void;
  maxHeight?: number;
}

export const AlertList: React.FC<AlertListProps> = ({ alerts, onDismiss, maxHeight = 300 }) => {
  const active = alerts.filter(a => !a.dismissed);
  return (
    <div className="space-y-1.5" style={{ maxHeight, overflowY: 'auto' }}>
      <AnimatePresence mode="popLayout">
        {active.map((alert) => {
          const cfg = severityConfig[alert.severity];
          return (
            <motion.div
              key={alert.id}
              layout
              initial={{ opacity: 0, x: -20, height: 0 }}
              animate={{ opacity: 1, x: 0, height: 'auto' }}
              exit={{ opacity: 0, x: 20, height: 0 }}
              transition={{ duration: 0.3 }}
              className={`flex items-start gap-3 p-3 rounded-xl border ${cfg.bg} backdrop-blur-sm`}
            >
              <span className="text-sm mt-0.5">{cfg.icon}</span>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold text-slate-200">{alert.title}</p>
                {alert.message && <p className="text-[10px] text-slate-400 mt-0.5">{alert.message}</p>}
                <p className="text-[9px] text-slate-600 mt-1">{alert.timestamp}</p>
              </div>
              {onDismiss && (
                <button
                  onClick={() => onDismiss(alert.id)}
                  className="text-slate-600 hover:text-slate-400 text-xs transition-colors"
                >
                  ✕
                </button>
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
      {active.length === 0 && (
        <p className="text-xs text-slate-500 text-center py-4">No active alerts</p>
      )}
    </div>
  );
};

export default AlertBadge;
