import React from 'react';
import { motion } from 'framer-motion';

interface FooterStat {
  label: string;
  value: string;
  color: string;
}

interface FooterAction {
  label: string;
  variant: 'ghost' | 'primary';
  onClick: () => void;
}

interface FooterProps {
  version?: string;
  buildTime?: string;
  /** Live agent count. Omit it rather than passing a placeholder — the footer
   *  only prints this when a real number is available. */
  agentCount?: number;
  // Rich footer props used by pages
  page?: string;
  statusDot?: 'online' | 'offline' | 'warning' | 'error';
  statusText?: string;
  stats?: FooterStat[];
  actions?: FooterAction[];
}

export const Footer: React.FC<FooterProps> = ({
  version = '3.0.0', buildTime, agentCount,
  page, statusDot, statusText, stats, actions,
}) => {
  // Rich footer mode
  if (stats || actions) {
    const dotColor = statusDot === 'online' ? 'bg-emerald-400' :
      statusDot === 'error' || statusDot === 'offline' ? 'bg-red-400' : 'bg-amber-400';

    return (
      <motion.footer
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-3
          border-t border-slate-700/20 bg-slate-900/40"
      >
        <div className="flex items-center gap-4 text-[10px] text-slate-600">
          <span>MIMO v{version}</span>
          <span>•</span>
          <span>{page || 'Dashboard'}</span>
          {statusDot && (
            <>
              <span>•</span>
              <div className="flex items-center gap-1.5">
                <motion.div
                  animate={{ scale: [1, 1.3, 1] }}
                  transition={{ duration: 2, repeat: Infinity }}
                  className={`w-1.5 h-1.5 rounded-full ${dotColor}`}
                />
                <span className="text-slate-500">{statusText || 'Active'}</span>
              </div>
            </>
          )}
        </div>
        <div className="flex items-center gap-3 sm:gap-5">
          {stats && (
            <div className="flex items-center gap-3">
              {stats.map((s, i) => (
                <div key={i} className="flex items-center gap-1.5">
                  <span className="text-[10px] text-slate-500">{s.label}</span>
                  <span className={`text-[10px] font-mono font-semibold ${s.color}`}>{s.value}</span>
                </div>
              ))}
            </div>
          )}
          {actions && (
            <div className="flex items-center gap-2">
              {actions.map((a, i) => (
                <motion.button
                  key={i}
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={a.onClick}
                  className={`text-[10px] px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer
                    ${a.variant === 'primary'
                      ? 'bg-blue-600 text-white hover:bg-blue-500'
                      : 'text-slate-500 hover:text-slate-300 bg-slate-800/50 hover:bg-slate-700/50'
                    }`}
                >
                  {a.label}
                </motion.button>
              ))}
            </div>
          )}
        </div>
      </motion.footer>
    );
  }

  // Simple footer mode (original)
  return (
    <motion.footer
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="flex items-center justify-between px-6 py-3 border-t border-slate-700/20 bg-slate-900/40"
    >
      <div className="flex items-center gap-4 text-[10px] text-slate-600">
        <span>Optimus v{version}</span>
        {agentCount !== undefined && (
          <>
            <span>•</span>
            <span>{agentCount} agents</span>
          </>
        )}
        {buildTime && (
          <>
            <span>•</span>
            <span>Built {buildTime}</span>
          </>
        )}
      </div>
      <div className="flex items-center gap-3">
        <motion.a
          whileHover={{ color: '#94a3b8' }}
          href="/settings"
          className="text-[10px] text-slate-600 hover:text-slate-400 transition-colors"
        >
          API Keys
        </motion.a>
        <span className="text-[9px] text-slate-700">|</span>
        <motion.a
          whileHover={{ color: '#94a3b8' }}
          href="/api/v1/docs"
          target="_blank"
          rel="noopener noreferrer"
          className="text-[10px] text-slate-600 hover:text-slate-400 transition-colors"
        >
          API Docs
        </motion.a>
      </div>
    </motion.footer>
  );
};

interface MicroFooterProps {
  text?: string;
}

export const MicroFooter: React.FC<MicroFooterProps> = ({ text = '⚡ Optimus 3.0 — Agent Operations' }) => (
  <motion.div
    initial={{ opacity: 0 }}
    animate={{ opacity: 1 }}
    className="text-center py-2 text-[9px] text-slate-700"
  >
    {text}
  </motion.div>
);

export default Footer;
