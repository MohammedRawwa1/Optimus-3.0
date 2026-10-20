import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'warning' | 'info';
  onConfirm: () => void;
  onCancel: () => void;
}

const variantConfig = {
  danger: { confirm: 'bg-rose-600 hover:bg-rose-500', icon: '⚠', iconBg: 'bg-rose-500/20 text-rose-300' },
  warning: { confirm: 'bg-amber-600 hover:bg-amber-500', icon: '⚡', iconBg: 'bg-amber-500/20 text-amber-300' },
  info: { confirm: 'bg-blue-600 hover:bg-blue-500', icon: 'ℹ', iconBg: 'bg-blue-500/20 text-blue-300' },
};

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open, title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel',
  variant = 'info', onConfirm, onCancel,
}) => {
  const cfg = variantConfig[variant];
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm"
          onClick={onCancel}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 20 }}
            transition={{ type: 'spring', stiffness: 300, damping: 25 }}
            onClick={e => e.stopPropagation()}
            className="bg-slate-900 border border-slate-700/50 rounded-2xl p-6 max-w-sm w-full mx-4 shadow-2xl shadow-black/40"
          >
            <div className="flex items-center gap-3 mb-4">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-lg ${cfg.iconBg}`}>
                {cfg.icon}
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-200">{title}</h3>
              </div>
            </div>
            <p className="text-sm text-slate-400 mb-6 leading-relaxed">{message}</p>
            <div className="flex items-center justify-end gap-2">
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={onCancel}
                className="text-xs font-medium text-slate-400 hover:text-slate-200 px-4 py-2 rounded-xl transition-colors"
              >
                {cancelLabel}
              </motion.button>
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={onConfirm}
                className={`text-xs font-semibold text-white px-5 py-2 rounded-xl transition-all shadow-lg ${cfg.confirm}`}
              >
                {confirmLabel}
              </motion.button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default ConfirmModal;
