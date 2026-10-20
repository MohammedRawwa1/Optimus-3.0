'use client';

import React, {
  useState, useRef, useCallback, useEffect, useMemo, memo,
  type DragEvent,
} from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { PageTransition } from '@optimus/ui';
import {
  fetchWorkflows,
  saveWorkflow,
  validateWorkflow,
  runWorkflow,
  fetchWorkflowRun,
  cancelWorkflowRun,
  exportWorkflow,
  deleteWorkflow,
  type WorkflowDefinitionDef,
  type WorkflowStepDef,
  type WorkflowStepType,
  type WorkflowValidation,
  type WorkflowRunState,
  type WorkflowNodeStatus,
} from '../../lib/api';

// =============================================================================
// Step type catalogue (the palette)
// =============================================================================

interface StepTypeInfo {
  type: WorkflowStepType;
  icon: string;
  label: string;
  color: string;
  rgb: string;
  description: string;
  defaultConfig: Record<string, string | number | boolean>;
}

const STEP_TYPES: StepTypeInfo[] = [
  { type: 'trigger', icon: '⚡', label: 'Trigger', color: 'from-amber-500 to-orange-600', rgb: '245,158,11', description: 'Starts the workflow on an event', defaultConfig: { event: 'custom' } },
  { type: 'action', icon: '▸', label: 'Action', color: 'from-blue-500 to-indigo-600', rgb: '59,130,246', description: 'Execute an agent task', defaultConfig: { agent: '', task: '', timeout: 120 } },
  { type: 'condition', icon: '◈', label: 'Condition', color: 'from-purple-500 to-violet-600', rgb: '168,85,247', description: 'Branch on the previous output', defaultConfig: { operator: 'contains', value: '' } },
  { type: 'wait', icon: '◉', label: 'Wait', color: 'from-cyan-500 to-teal-600', rgb: '34,211,238', description: 'Pause for a duration', defaultConfig: { duration: 30, unit: 'seconds' } },
  { type: 'notification', icon: '✉', label: 'Notify', color: 'from-rose-500 to-pink-600', rgb: '244,63,94', description: 'Send a notification', defaultConfig: { channel: '#general', message: '' } },
  { type: 'subflow', icon: '◆', label: 'Subflow', color: 'from-emerald-500 to-green-600', rgb: '16,185,129', description: 'Nest another workflow', defaultConfig: { workflowId: '' } },
];

const TYPE_MAP: Record<WorkflowStepType, StepTypeInfo> = Object.fromEntries(
  STEP_TYPES.map((s) => [s.type, s])
) as Record<WorkflowStepType, StepTypeInfo>;

const NODE_W = 300;
const NODE_H = 92;
const GAP = 56;
const GRID = 8;

const NODE_STATUS_STYLE: Record<WorkflowNodeStatus, { ring: string; led: string; pulse: boolean }> = {
  pending: { ring: 'rgba(100,116,139,0.35)', led: 'bg-slate-500', pulse: false },
  running: { ring: 'rgba(59,130,246,0.9)', led: 'bg-blue-400', pulse: true },
  completed: { ring: 'rgba(16,185,129,0.85)', led: 'bg-emerald-400', pulse: false },
  failed: { ring: 'rgba(244,63,94,0.9)', led: 'bg-rose-400', pulse: true },
  skipped: { ring: 'rgba(148,163,184,0.4)', led: 'bg-slate-600', pulse: false },
  cancelled: { ring: 'rgba(251,191,36,0.85)', led: 'bg-amber-400', pulse: false },
};

function snap(v: number): number {
  return Math.round(v / GRID) * GRID;
}

// =============================================================================
// Connection lines
// =============================================================================

const Connections = memo(function Connections({ steps }: { steps: WorkflowStepDef[] }) {
  if (steps.length < 2) return null;
  return (
    <svg className="absolute inset-0 pointer-events-none z-10" style={{ width: '100%', height: '100%' }}>
      <defs>
        <marker id="wf-arrow" markerWidth="9" markerHeight="7" refX="8" refY="3.5" orient="auto">
          <polygon points="0 0, 9 3.5, 0 7" fill="rgba(148,163,184,0.5)" />
        </marker>
      </defs>
      {steps.slice(0, -1).map((from, i) => {
        const to = steps[i + 1];
        const color = from.type === 'condition' ? '#a855f7' : from.type === 'trigger' ? '#f59e0b' : '#3b82f6';
        const x1 = from.x + NODE_W / 2;
        const y1 = from.y + NODE_H;
        const x2 = to.x + NODE_W / 2;
        const y2 = to.y;
        const dy = Math.abs(y2 - y1);
        const c = Math.max(36, dy * 0.5);
        const path = `M ${x1} ${y1} C ${x1} ${y1 + c}, ${x2} ${y2 - c}, ${x2} ${y2}`;
        const dashed = from.type === 'condition';
        return (
          <g key={`conn-${i}`}>
            <path d={path} fill="none" stroke={color} strokeWidth="7" strokeOpacity="0.07" />
            <path d={path} fill="none" stroke={color} strokeWidth="2" strokeOpacity="0.5"
              strokeDasharray={dashed ? '7,5' : 'none'} markerEnd="url(#wf-arrow)" />
          </g>
        );
      })}
    </svg>
  );
});

