import React, { useState } from 'react';
import { motion } from 'framer-motion';

interface ChatFooterBarProps {
  onSend?: (message: string) => void;
  placeholder?: string;
  disabled?: boolean;
  /**
   * Attach handler. The attach control is rendered ONLY when this is provided,
   * so a host that supplies its own attachment button does not end up showing
   * two paperclips (one of them dead).
   */
  onAttach?: () => void;
  /** True while an attachment is being uploaded; disables the attach control. */
  attaching?: boolean;
}

/**
 * The prompt row. Deliberately layout-neutral: no outer margins or card chrome,
 * so the host can place it in a bottom footer and own the surrounding surface.
 */
export const ChatFooterBar: React.FC<ChatFooterBarProps> = ({
  onSend,
  placeholder = 'Ask MIMO to do something...',
  disabled,
  onAttach,
  attaching,
}) => {
  const [value, setValue] = useState('');
  const [focused, setFocused] = useState(false);

  const handleSubmit = () => {
    if (!value.trim() || disabled) return;
    onSend?.(value.trim());
    setValue('');
  };

  return (
    <motion.div
      animate={focused ? { borderColor: 'rgba(59,130,246,0.35)' } : { borderColor: 'rgba(148,163,184,0.12)' }}
      className="flex items-center gap-2 bg-slate-800/60 backdrop-blur-xl border rounded-2xl px-3 py-2 transition-all shadow-lg"
    >
      {onAttach && (
        <motion.button
          type="button"
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          onClick={onAttach}
          disabled={attaching}
          aria-label="Attach files"
          title={attaching ? 'Uploading…' : 'Attach files for retrieval'}
          className={`shrink-0 w-8 h-8 rounded-lg border text-base transition-colors cursor-pointer
            ${attaching
              ? 'border-slate-700/40 bg-slate-800/50 text-slate-500 animate-pulse'
              : 'border-slate-700/40 bg-slate-800/60 text-slate-300 hover:text-white hover:border-slate-600'}`}
        >
          {attaching ? '…' : '📎'}
        </motion.button>
      )}

      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) handleSubmit(); }}
        placeholder={placeholder}
        disabled={disabled}
        aria-label="Prompt"
        className="flex-1 min-w-0 bg-transparent text-sm text-slate-200 placeholder:text-slate-600 outline-none disabled:opacity-50"
      />

      <motion.button
        type="button"
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        onClick={handleSubmit}
        disabled={disabled || !value.trim()}
        className="shrink-0 px-4 py-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-purple-600 text-white text-xs font-semibold
          hover:from-blue-500 hover:to-purple-500 transition-all shadow-lg shadow-indigo-600/20
          disabled:opacity-30 disabled:cursor-not-allowed"
      >
        Send
      </motion.button>
    </motion.div>
  );
};

export default ChatFooterBar;
