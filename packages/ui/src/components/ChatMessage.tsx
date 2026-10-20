import React, { useState, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';

export interface ChatMessageProps {
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp?: string;
  agent?: string;
  isStreaming?: boolean;
}

export const ChatMessage: React.FC<ChatMessageProps> = ({ role, content, timestamp, agent, isStreaming }) => {
  const isUser = role === 'user';
  const isAssistant = role === 'assistant';

  return (
    <motion.div
      initial={{ opacity: 0, y: 10, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
      className={`flex gap-3 ${isUser ? 'flex-row-reverse' : ''}`}
    >
      {/* Avatar */}
      <motion.div
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ type: 'spring', stiffness: 300, delay: 0.1 }}
        className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs font-bold shrink-0
          ${isAssistant ? 'bg-gradient-to-br from-blue-500 to-purple-600 text-white' : ''}
          ${isUser ? 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white' : ''}
          ${role === 'system' ? 'bg-slate-700 text-slate-300' : ''}`}
      >
        {isAssistant ? 'AI' : isUser ? 'U' : 'S'}
      </motion.div>

      {/* Content */}
      <div className={`max-w-[80%] ${isUser ? 'items-end' : 'items-start'} flex flex-col`}>
        <motion.div
          className={`rounded-2xl px-4 py-3 text-sm leading-relaxed
            ${isAssistant ? 'bg-slate-800/80 border border-slate-700/30 text-slate-200' : ''}
            ${isUser ? 'bg-blue-600/20 border border-blue-500/20 text-slate-200' : ''}
            ${role === 'system' ? 'bg-amber-500/10 border border-amber-500/20 text-amber-200' : ''}`}
        >
          {content}
          {isStreaming && (
            <motion.span
              animate={{ opacity: [1, 0, 1] }}
              transition={{ duration: 0.8, repeat: Infinity }}
              className="inline-block ml-1"
            >▊</motion.span>
          )}
        </motion.div>
        <div className="flex items-center gap-2 mt-1 px-1">
          {agent && <span className="text-[10px] text-slate-600 font-mono">{agent}</span>}
          {timestamp && <span className="text-[10px] text-slate-600">{timestamp}</span>}
        </div>
      </div>
    </motion.div>
  );
};

// ─── Chat Input ─────────────────────────────────────────────────────────────

interface ChatInputProps {
  onSend: (message: string) => void;
  placeholder?: string;
  disabled?: boolean;
}

export const ChatInput: React.FC<ChatInputProps> = ({ onSend, placeholder = 'Type a message...', disabled }) => {
  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  const handleSubmit = () => {
    if (!value.trim() || disabled) return;
    onSend(value.trim());
    setValue('');
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex items-center gap-2 bg-slate-800/60 border border-slate-700/30 rounded-2xl px-4 py-2
        focus-within:border-blue-500/40 focus-within:ring-1 focus-within:ring-blue-500/20 transition-all"
    >
      <input
        ref={inputRef}
        value={value}
        onChange={e => setValue(e.target.value)}
        onKeyDown={e => e.key === 'Enter' && handleSubmit()}
        placeholder={placeholder}
        disabled={disabled}
        className="flex-1 bg-transparent text-sm text-slate-200 placeholder:text-slate-600 outline-none disabled:opacity-50"
      />
      <motion.button
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        onClick={handleSubmit}
        disabled={disabled || !value.trim()}
        className="px-3 py-1.5 rounded-xl bg-blue-600/30 border border-blue-500/30 text-blue-300 text-xs font-semibold
          hover:bg-blue-600/40 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
      >
        Send
      </motion.button>
    </motion.div>
  );
};

export default ChatMessage;