// =============================================================================
// Palette card
// =============================================================================

function PaletteCard({ info, onDragStart, onAdd }: { info: StepTypeInfo; onDragStart: (e: DragEvent, t: WorkflowStepType) => void; onAdd: (t: WorkflowStepType) => void }) {
  return (
    <div
      draggable
      onDragStart={(e) => onDragStart(e, info.type)}
      onClick={() => onAdd(info.type)}
      className="group flex items-center gap-3 p-2.5 rounded-xl bg-slate-900/60 border border-slate-700/25
        hover:border-slate-500/50 hover:bg-slate-800/70 cursor-grab active:cursor-grabbing
        transition-all duration-150 select-none"
    >
      <div className={`w-8 h-8 rounded-lg bg-gradient-to-br ${info.color} flex items-center justify-center text-sm shadow-lg shrink-0`}>
        {info.icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold text-slate-200 leading-tight">{info.label}</p>
        <p className="text-[9px] text-slate-500 truncate">{info.description}</p>
      </div>
      <span className="text-slate-600 group-hover:text-slate-300 text-xs transition-colors">＋</span>
    </div>
  );
}

// =============================================================================
// Canvas node — pointer-drag (follows the cursor), status LED, memoized
// =============================================================================

interface FlowNodeProps {
  step: WorkflowStepDef;
  index: number;
  total: number;
  selected: boolean;
  status: WorkflowNodeStatus | undefined;
  invalid: boolean;
  onSelect: (id: string) => void;
  onMove: (id: string, x: number, y: number) => void;
  onDelete: (id: string) => void;
}

const FlowNode = memo(function FlowNode({ step, index, total, selected, status, invalid, onSelect, onMove, onDelete }: FlowNodeProps) {
  const info = TYPE_MAP[step.type];
  const [pos, setPos] = useState({ x: step.x, y: step.y });
  const dragging = useRef(false);
  const start = useRef({ px: 0, py: 0, x: 0, y: 0 });
  const raf = useRef<number | null>(null);
  const pending = useRef<{ x: number; y: number } | null>(null);

  // Follow external position changes (auto-layout) unless mid-drag.
  useEffect(() => {
    if (!dragging.current) setPos({ x: step.x, y: step.y });
  }, [step.x, step.y]);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    if (e.button !== 0) return;
    dragging.current = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    start.current = { px: e.clientX, py: e.clientY, x: pos.x, y: pos.y };
    onSelect(step.id);
  }, [pos.x, pos.y, step.id, onSelect]);

  const flush = useCallback(() => {
    raf.current = null;
    if (pending.current) onMove(step.id, pending.current.x, pending.current.y);
  }, [onMove, step.id]);

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    if (!dragging.current) return;
    const nx = Math.max(0, start.current.x + (e.clientX - start.current.px));
    const ny = Math.max(0, start.current.y + (e.clientY - start.current.py));
    pending.current = { x: nx, y: ny };
    setPos({ x: nx, y: ny }); // instantaneous local feedback
    if (raf.current == null) raf.current = requestAnimationFrame(flush);
  }, [flush]);

  const onPointerUp = useCallback((e: React.PointerEvent) => {
    if (!dragging.current) return;
    dragging.current = false;
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    if (raf.current != null) { cancelAnimationFrame(raf.current); raf.current = null; }
    if (pending.current) {
      const snapped = { x: snap(pending.current.x), y: snap(pending.current.y) };
      setPos(snapped);
      onMove(step.id, snapped.x, snapped.y);
    }
    pending.current = null;
  }, [onMove, step.id]);

  const st = status ? NODE_STATUS_STYLE[status] : null;
  const ring = invalid
    ? 'rgba(244,63,94,0.9)'
    : selected
      ? `rgba(${info.rgb},0.95)`
      : st?.ring ?? 'rgba(51,65,85,0.6)';

  return (
    <div
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      className="absolute select-none touch-none"
      style={{
        left: 0,
        top: 0,
        width: NODE_W,
        transform: `translate(${pos.x}px, ${pos.y}px)`,
        cursor: dragging.current ? 'grabbing' : 'grab',
        zIndex: selected ? 30 : 20,
        filter: st?.pulse ? `drop-shadow(0 0 12px ${ring})` : undefined,
        transition: dragging.current ? 'none' : 'filter 150ms ease',
      }}
    >
      {/* input port */}
      {index > 0 && <div className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-slate-800 border-2 border-slate-600 z-10" />}

      <div
        className="rounded-xl overflow-hidden border bg-slate-950/90 backdrop-blur-xl"
        style={{ borderColor: ring, boxShadow: selected ? `0 0 0 1px ${ring}, 0 10px 34px rgba(0,0,0,0.45)` : '0 2px 10px rgba(0,0,0,0.35)' }}
      >
        <div className={`h-1 bg-gradient-to-r ${info.color}`} />
        <div className="p-3">
          <div className="flex items-center justify-between mb-1.5">
            <div className="flex items-center gap-2 min-w-0">
              <div className={`w-7 h-7 rounded-lg bg-gradient-to-br ${info.color} flex items-center justify-center text-xs shadow-lg shrink-0`}>
                {info.icon}
              </div>
              <div className="min-w-0">
                <p className="text-[12px] font-semibold text-slate-100 truncate">{step.label}</p>
                <p className="text-[9px] text-slate-500 truncate">{info.label} · {step.description}</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {st && <span className={`w-1.5 h-1.5 rounded-full ${st.led} ${st.pulse ? 'animate-pulse' : ''}`} />}
              <span className="text-[9px] text-slate-600 font-mono">#{index + 1}</span>
              <button
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => { e.stopPropagation(); onDelete(step.id); }}
                className="text-slate-600 hover:text-rose-400 transition-colors text-[11px] leading-none p-0.5"
              >
                ✕
              </button>
            </div>
          </div>
          <div className="flex items-center gap-1.5 text-[9px] text-slate-500">
            {Object.entries(step.config).slice(0, 2).map(([k, v]) => (
              <span key={k} className="px-1.5 py-0.5 rounded bg-slate-800/70 font-mono truncate">{k}: {String(v) || '—'}</span>
            ))}
            {Object.keys(step.config).length > 2 && <span className="text-slate-600">+{Object.keys(step.config).length - 2}</span>}
          </div>
        </div>
      </div>

      {/* output port */}
      {index < total - 1 && (
        <div className="flex justify-center pt-1">
          <div className="w-3 h-3 rounded-full bg-slate-800 border-2 border-slate-600 relative z-10">
            <div className="absolute inset-0.5 rounded-full bg-slate-500" />
          </div>
        </div>
      )}
    </div>
  );
});
FlowNode.displayName = 'FlowNode';

