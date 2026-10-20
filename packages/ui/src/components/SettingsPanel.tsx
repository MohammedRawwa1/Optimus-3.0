import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

export interface SettingGroup {
  id: string;
  title: string;
  icon: string;
  settings: SettingRow[];
}

export interface SettingRow {
  id: string;
  label: string;
  description?: string;
  type: 'toggle' | 'select' | 'slider' | 'text';
  value: string | number | boolean;
  options?: string[];
}

export const DEFAULT_SETTINGS_GROUPS: SettingGroup[] = [
  {
    id: 'general', title: 'General', icon: '⚙',
    settings: [
      { id: 'max-agents', label: 'Max Agents', description: 'Maximum parallel agents', type: 'slider', value: 300 },
      { id: 'auto-recovery', label: 'Auto Recovery', description: 'Auto-recover failed agents', type: 'toggle', value: true },
    ],
  },
  {
    id: 'providers', title: 'Providers', icon: '◈',
    settings: [
      { id: 'fallback', label: 'Fallback Model', description: 'Model when primary unavailable', type: 'select', value: 'GPT-4o Mini', options: ['GPT-4o Mini', 'Claude Haiku', 'DeepSeek V3'] },
      { id: 'retry-limit', label: 'Retry Limit', type: 'slider', value: 3 },
    ],
  },
  {
    id: 'security', title: 'Security', icon: '◉',
    settings: [
      { id: 'ssrf', label: 'SSRF Protection', description: 'Block private IP requests', type: 'toggle', value: true },
      { id: 'doc-scan', label: 'Doc-Guard Scan', description: 'Scan attachments for threats', type: 'toggle', value: true },
    ],
  },
];

interface SettingsPanelProps {
  groups?: SettingGroup[];
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({ groups = DEFAULT_SETTINGS_GROUPS }) => {
  const [expanded, setExpanded] = useState<string>(groups[0]?.id ?? '');
  const [values, setValues] = useState<Record<string, string | number | boolean>>(() => {
    const v: Record<string, string | number | boolean> = {};
    groups.forEach(g => g.settings.forEach(s => { v[s.id] = s.value; }));
    return v;
  });

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-2xl bg-slate-900/60 backdrop-blur-xl border border-slate-700/30 p-5"
    >
      <h3 className="text-sm font-semibold text-slate-200 mb-3">Settings</h3>
      <div className="space-y-2">
        {groups.map(group => (
          <div key={group.id} className="rounded-xl border border-slate-700/20 overflow-hidden">
            <motion.button
              onClick={() => setExpanded(expanded === group.id ? '' : group.id)}
              className="w-full flex items-center justify-between p-3 bg-slate-800/40 hover:bg-slate-800/60 transition-colors"
            >
              <div className="flex items-center gap-2">
                <span>{group.icon}</span>
                <span className="text-xs font-medium text-slate-200">{group.title}</span>
              </div>
              <motion.span
                animate={{ rotate: expanded === group.id ? 180 : 0 }}
                className="text-slate-500 text-xs"
              >
                ▾
              </motion.span>
            </motion.button>
            <AnimatePresence>
              {expanded === group.id && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="px-3 pb-3 space-y-2"
                >
                  {group.settings.map(s => (
                    <div key={s.id} className="flex items-center justify-between py-2">
                      <div>
                        <p className="text-xs text-slate-300">{s.label}</p>
                        {s.description && <p className="text-[9px] text-slate-500">{s.description}</p>}
                      </div>
                      {s.type === 'toggle' && (
                        <motion.button
                          whileTap={{ scale: 0.95 }}
                          onClick={() => setValues(v => ({ ...v, [s.id]: !v[s.id] }))}
                          className={`w-9 h-5 rounded-full transition-colors relative ${values[s.id] ? 'bg-blue-500' : 'bg-slate-700'}`}
                        >
                          <motion.div
                            animate={{ x: values[s.id] ? 16 : 2 }}
                            className="w-3.5 h-3.5 bg-white rounded-full absolute top-0.5 shadow"
                          />
                        </motion.button>
                      )}
                      {s.type === 'slider' && (
                        <div className="flex items-center gap-2">
                          <input
                            type="range"
                            min={1}
                            max={500}
                            value={Number(values[s.id])}
                            onChange={e => setValues(v => ({ ...v, [s.id]: Number(e.target.value) }))}
                            className="w-20 h-1 appearance-none bg-slate-700 rounded-full outline-none [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:bg-blue-400 [&::-webkit-slider-thumb]:rounded-full"
                          />
                          <span className="text-[10px] text-slate-400 font-mono w-8 text-right">{String(values[s.id])}</span>
                        </div>
                      )}
                      {s.type === 'select' && s.options && (
                        <select
                          value={String(values[s.id])}
                          onChange={e => setValues(v => ({ ...v, [s.id]: e.target.value }))}
                          className="bg-slate-800 border border-slate-700 rounded-lg text-[10px] text-slate-300 px-2 py-1 outline-none"
                        >
                          {s.options.map(o => <option key={o} value={o}>{o}</option>)}
                        </select>
                      )}
                    </div>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        ))}
      </div>
    </motion.div>
  );
};

export default SettingsPanel;
