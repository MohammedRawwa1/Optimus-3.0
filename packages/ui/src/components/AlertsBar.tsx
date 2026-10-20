import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import type { AlertItem } from './AlertBadge.js';
import { useSystemStatus, type SystemStatus } from './useSystemStatus.js';

export type { AlertItem };

interface AlertsBarProps {
  initialAlerts?: AlertItem[];
  /**
   * Live alerts from the orchestrator. When supplied the bar is controlled:
   * it renders exactly these and keeps in sync as new ones arrive. Dismissals
   * still hide the row locally until the next poll.
   */
  alerts?: AlertItem[];
  /** Hide the whole bar when there is nothing to report. Defaults to true. */
  hideWhenEmpty?: boolean;
}

export const AlertsBar: React.FC<AlertsBarProps> = ({ initialAlerts = [], alerts: liveAlerts, hideWhenEmpty = true }) => {
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [collapsed, setCollapsed] = useState(false);

  const source = liveAlerts ?? initialAlerts;
  const alerts = source.filter(a => !dismissed.includes(a.id));

  const dismissAlert = (id: string) => {
    setDismissed(prev => [...prev, id]);
  };

  // Nothing real to show — render nothing rather than an empty strip.
  if (hideWhenEmpty && alerts.length === 0) return null;

  return (
    <motion.div
      layout
      className="border-b border-slate-700/20 bg-slate-900/80 backdrop-blur-xl"
    >
      <div className="flex items-center justify-between px-4 py-1.5">
        <div className="flex items-center gap-2">
          <motion.div
            animate={{ scale: [1, 1.2, 1] }}
            transition={{ duration: 1.5, repeat: Infinity }}
            className="w-1.5 h-1.5 rounded-full bg-rose-400 shadow-lg shadow-rose-400/30"
          />
          <span className="text-[10px] font-medium text-slate-400">
            {alerts.length} alert{alerts.length !== 1 ? 's' : ''}
          </span>
        </div>
        <motion.button
          whileHover={{ scale: 1.05 }}
          onClick={() => setCollapsed(!collapsed)}
          className="text-[9px] text-slate-600 hover:text-slate-400 transition-colors"
        >
          {collapsed ? 'Expand' : 'Collapse'}
        </motion.button>
      </div>
      <AnimatePresence>
        {!collapsed && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="px-4 pb-2 space-y-1"
          >
            {alerts.map(alert => (
              <motion.div
                key={alert.id}
                layout
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs border
                  ${alert.severity === 'critical' ? 'bg-rose-500/10 border-rose-500/20 text-rose-200' : ''}
                  ${alert.severity === 'warning' ? 'bg-amber-500/10 border-amber-500/20 text-amber-200' : ''}
                  ${alert.severity === 'info' ? 'bg-blue-500/10 border-blue-500/20 text-blue-200' : ''}`}
              >
                <span className="text-[9px] font-bold uppercase">{alert.severity}</span>
                <span className="text-slate-300">{alert.title}</span>
                {alert.message && <span className="text-slate-500">— {alert.message}</span>}
                <span className="ml-auto text-slate-600 text-[9px]">{alert.timestamp}</span>
                <button onClick={() => dismissAlert(alert.id)} className="text-slate-600 hover:text-slate-400 text-xs ml-1">✕</button>
              </motion.div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};

function normalizeSeverity(raw: unknown): AlertItem['severity'] {
  const s = String(raw ?? 'info').toLowerCase();
  if (s === 'critical' || s === 'error') return 'critical';
  if (s === 'warning' || s === 'warn') return 'warning';
  return 'info';
}

/** Project the orchestrator's alert history onto the UI's alert shape. */
export function alertsFromStatus(status: SystemStatus): AlertItem[] {
  if (!status.online) return [];
  return (status.metrics?.alerts ?? []).slice(0, 8).map((a, i) => ({
    id: String((a as Record<string, unknown>).id ?? `alert-${i}`),
    severity: normalizeSeverity((a as Record<string, unknown>).severity),
    title: String((a as Record<string, unknown>).title ?? (a as Record<string, unknown>).name ?? (a as Record<string, unknown>).message ?? 'Alert'),
    message: String((a as Record<string, unknown>).message ?? ''),
    timestamp: String((a as Record<string, unknown>).timestamp ?? ''),
  }));
}

/**
 * Live alerts sourced from the orchestrator's observability alert history.
 * Pass an existing `status` (e.g. from a shared `useSystemStatus`) to avoid a
 * second polling loop.
 */
export function useLiveAlerts(status?: SystemStatus): { alerts: AlertItem[] } {
  const { status: polled } = useSystemStatus(status ? 0 : 6000);
  return { alerts: alertsFromStatus(status ?? polled) };
}

export default AlertsBar;