// =============================================================================
// Properties panel
// =============================================================================

function PropertiesPanel({ step, status, output, onChange, onClose, onDelete }: {
  step: WorkflowStepDef;
  status?: WorkflowNodeStatus;
  output?: string;
  onChange: (id: string, key: string, value: string | number | boolean) => void;
  onClose: () => void;
  onDelete: (id: string) => void;
}) {
  const info = TYPE_MAP[step.type];
  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }}
      className="w-72 shrink-0 rounded-2xl bg-slate-950/80 backdrop-blur-2xl border border-slate-700/30 p-4 overflow-y-auto"
      style={{ maxHeight: 'calc(100vh - 190px)' }}
    >
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <div className={`w-6 h-6 rounded-md bg-gradient-to-br ${info.color} flex items-center justify-center text-[10px]`}>{info.icon}</div>
          <h3 className="text-sm font-semibold text-white">Step Config</h3>
        </div>
        <div className="flex items-center gap-1">
          <button onClick={() => onDelete(step.id)} className="text-[10px] px-2 py-1 rounded bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 transition-colors">Delete</button>
          <button onClick={onClose} className="text-slate-500 hover:text-slate-300 transition-colors text-xs px-1">✕</button>
        </div>
      </div>

      {status && (
        <div className="mb-3 flex items-center gap-2 text-[10px]">
          <span className={`w-1.5 h-1.5 rounded-full ${NODE_STATUS_STYLE[status].led}`} />
          <span className="text-slate-400 capitalize">{status}</span>
        </div>
      )}

      <div className="space-y-3">
        <div>
          <label className="text-[10px] text-slate-500 font-medium block mb-1">Label</label>
          <input value={step.label} onChange={(e) => onChange(step.id, 'label', e.target.value)}
            className="w-full bg-slate-900/70 border border-slate-700/40 rounded-lg px-3 py-2 text-xs text-slate-200 outline-none focus:border-blue-500/50 transition-colors" />
        </div>
        <div>
          <label className="text-[10px] text-slate-500 font-medium block mb-1">Description</label>
          <input value={step.description} onChange={(e) => onChange(step.id, 'description', e.target.value)}
            className="w-full bg-slate-900/70 border border-slate-700/40 rounded-lg px-3 py-2 text-xs text-slate-200 outline-none focus:border-blue-500/50 transition-colors" />
        </div>

        <div className="pt-2 border-t border-slate-700/20">
          <p className="text-[10px] text-slate-500 font-medium mb-2">{info.label} configuration</p>
          <div className="space-y-2">
            {Object.entries(step.config).map(([key, val]) => (
              <div key={key}>
                <label className="text-[10px] text-slate-600 block mb-0.5 capitalize">{key.replace(/_/g, ' ')}</label>
                {typeof val === 'number' ? (
                  <div className="flex items-center gap-2">
                    <input type="range" min={1} max={300} value={val}
                      onChange={(e) => onChange(step.id, key, Number(e.target.value))}
                      className="flex-1 h-1 appearance-none bg-slate-700 rounded-full outline-none
                        [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3
                        [&::-webkit-slider-thumb]:bg-blue-400 [&::-webkit-slider-thumb]:rounded-full" />
                    <span className="text-[10px] text-slate-400 font-mono w-8 text-right">{val}</span>
                  </div>
                ) : (
                  <input value={String(val)} onChange={(e) => onChange(step.id, key, e.target.value)}
                    className="w-full bg-slate-900/70 border border-slate-700/40 rounded-lg px-3 py-1.5 text-[10px] text-slate-200 outline-none focus:border-blue-500/50 transition-colors font-mono" />
                )}
              </div>
            ))}
          </div>
        </div>

        {output !== undefined && (
          <div className="pt-2 border-t border-slate-700/20">
            <p className="text-[10px] text-slate-500 font-medium mb-1">Last output</p>
            <p className="text-[10px] text-slate-300 bg-slate-900/70 rounded-lg p-2 font-mono whitespace-pre-wrap break-words max-h-32 overflow-y-auto">{output}</p>
          </div>
        )}
      </div>
    </motion.div>
  );
}

