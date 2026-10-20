import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';

export interface TaskEvent {
  id: string;
  title: string;
  description?: string;
  status: 'running' | 'completed' | 'failed' | 'pending' | 'queued';
  agent?: string;
  timestamp: string;
  duration?: number;
}

export const DEFAULT_TASKS: TaskEvent[] = [
  { id: 't1', title: 'Research market trends', description: 'Analyzing Q3 data across 12 sources', status: 'completed', agent: 'Alpha-7', timestamp: '2m ago', duration: 45 },
  { id: 't2', title: 'Generate competitor report', description: 'Cross-referencing 5 competitors', status: 'running', agent: 'Beta-3', timestamp: '30s ago', duration: 120 },
  { id: 't3', title: 'Validate data quality', description: 'Fact-checking claims across outputs', status: 'queued', agent: 'Epsilon-5', timestamp: '--', duration: 30 },
  { id: 't4', title: 'Compile final summary', description: 'Assembling markdown deliverable', status: 'pending', agent: 'Gamma-9', timestamp: '--', duration: 15 },
];

const statusIcons: Record<string, string> = {
  running: '◉',
  completed: '✓',
  failed: '✕',
  pending: '○',
  queued: '◎',
};

const statusColors: Record<string, string> = {
  running: 'text-blue-400 border-blue-400/30 bg-blue-500/10',
  completed: 'text-emerald-400 border-emerald-400/30 bg-emerald-500/10',
  failed: 'text-rose-400 border-rose-400/30 bg-rose-500/10',
  pending: 'text-slate-500 border-slate-500/30 bg-slate-500/10',
  queued: 'text-slate-500 border-slate-500/30 bg-slate-500/10',
};

const progressBar: Record<string, string> = {
  running: 'bg-blue-400 animate-pulse',
  completed: 'bg-emerald-400',
  failed: 'bg-rose-400',
  pending: 'bg-slate-600',
  queued: 'bg-slate-700',
};

interface TaskTimelineProps {
  tasks?: TaskEvent[];
}

export const TaskTimeline: React.FC<TaskTimelineProps> = ({ tasks = DEFAULT_TASKS }) => (
  <motion.div
    initial={{ opacity: 0, y: 20 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.4 }}
    className="rounded-2xl bg-slate-900/60 backdrop-blur-xl border border-slate-700/30 p-5"
  >
    <h3 className="text-sm font-semibold text-slate-200 mb-4">Task Timeline</h3>
    <div className="space-y-3">
      <AnimatePresence>
        {tasks.map((task, i) => (
          <motion.div
            key={task.id}
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: i * 0.08, duration: 0.3 }}
            className="relative pl-8 pb-3 last:pb-0"
          >
            {/* Vertical line */}
            {i < tasks.length - 1 && (
              <div className="absolute left-[11px] top-5 bottom-0 w-px bg-slate-700/50" />
            )}
            {/* Status dot */}
            <motion.div
              animate={task.status === 'running' ? { scale: [1, 1.2, 1] } : {}}
              transition={{ duration: 1.5, repeat: task.status === 'running' ? Infinity : 0 }}
              className={`absolute left-0 top-0.5 w-6 h-6 rounded-full border flex items-center justify-center
                text-[10px] font-bold ${statusColors[task.status]}`}
            >
              {statusIcons[task.status]}
            </motion.div>
            {/* Content */}
            <div className="flex items-start justify-between">
              <div>
                <p className="text-sm font-medium text-slate-200">{task.title}</p>
                {task.description && <p className="text-xs text-slate-500 mt-0.5">{task.description}</p>}
                <div className="flex items-center gap-3 mt-1.5">
                  {task.agent && <span className="text-[10px] text-slate-500 font-mono">{task.agent}</span>}
                  <span className="text-[10px] text-slate-600">{task.timestamp}</span>
                  {task.duration && (
                    <span className="text-[10px] text-slate-600">~{task.duration}s</span>
                  )}
                </div>
              </div>
              {/* Mini progress bar */}
              {task.status === 'running' && (
                <div className="w-16 h-1 rounded-full bg-slate-700 overflow-hidden">
                  <motion.div
                    animate={{ width: ['30%', '80%', '45%', '90%'] }}
                    transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
                    className={`h-full rounded-full ${progressBar[task.status]}`}
                  />
                </div>
              )}
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  </motion.div>
);

export default TaskTimeline;
