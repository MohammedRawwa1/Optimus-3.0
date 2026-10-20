import React, { useRef, useState } from 'react';
import { motion } from 'framer-motion';

interface SearchBarProps {
  onSearch?: (query: string) => void;
  placeholder?: string;
  className?: string;
}

export const SearchBar: React.FC<SearchBarProps> = ({
  onSearch,
  placeholder = 'Search agents, tasks, memory...',
  className = '',
}) => {
  const [focused, setFocused] = useState(false);
  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = () => {
    onSearch?.(value);
  };

  return (
    <motion.div
      animate={focused ? { scale: 1.01, borderColor: 'rgba(59,130,246,0.4)' } : { scale: 1, borderColor: 'rgba(148,163,184,0.1)' }}
      transition={{ duration: 0.2 }}
      className={`flex items-center gap-2 bg-slate-800/60 border rounded-xl px-4 py-2.5
        transition-colors ${className}`}
    >
      <span className="text-slate-500 text-sm">⌕</span>
      <input
        ref={inputRef}
        value={value}
        onChange={e => setValue(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={e => e.key === 'Enter' && handleSubmit()}
        placeholder={placeholder}
        className="flex-1 bg-transparent text-sm text-slate-200 placeholder:text-slate-600 outline-none"
      />
      {value && (
        <motion.button
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          onClick={() => { setValue(''); inputRef.current?.focus(); }}
          className="text-slate-600 hover:text-slate-400 text-xs transition-colors"
        >
          ✕
        </motion.button>
      )}
      <motion.button
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        onClick={handleSubmit}
        className="text-[10px] font-semibold text-blue-300 bg-blue-500/10 border border-blue-500/20 px-2.5 py-1 rounded-lg"
      >
        ⌕
      </motion.button>
    </motion.div>
  );
};

export default SearchBar;