// =============================================================================
// Run gauge (automotive dial)
// =============================================================================

function RunGauge({ run }: { run: WorkflowRunState | null }) {
  const total = run ? Object.keys(run.nodeStates).length : 0;
  const done = run ? Object.values(run.nodeStates).filter((s) => s === 'completed' || s === 'failed' || s === 'skipped' || s === 'cancelled').length : 0;
  const pct = total > 0 ? done / total : 0;
  const active = run?.status === 'running';
  const color = run?.status === 'failed' ? '#f43f5e' : run?.status === 'cancelled' ? '#fbbf24' : run?.status === 'completed' ? '#10b981' : active ? '#3b82f6' : '#334155';
  const R = 42;
  const C = 2 * Math.PI * R;
  const dash = C * 0.75; // 270° sweep
  return (
    <div className="rounded-2xl bg-slate-950/70 border border-slate-700/30 p-5 flex items-center gap-5">
      <div className="relative w-28 h-28 shrink-0">
        <svg viewBox="0 0 100 100" className="w-full h-full -rotate-[135deg]">
          <circle cx="50" cy="50" r={R} fill="none" stroke="rgba(51,65,85,0.5)" strokeWidth="7"
            strokeDasharray={`${dash} ${C}`} strokeLinecap="round" />
          <circle cx="50" cy="50" r={R} fill="none" stroke={color} strokeWidth="7"
            strokeDasharray={`${dash * pct} ${C}`} strokeLinecap="round"
            style={{ transition: 'stroke-dasharray 400ms ease, stroke 300ms ease', filter: active ? `drop-shadow(0 0 6px ${color})` : undefined }} />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-xl font-bold font-mono text-white">{Math.round(pct * 100)}%</span>
          <span className="text-[9px] uppercase tracking-wider text-slate-500 capitalize">{run?.status ?? 'idle'}</span>
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[10px] uppercase tracking-widest text-slate-500 mb-2">Run telemetry</p>
        <div className="space-y-1 font-mono text-[11px]">
          <div className="flex justify-between"><span className="text-slate-500">nodes</span><span className="text-slate-200">{done}/{total}</span></div>
          <div className="flex justify-between"><span className="text-slate-500">current</span><span className="text-slate-200 truncate">{run?.currentStepId ?? '—'}</span></div>
          <div className="flex justify-between"><span className="text-slate-500">started</span><span className="text-slate-200">{run ? new Date(run.startedAt).toLocaleTimeString() : '—'}</span></div>
        </div>
        {run?.error && <p className="text-[10px] text-rose-400 mt-2 truncate">{run.error}</p>}
      </div>
    </div>
  );
}

// =============================================================================
// Main page
// =============================================================================

