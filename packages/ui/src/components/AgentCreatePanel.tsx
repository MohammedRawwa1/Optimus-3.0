import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

interface AgentCreatePanelProps {
  onClose?: () => void;
  onCreate?: (config: { name: string; role: string; provider: string; model: string }) => void;
  apiKeyConfigured?: boolean;
}

const roles = ['Research', 'Analysis', 'Code Gen', 'Data Extract', 'Verification', 'Reasoning'];
const providers = ['Anthropic', 'OpenAI', 'Groq', 'DeepSeek'];
const models: Record<string, string[]> = {
  Anthropic: ['Claude Opus 4', 'Claude Sonnet 4', 'Claude Haiku'],
  OpenAI: ['GPT-4o', 'GPT-4o Mini', 'GPT-4.1'],
  Groq: ['Llama 3.1 8B', 'Llama 3.1 70B', 'Mixtral 8x7B'],
  DeepSeek: ['DeepSeek V3', 'DeepSeek R1'],
};

export const AgentCreatePanel: React.FC<AgentCreatePanelProps> = ({ onClose, onCreate, apiKeyConfigured = false }) => {
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [role, setRole] = useState('Research');
  const [provider, setProvider] = useState('Anthropic');
  const [model, setModel] = useState(models.Anthropic[0]);

  const steps = [
    { title: 'Agent Name', icon: '◈' },
    { title: 'Choose Role', icon: '▸' },
    { title: 'Select Model', icon: '○' },
    { title: 'Confirm', icon: '✓' },
  ];

  const handleNext = () => {
    if (step < 3) setStep(s => s + 1);
    else onCreate?.({ name, role, provider, model });
  };

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      className="rounded-2xl bg-slate-900/80 backdrop-blur-xl border border-slate-700/30 p-6 max-w-md mx-auto"
    >
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold text-slate-200">Spawn New Agent</h3>
        <motion.button whileHover={{ scale: 1.1 }} whileTap={{ scale: 0.9 }} onClick={onClose} className="text-slate-500 hover:text-slate-300 transition-colors cursor-pointer">✕</motion.button>
      </div>

      {/* API Key Warning Banner */}
      {!apiKeyConfigured && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          className="mb-4 rounded-xl bg-amber-500/5 border border-amber-500/20 p-3"
        >
          <p className="text-[10px] text-amber-300/80 leading-relaxed">
            🔑 No API keys configured. Agents created here will appear in the list but
            require a valid provider API key (Anthropic, OpenAI, etc.) to execute tasks.
            {' '}<strong className="text-amber-200">Configure in Settings →</strong>
          </p>
        </motion.div>
      )}



      {/* Steps indicator */}
      <div className="flex items-center gap-2 mb-6">
        {steps.map((s, i) => (
          <React.Fragment key={i}>
            <motion.div
              animate={i <= step ? { backgroundColor: 'rgba(59,130,246,0.3)', borderColor: 'rgba(59,130,246,0.5)' } : {}}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors
                ${i <= step ? 'bg-blue-500/10 border-blue-500/30 text-blue-300' : 'bg-slate-800/50 border-slate-700/30 text-slate-500'}`}
            >
              <span>{s.icon}</span>
              <span>{s.title}</span>
            </motion.div>
            {i < steps.length - 1 && <div className="w-4 h-px bg-slate-700" />}
          </React.Fragment>
        ))}
      </div>

      {/* Content */}
      <AnimatePresence mode="wait">
        <motion.div
          key={step}
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -20 }}
          transition={{ duration: 0.2 }}
        >
          {step === 0 && (
            <div className="space-y-3">
              <label className="text-xs text-slate-400 font-medium">Agent Name</label>
              <input
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="e.g. Zeta-12"
                className="w-full bg-slate-800/60 border border-slate-700/30 rounded-xl px-4 py-3 text-sm text-slate-200 placeholder:text-slate-600 outline-none focus:border-blue-500/40 transition-colors"
              />
            </div>
          )}
          {step === 1 && (
            <div className="grid grid-cols-2 gap-2">
              {roles.map(r => (
                <motion.button
                  key={r}
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => setRole(r)}
                  className={`p-3 rounded-xl border text-sm font-medium transition-all text-left
                    ${role === r ? 'bg-blue-500/10 border-blue-500/30 text-blue-300' : 'bg-slate-800/40 border-slate-700/20 text-slate-400 hover:border-slate-600/40'}`}
                >
                  {r}
                </motion.button>
              ))}
            </div>
          )}
          {step === 2 && (
            <div className="space-y-3">
              <div className="flex gap-2 mb-3">
                {providers.map(p => (
                  <motion.button
                    key={p}
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => { setProvider(p); setModel(models[p][0]); }}
                    className={`px-3 py-1.5 rounded-lg border text-[10px] font-medium transition-all
                      ${provider === p ? 'bg-blue-500/10 border-blue-500/30 text-blue-300' : 'bg-slate-800/40 border-slate-700/20 text-slate-500'}`}
                  >
                    {p}
                  </motion.button>
                ))}
              </div>
              <div className="space-y-1.5">
                {models[provider]?.map(m => (
                  <motion.button
                    key={m}
                    whileHover={{ x: 4 }}
                    onClick={() => setModel(m)}
                    className={`w-full p-3 rounded-xl border text-left text-xs font-medium transition-all
                      ${model === m ? 'bg-blue-500/10 border-blue-500/30 text-blue-300' : 'bg-slate-800/40 border-slate-700/20 text-slate-400'}`}
                  >
                    {m}
                  </motion.button>
                ))}
              </div>
            </div>
          )}
          {step === 3 && (
            <div className="space-y-3 text-sm">
              <div className="flex justify-between py-2 border-b border-slate-700/20">
                <span className="text-slate-400">Name</span>
                <span className="text-slate-200 font-medium">{name || 'Unnamed'}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-slate-700/20">
                <span className="text-slate-400">Role</span>
                <span className="text-slate-200 font-medium">{role}</span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-400">Model</span>
                <span className="text-slate-200 font-medium">{model}</span>
              </div>
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      {/* Actions */}
      <div className="flex items-center justify-between mt-6">
        <motion.button
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
          onClick={() => step > 0 ? setStep(s => s - 1) : onClose?.()}
          className="text-xs text-slate-500 hover:text-slate-300 transition-colors px-4 py-2"
        >
          {step > 0 ? '← Back' : 'Cancel'}
        </motion.button>
        <motion.button
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
          onClick={handleNext}
          className="text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-purple-600 px-5 py-2 rounded-xl
            hover:from-blue-500 hover:to-purple-500 transition-all shadow-lg shadow-blue-600/20"
        >
          {step < 3 ? 'Next →' : '✓ Spawn Agent'}
        </motion.button>
      </div>
    </motion.div>
  );
};

export default AgentCreatePanel;
