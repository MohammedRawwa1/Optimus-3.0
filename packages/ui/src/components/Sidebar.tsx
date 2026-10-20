import React, { useCallback, useState } from 'react';
import { motion } from 'framer-motion';
import { ProviderStatusBar } from './ProviderStatusBar.js';

export interface NavItem {
  id: string;
  label: string;
  icon: string;
  badge?: number;
  href?: string;
}

const DEFAULT_NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: '◇' },
  { id: 'chat', label: 'Chat', icon: '✳' },
  { id: 'agents', label: 'Agents', icon: '◈' },
  { id: 'tasks', label: 'Tasks', icon: '▸' },
  { id: 'jobs', label: 'Jobs', icon: '⧗' },
  { id: 'swarm', label: 'Swarm', icon: '❖' },
  { id: 'skills', label: 'Skills', icon: '✦' },
  { id: 'workflows', label: 'Workflows', icon: '⛓' },
  { id: 'memory', label: 'Memory', icon: '◊' },
  { id: 'sessions', label: 'Sessions', icon: '▤' },
  { id: 'metrics', label: 'Metrics', icon: '◔' },
  { id: 'cost', label: 'Cost', icon: '$' },
  { id: 'system', label: 'System', icon: '◎' },
  { id: 'settings', label: 'Settings', icon: '⚙' },
];

/** Width of the resting icon rail and of the expanded panel, in px. */
const RAIL_WIDTH = 68;
const EXPANDED_WIDTH = 256;

interface SidebarProps {
  items?: NavItem[];
  activeItem?: string;
  onNavigate?: (id: string) => void;
  /**
   * Resting state. `true` (default) parks the sidebar as an icon rail that
   * expands on hover/focus; `false` pins it open. There is no toggle button —
   * the panel opens itself when you reach for it.
   */
  collapsed?: boolean;
  /** @deprecated The panel expands on hover now; kept for callers that still pass it. */
  onToggleCollapse?: () => void;
  systemStatus?: 'online' | 'degraded' | 'offline';
}

export const Sidebar: React.FC<SidebarProps> = ({
  items = DEFAULT_NAV_ITEMS,
  activeItem = 'dashboard',
  onNavigate,
  collapsed = true,
  systemStatus = 'online',
}) => {
  // Hover *or* keyboard focus opens the panel, so it is usable without a mouse
  // and without a dedicated toggle.
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const expanded = !collapsed || hovered || focused;

  const open = useCallback(() => setHovered(true), []);
  const close = useCallback(() => setHovered(false), []);

  const statusColors = {
    online: { dot: 'bg-emerald-400', glow: 'rgba(52,211,153,0.45)', text: 'All systems nominal' },
    degraded: { dot: 'bg-amber-400', glow: 'rgba(251,191,36,0.45)', text: 'Degraded performance' },
    offline: { dot: 'bg-red-400', glow: 'rgba(248,113,113,0.45)', text: 'System offline' },
  };
  const status = statusColors[systemStatus];

  return (
    <motion.aside
      initial={false}
      animate={{ width: expanded ? EXPANDED_WIDTH : RAIL_WIDTH }}
      transition={{ duration: 0.28, ease: [0.25, 0.1, 0.25, 1] }}
      onMouseEnter={open}
      onMouseLeave={close}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={() => setFocused(false)}
      className={`absolute inset-y-0 left-0 z-40 flex flex-col overflow-hidden
        bg-slate-900/85 backdrop-blur-xl border-r border-slate-700/30
        ${expanded ? 'shadow-2xl shadow-black/50' : 'shadow-none'}`}
      aria-label="Primary navigation"
    >
      {/* Rail affordance: a hairline that lights up when the panel can expand. */}
      <motion.div
        aria-hidden
        animate={{ opacity: expanded ? 0 : 1 }}
        className="pointer-events-none absolute inset-y-0 right-0 w-px
          bg-gradient-to-b from-transparent via-blue-400/40 to-transparent"
      />

      {/* Brand */}
      <div className={`flex items-center gap-3 border-b border-slate-700/20 ${expanded ? 'p-5' : 'px-4 py-5'}`}>
        <motion.div
          whileHover={{ rotate: 180, scale: 1.08 }}
          transition={{ duration: 0.45, ease: 'easeInOut' }}
          className="w-9 h-9 shrink-0 rounded-xl bg-gradient-to-br from-blue-500 via-indigo-500 to-purple-600
            flex items-center justify-center text-white font-bold text-lg shadow-lg shadow-indigo-500/25"
        >
          ⚡
        </motion.div>
        {expanded && (
          <motion.div
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.2 }}
            className="min-w-0 flex-1"
          >
            <h1 className="font-bold text-[15px] leading-tight text-white tracking-tight">Optimus 3.0</h1>
            <p className="text-[10px] text-slate-500 font-medium tracking-widest uppercase">Agent Operations</p>
          </motion.div>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto overflow-x-hidden p-3 space-y-1">
        {items.map((item) => {
          const active = activeItem === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate?.(item.id)}
              title={expanded ? undefined : item.label}
              aria-current={active ? 'page' : undefined}
              className={`group relative flex w-full items-center rounded-xl text-sm cursor-pointer
                transition-colors duration-200
                ${expanded ? 'gap-3 px-3 py-2.5' : 'justify-center px-0 py-2.5'}
                ${active ? 'text-blue-300 bg-blue-500/10' : 'text-slate-400 hover:text-slate-100 hover:bg-white/5'}`}
            >
              {active && (
                <motion.div
                  layoutId="activeNav"
                  className="absolute inset-0 rounded-xl bg-gradient-to-r from-blue-500/15 to-transparent"
                  transition={{ type: 'spring', stiffness: 320, damping: 30 }}
                />
              )}
              {active && (
                <motion.span
                  layoutId="activeNavBar"
                  className="absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-full bg-blue-400"
                />
              )}
              <span className={`relative z-10 text-lg leading-none ${active ? '' : 'opacity-80 group-hover:opacity-100'}`}>
                {item.icon}
              </span>
              {expanded && (
                <span className="relative z-10 truncate font-medium">{item.label}</span>
              )}
              {expanded && item.badge !== undefined && item.badge > 0 && (
                <span
                  className={`relative z-10 ml-auto rounded-full px-2 py-0.5 text-[10px] font-bold
                    ${active ? 'bg-blue-500/20 text-blue-300' : 'bg-slate-700/50 text-slate-400'}`}
                >
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <ProviderStatusBar collapsed={!expanded} />

      {/* System status */}
      <div className={`border-t border-slate-700/20 ${expanded ? 'p-4' : 'px-4 py-4'}`}>
        <div className={`flex items-center ${expanded ? 'gap-3 px-1' : 'justify-center'}`}>
          <motion.div
            animate={{ scale: [1, 1.3, 1] }}
            transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
            className={`w-2 h-2 rounded-full ${status.dot}`}
            style={{ boxShadow: `0 0 8px ${status.glow}` }}
          />
          {expanded && (
            <motion.span
              initial={{ opacity: 0 }}
              animate={{ opacity: [0.6, 1, 0.6] }}
              transition={{ duration: 3, repeat: Infinity }}
              className="truncate text-xs font-medium text-slate-500"
            >
              {status.text}
            </motion.span>
          )}
        </div>
      </div>
    </motion.aside>
  );
};

export default Sidebar;