export default function WorkflowsPage() {
  const [workflows, setWorkflows] = useState<WorkflowDefinitionDef[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [steps, setSteps] = useState<WorkflowStepDef[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<'builder' | 'list'>('builder');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const [validation, setValidation] = useState<WorkflowValidation | null>(null);
  const [run, setRun] = useState<WorkflowRunState | null>(null);
  const [runs, setRuns] = useState<WorkflowRunState[]>([]);

  const canvasRef = useRef<HTMLDivElement>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const active = workflows.find((w) => w.id === activeId) ?? null;
  const selected = steps.find((s) => s.id === selectedId) ?? null;

  const flash = useCallback((msg: string) => {
    setNotice(msg);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 1800);
  }, []);

  const definition = useMemo<WorkflowDefinitionDef | null>(() => {
    if (!active) return null;
    return { ...active, steps };
  }, [active, steps]);

  // ── Load ────────────────────────────────────────────────────────────────
  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchWorkflows();
    if (res.success && res.data) {
      setWorkflows(res.data.workflows);
      setRuns(res.data.runs ?? []);
      setActiveId((prev) => prev ?? res.data!.workflows[0]?.id ?? null);
      setError(null);
    } else {
      setError(res.error?.message ?? 'Could not reach the orchestrator API');
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  // Adopt the active workflow's steps when the selection changes.
  useEffect(() => {
    const wf = workflows.find((w) => w.id === activeId);
    if (wf) { setSteps(wf.steps); setSelectedId(null); setRun(null); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  // ── Auto-save (debounced) ────────────────────────────────────────────────
  useEffect(() => {
    if (!definition || loading) return;
    const t = setTimeout(async () => {
      const res = await saveWorkflow(definition);
      if (res.success && res.data) {
        setWorkflows((prev) => prev.map((w) => (w.id === res.data!.definition.id ? res.data!.definition : w)));
      }
      // Invalid drafts are simply not persisted yet (validation surfaces why).
    }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [definition?.id, JSON.stringify(steps), definition?.name, definition?.description, loading]);

  // ── Auto-validate (debounced) — the panel drives itself ──────────────────
  useEffect(() => {
    if (!definition || steps.length === 0) { setValidation(null); return; }
    const t = setTimeout(async () => {
      const res = await validateWorkflow(definition);
      if (res.success && res.data) setValidation(res.data);
    }, 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(steps), definition?.id]);

  // ── Run polling ──────────────────────────────────────────────────────────
  const stopPolling = useCallback(() => {
    if (runPollRef.current) { clearInterval(runPollRef.current); runPollRef.current = null; }
  }, []);

  const pollRun = useCallback((runId: string) => {
    stopPolling();
    runPollRef.current = setInterval(async () => {
      const res = await fetchWorkflowRun(runId);
      if (res.success && res.data) {
        setRun(res.data);
        if (res.data.status !== 'running') {
          stopPolling();
          void load();
        }
      }
    }, 650);
  }, [load, stopPolling]);

  useEffect(() => () => { stopPolling(); if (noticeTimer.current) clearTimeout(noticeTimer.current); }, [stopPolling]);

  // ── Mutations ────────────────────────────────────────────────────────────
  const addStep = useCallback((type: WorkflowStepType, x?: number, y?: number) => {
    const info = TYPE_MAP[type];
    setSteps((prev) => {
      const col = Math.max(0, prev.length);
      const step: WorkflowStepDef = {
        id: `step-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        type,
        label: `New ${info.label}`,
        description: info.description,
        config: { ...info.defaultConfig },
        x: x ?? 300,
        y: y ?? 24 + col * (NODE_H + GAP),
      };
      setSelectedId(step.id);
      return [...prev, step];
    });
  }, []);

  const moveStep = useCallback((id: string, x: number, y: number) => {
    setSteps((prev) => prev.map((s) => (s.id === id ? { ...s, x, y } : s)));
  }, []);

  const deleteStep = useCallback((id: string) => {
    setSteps((prev) => prev.filter((s) => s.id !== id));
    setSelectedId((prev) => (prev === id ? null : prev));
  }, []);

  const changeConfig = useCallback((id: string, key: string, value: string | number | boolean) => {
    setSteps((prev) => prev.map((s) => {
      if (s.id !== id) return s;
      if (key === 'label') return { ...s, label: String(value) };
      if (key === 'description') return { ...s, description: String(value) };
      return { ...s, config: { ...s.config, [key]: value } };
    }));
  }, []);

  const autoLayout = useCallback(() => {
    setSteps((prev) => prev.map((s, i) => ({ ...s, x: 300, y: 24 + i * (NODE_H + GAP) })));
    flash('Auto-laid out');
  }, [flash]);

  const addWorkflow = useCallback(async () => {
    const id = `wf-${Date.now()}`;
    const def: WorkflowDefinitionDef = { id, name: `New Workflow ${workflows.length + 1}`, description: 'Custom workflow', status: 'idle', lastRun: 'Never', trigger: 'Manual', steps: [] };
    setWorkflows((prev) => [...prev, def]);
    setActiveId(id);
    setSteps([]);
    setTab('builder');
  }, [workflows.length]);

  const removeWorkflow = useCallback(async (id: string) => {
    const res = await deleteWorkflow(id);
    if (res.success) {
      setWorkflows((prev) => prev.filter((w) => w.id !== id));
      if (activeId === id) setActiveId(null);
      flash('Workflow deleted');
    } else {
      setError(res.error?.message ?? 'Delete failed');
    }
  }, [activeId, flash]);

  // ── Toolbox drag ──────────────────────────────────────────────────────────
  const onPaletteDrag = useCallback((e: DragEvent, type: WorkflowStepType) => {
    e.dataTransfer.setData('text/plain', `new:${type}`);
    e.dataTransfer.effectAllowed = 'copy';
  }, []);

  const onCanvasDrop = useCallback((e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const data = e.dataTransfer.getData('text/plain');
    if (!data.startsWith('new:') || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    addStep(data.slice(4) as WorkflowStepType, Math.max(20, snap(e.clientX - rect.left - NODE_W / 2)), Math.max(24, snap(e.clientY - rect.top - NODE_H / 2)));
  }, [addStep]);

  // ── Actions ───────────────────────────────────────────────────────────────
  const doValidate = useCallback(async () => {
    if (!definition) return;
    const res = await validateWorkflow(definition);
    if (res.success && res.data) {
      setValidation(res.data);
      flash(res.data.valid ? `Valid · ${res.data.plan?.stages.length ?? 0} stages` : `${res.data.errors.length} issue(s)`);
    } else {
      setError(res.error?.message ?? 'Validation failed');
    }
  }, [definition, flash]);

  const doRun = useCallback(async () => {
    if (!definition) return;
    setRun(null);
    const res = await runWorkflow({ definition });
    if (res.success && res.data) {
      flash('Run started');
      pollRun(res.data.runId);
    } else {
      setError(res.error?.message ?? 'Run failed to start');
    }
  }, [definition, flash, pollRun]);

  const doCancel = useCallback(async () => {
    if (!run) return;
    await cancelWorkflowRun(run.runId);
    stopPolling();
    const res = await fetchWorkflowRun(run.runId);
    if (res.success && res.data) setRun(res.data);
  }, [run, stopPolling]);

  const doExport = useCallback(async () => {
    if (!definition) return;
    const res = await exportWorkflow(definition.id);
    if (res.success && res.data) {
      const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${definition.id}.workflow.json`;
      a.click();
      URL.revokeObjectURL(url);
      flash('Exported JSON');
    } else {
      setError(res.error?.message ?? 'Export failed (save the workflow first)');
    }
  }, [definition, flash]);

  const errorNodeIds = useMemo(() => {
    const ids = new Set<string>();
    if (validation?.errors) {
      // Validation messages reference ids directly; match by substring.
      for (const s of steps) if (validation.errors.some((e) => e.includes(s.id))) ids.add(s.id);
    }
    return ids;
  }, [validation, steps]);

  const activeCount = workflows.filter((w) => w.status === 'active').length;
  const running = run?.status === 'running';

  return (
    <PageTransition>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-white tracking-tight">Workflows</h1>
            <div className="flex gap-0.5 bg-slate-900/70 rounded-lg p-0.5 border border-slate-700/30">
              {(['builder', 'list'] as const).map((t) => (
                <button key={t} onClick={() => setTab(t)}
                  className={`px-3 py-1 text-[10px] font-medium rounded-md transition-colors capitalize ${tab === t ? 'bg-blue-500/20 text-blue-300' : 'text-slate-500 hover:text-slate-300'}`}>
                  {t}
                </button>
              ))}
            </div>
            {active && (
              <span className="text-[9px] text-slate-500 px-2 py-0.5 rounded bg-slate-900/60 border border-slate-700/30 font-mono">
                {validation ? (validation.valid ? 'valid' : `${validation.errors.length} err`) : 'draft'} · autosaved
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500 mt-1">Design, validate, and run agent pipelines — with live telemetry</p>
        </div>
        <AnimatePresence>
          {notice && (
            <motion.span initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
              className="text-[10px] px-3 py-1.5 rounded-lg bg-blue-500/15 border border-blue-400/25 text-blue-200 font-medium self-start">
              {notice}
            </motion.span>
          )}
        </AnimatePresence>
      </div>

      {/* Dashboard strip */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 mb-5">
        <div className="lg:col-span-2 grid grid-cols-3 gap-3">
          <Dial label="Workflows" value={workflows.length} />
          <Dial label="Active" value={activeCount} accent="#10b981" />
          <Dial label="Steps" value={steps.length} accent="#a855f7" />
        </div>
        <RunGauge run={run} />
        <div className="rounded-2xl bg-slate-950/70 border border-slate-700/30 p-4">
          <p className="text-[10px] uppercase tracking-widest text-slate-500 mb-2">Node states</p>
          <div className="flex flex-wrap gap-1.5">
            {steps.length === 0 && <span className="text-[11px] text-slate-600">No steps</span>}
            {steps.map((s, i) => {
              const st = run?.nodeStates[s.id];
              return (
                <span key={s.id} title={`${s.label}${st ? ` · ${st}` : ''}`}
                  className={`w-2.5 h-2.5 rounded-full ${st ? NODE_STATUS_STYLE[st].led : 'bg-slate-700'}`} />
              );
            })}
          </div>
          {validation?.plan && (
            <p className="text-[10px] text-slate-500 mt-3 font-mono">
              {validation.plan.stages.length} stages · {validation.plan.parallelizable ? 'parallel' : 'serial'} · ~{Math.round(validation.plan.estimatedDurationMs / 1000)}s
            </p>
          )}
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-rose-500/20 bg-rose-500/5 px-4 py-3 text-xs text-rose-300">{error}</div>
      )}

      {tab === 'list' ? (
        <div className="rounded-2xl bg-slate-950/60 border border-slate-700/30 p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-slate-200">All workflows</h3>
            <button onClick={() => void addWorkflow()} className="text-[10px] font-semibold px-3 py-1.5 rounded-lg bg-gradient-to-r from-blue-600 to-purple-600 text-white hover:from-blue-500 hover:to-purple-500 transition-all">+ New</button>
          </div>
          {loading ? <p className="text-xs text-slate-500">Loading…</p> : workflows.length === 0 ? (
            <p className="text-xs text-slate-500">No workflows yet.</p>
          ) : (
            <div className="space-y-2">
              {workflows.map((wf) => (
                <div key={wf.id}
                  onClick={() => { setActiveId(wf.id); setTab('builder'); }}
                  className={`flex items-center justify-between p-3.5 rounded-xl border cursor-pointer transition-all ${wf.id === activeId ? 'bg-blue-500/10 border-blue-500/30' : 'bg-slate-900/50 border-slate-700/20 hover:border-slate-600/40'}`}>
                  <div className="flex items-center gap-3">
                    <span className={`w-2.5 h-2.5 rounded-full ${wf.status === 'active' ? 'bg-emerald-400 shadow-lg shadow-emerald-400/40' : wf.status === 'paused' ? 'bg-amber-400' : 'bg-slate-500'}`} />
                    <div>
                      <p className="text-sm font-medium text-slate-200">{wf.name}</p>
                      <p className="text-xs text-slate-500">{wf.steps.length} steps · {wf.trigger}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 text-[10px] text-slate-500">
                    <span className="font-mono">{wf.lastRun === 'Never' ? 'never' : new Date(wf.lastRun).toLocaleString()}</span>
                    <button onClick={(e) => { e.stopPropagation(); void removeWorkflow(wf.id); }} className="text-slate-600 hover:text-rose-400 transition-colors">delete</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div>
          {/* Workflow tabs + action bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {workflows.map((wf) => (
                <button key={wf.id} onClick={() => setActiveId(wf.id)}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-[10px] font-medium whitespace-nowrap transition-all ${wf.id === activeId ? 'bg-blue-500/10 border-blue-500/30 text-blue-300' : 'bg-slate-900/50 border-slate-700/20 text-slate-400 hover:border-slate-600/40'}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${wf.status === 'active' ? 'bg-emerald-400' : wf.status === 'paused' ? 'bg-amber-400' : 'bg-slate-500'}`} />
                  {wf.name}
                </button>
              ))}
              <button onClick={() => void addWorkflow()} className="px-2.5 py-1.5 rounded-lg border border-dashed border-slate-600/30 text-slate-500 hover:text-slate-300 hover:border-slate-500/50 transition-all text-[10px] font-medium">+ New</button>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => void doValidate()} className="px-3 py-1.5 rounded-lg bg-slate-900/60 border border-slate-700/30 text-[10px] text-slate-300 hover:text-white hover:border-slate-600/50 transition-all">Validate</button>
              <button onClick={() => void doExport()} className="px-3 py-1.5 rounded-lg bg-slate-900/60 border border-slate-700/30 text-[10px] text-slate-300 hover:text-white hover:border-slate-600/50 transition-all">⤓ Export</button>
              {running ? (
                <button onClick={() => void doCancel()} className="px-3 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-[10px] text-rose-300 hover:bg-rose-500/20 transition-all">■ Stop</button>
              ) : (
                <button onClick={() => void doRun()} disabled={!definition || steps.length === 0}
                  className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 text-[10px] text-white font-semibold hover:from-emerald-500 hover:to-teal-500 transition-all shadow-lg shadow-emerald-600/20 disabled:opacity-40 disabled:cursor-not-allowed">▶ Run</button>
              )}
              <button onClick={autoLayout} className="px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[10px] text-emerald-300 hover:bg-emerald-500/20 transition-all">✨ Auto-layout</button>
            </div>
          </div>

          {/* Active workflow readout */}
          {active && (
            <div className="flex items-center gap-4 mb-4 px-1 text-[10px] text-slate-500">
              <span className="flex items-center gap-1.5"><span className={`w-2 h-2 rounded-full ${active.status === 'active' ? 'bg-emerald-400' : active.status === 'paused' ? 'bg-amber-400' : 'bg-slate-500'}`} />{active.status}</span>
              <span>{active.description}</span>
              <span>· Trigger: {active.trigger}</span>
              <span>· Last run: {active.lastRun === 'Never' ? 'never' : new Date(active.lastRun).toLocaleString()}</span>
            </div>
          )}

          {/* Validation summary */}
          {validation && (validation.errors.length > 0 || validation.warnings.length > 0) && (
            <div className="mb-4 rounded-xl border border-slate-700/30 bg-slate-950/50 p-3 text-[11px] space-y-1">
              {validation.errors.map((e, i) => <p key={`e${i}`} className="text-rose-300">✕ {e}</p>)}
              {validation.warnings.map((w, i) => <p key={`w${i}`} className="text-amber-300">⚠ {w}</p>)}
            </div>
          )}

          {/* Builder */}
          <div className="flex gap-4">
            <div className="w-52 shrink-0">
              <div className="rounded-2xl bg-slate-950/60 border border-slate-700/30 p-3.5 sticky" style={{ top: 16 }}>
                <h3 className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-3">Step Types</h3>
                <div className="space-y-1.5">
                  {STEP_TYPES.map((info) => (
                    <PaletteCard key={info.type} info={info} onDragStart={onPaletteDrag} onAdd={addStep} />
                  ))}
                </div>
                <div className="mt-4 pt-3 border-t border-slate-700/20">
                  <p className="text-[9px] text-slate-600 leading-relaxed">
                    Click or drag onto the canvas. Drag nodes to reposition (they follow the cursor). Changes autosave.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex-1 min-w-0">
              <div
                ref={canvasRef}
                data-canvas
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={onCanvasDrop}
                className={`relative rounded-2xl border transition-all duration-200 overflow-hidden ${dragOver ? 'border-blue-400/50 bg-blue-500/5' : 'border-slate-700/30 bg-slate-950/40'}`}
                style={{
                  minHeight: 'calc(100vh - 400px)',
                  backgroundImage: 'radial-gradient(circle, rgba(148,163,184,0.12) 1px, transparent 1px)',
                  backgroundSize: '24px 24px',
                }}
              >
                {steps.length === 0 && !dragOver && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div className="text-center">
                      <div className="w-16 h-16 mx-auto mb-3 rounded-full bg-slate-900/70 border border-slate-700/40 flex items-center justify-center text-2xl text-slate-600">◈</div>
                      <p className="text-sm text-slate-500 font-medium">Drop or click a step type to begin</p>
                      <p className="text-xs text-slate-600 mt-1">The canvas validates and autosaves as you build</p>
                    </div>
                  </div>
                )}

                <Connections steps={steps} />

                {steps.map((step, i) => (
                  <FlowNode
                    key={step.id}
                    step={step}
                    index={i}
                    total={steps.length}
                    selected={selectedId === step.id}
                    status={run?.nodeStates[step.id]}
                    invalid={errorNodeIds.has(step.id)}
                    onSelect={setSelectedId}
                    onMove={moveStep}
                    onDelete={deleteStep}
                  />
                ))}

                <div className="absolute bottom-3 right-3 text-[10px] text-slate-600 bg-slate-950/80 px-2.5 py-1 rounded-lg border border-slate-700/30 z-10">
                  {steps.length} step{steps.length !== 1 ? 's' : ''}
                </div>
              </div>
            </div>

            <AnimatePresence mode="wait">
              {selected && (
                <PropertiesPanel
                  key={selected.id}
                  step={selected}
                  status={run?.nodeStates[selected.id]}
                  output={run?.nodeOutputs[selected.id]}
                  onChange={changeConfig}
                  onClose={() => setSelectedId(null)}
                  onDelete={deleteStep}
                />
              )}
            </AnimatePresence>
          </div>

          {/* Recent runs */}
          {runs.length > 0 && (
            <div className="mt-5 rounded-2xl bg-slate-950/60 border border-slate-700/30 p-4">
              <h3 className="text-sm font-semibold text-slate-200 mb-3">Recent runs</h3>
              <div className="space-y-1.5">
                {runs.slice(0, 6).map((r) => (
                  <div key={r.runId} className="flex items-center justify-between text-[11px] px-2 py-1.5 rounded-lg bg-slate-900/50">
                    <span className="flex items-center gap-2">
                      <span className={`w-1.5 h-1.5 rounded-full ${r.status === 'completed' ? 'bg-emerald-400' : r.status === 'failed' ? 'bg-rose-400' : r.status === 'cancelled' ? 'bg-amber-400' : 'bg-blue-400 animate-pulse'}`} />
                      <span className="text-slate-300">{r.name}</span>
                    </span>
                    <span className="font-mono text-slate-500">{r.status} · {r.completedAt ? new Date(r.completedAt).toLocaleTimeString() : '—'}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </PageTransition>
  );
}

function Dial({ label, value, accent = '#3b82f6' }: { label: string; value: number; accent?: string }) {
  return (
    <div className="rounded-2xl bg-slate-950/70 border border-slate-700/30 p-4">
      <p className="text-[10px] uppercase tracking-widest text-slate-500 mb-1">{label}</p>
      <p className="text-2xl font-bold font-mono" style={{ color: accent }}>{value}</p>
    </div>
  );
}
