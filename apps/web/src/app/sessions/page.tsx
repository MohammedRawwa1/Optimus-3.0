'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PageTransition, KpiCard } from '@optimus/ui';
import {
  fetchSessions,
  fetchSession,
  fetchSessionReplay,
  searchSessions,
  deleteSession,
  type SessionSummary,
  type SessionProjection,
  type SessionEventRecord,
  type SessionSearchHit,
  type SessionLogStats,
  type SessionReplay,
} from '../../lib/api';

function formatUsd(value: number): string {
  if (value === 0) return '$0.00';
  if (value < 0.01) return `$${value.toFixed(5)}`;
  return `$${value.toFixed(4)}`;
}

function formatTokens(value: number): string {
  return value.toLocaleString('en-US');
}

const EVENT_COLORS: Record<string, string> = {
  'message:user': 'text-blue-300 bg-blue-500/10',
  'message:assistant': 'text-emerald-300 bg-emerald-500/10',
  'tool:call': 'text-purple-300 bg-purple-500/10',
  usage: 'text-amber-300 bg-amber-500/10',
  'session:title': 'text-cyan-300 bg-cyan-500/10',
  'todo:updated': 'text-indigo-300 bg-indigo-500/10',
  'goal:updated': 'text-teal-300 bg-teal-500/10',
  'plan:updated': 'text-sky-300 bg-sky-500/10',
  'workspace:changed': 'text-rose-300 bg-rose-500/10',
  error: 'text-red-300 bg-red-500/10',
};

function eventColor(type: string): string {
  return EVENT_COLORS[type] ?? 'text-slate-300 bg-slate-500/10';
}

function relative(iso: string): string {
  const delta = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(delta)) return iso;
  const mins = Math.floor(delta / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function compactText(event: SessionEventRecord): string {
  if (event.text) return event.text;
  if (typeof event.data.content === 'string') return event.data.content;
  if (typeof event.data.title === 'string') return event.data.title;
  if (typeof event.data.tool === 'string') return `${event.data.tool} ${JSON.stringify(event.data.arguments ?? {})}`;
  try {
    return JSON.stringify(event.data);
  } catch {
    return '';
  }
}

export default function SessionsPage() {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [stats, setStats] = useState<SessionLogStats | null>(null);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SessionSearchHit[] | null>(null);
  const [selected, setSelected] = useState<{ projection: SessionProjection; events: SessionEventRecord[] } | null>(null);
  const [replay, setReplay] = useState<SessionReplay | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await fetchSessions();
    if (res.success && res.data) {
      setSessions(res.data.sessions);
      setStats(res.data.stats);
    } else {
      setError(res.error?.message ?? 'Could not reach the orchestrator API');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const openSession = useCallback(async (sessionId: string) => {
    setError(null);
    setReplay(null);
    const [res, ledger] = await Promise.all([fetchSession(sessionId), fetchSessionReplay(sessionId)]);
    if (res.success && res.data) setSelected(res.data);
    else setError(res.error?.message ?? `Could not load session ${sessionId}`);
    if (ledger.success && ledger.data) setReplay(ledger.data);
  }, []);

  const runSearch = useCallback(async (q: string) => {
    setQuery(q);
    if (q.trim().length === 0) {
      setHits(null);
      return;
    }
    const res = await searchSessions(q);
    if (res.success && res.data) setHits(res.data.results);
    else setHits([]);
  }, []);

  const handleDelete = useCallback(async (sessionId: string) => {
    const res = await deleteSession(sessionId);
    if (res.success) {
      if (selected?.projection.sessionId === sessionId) { setSelected(null); setReplay(null); }
      await loadSessions();
    } else {
      setError(res.error?.message ?? 'Delete failed');
    }
  }, [loadSessions, selected]);

  const totalEvents = stats?.events ?? sessions.reduce((s, x) => s + x.eventCount, 0);

  return (
    <PageTransition>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Sessions</h1>
          <p className="text-sm text-slate-500 mt-1">
            Append-only conversation log — search durable facts across every agent run
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] px-3 py-1.5 rounded-full bg-blue-500/10 text-blue-300 font-mono">
            {stats?.persistent ? stats.dir : 'in-memory'}
          </span>
          <button
            onClick={() => void loadSessions()}
            className="text-xs px-3 py-1.5 rounded-lg bg-slate-800/50 border border-slate-700/30 text-slate-300 hover:text-white transition-colors cursor-pointer"
          >
            Refresh
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <KpiCard title="Sessions" value={sessions.length} icon="▤" color="blue" subtitle="Recorded conversations" />
        <KpiCard title="Events" value={totalEvents} icon="≡" color="emerald" subtitle="Logged facts" />
        <KpiCard title="Index Terms" value={stats?.terms ?? 0} icon="⌕" color="purple" subtitle="Search vocabulary" />
        <KpiCard title="Storage" value={stats?.persistent ? 'JSONL' : 'Memory'} icon="◫" color="amber" subtitle={stats?.persistent ? 'Durable on disk' : 'Ephemeral'} />
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-rose-500/20 bg-rose-500/5 px-4 py-3 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Search */}
      <div className="mb-5">
        <div className="relative">
          <input
            value={query}
            onChange={(e) => void runSearch(e.target.value)}
            placeholder="Search across all session events (e.g. 'kafka consumer lag')…"
            className="w-full rounded-xl bg-slate-900/60 border border-slate-700/30 px-4 py-3 text-sm text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-blue-500/40"
          />
          {hits !== null && (
            <button
              onClick={() => void runSearch('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500 hover:text-slate-300 cursor-pointer"
            >
              clear
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 lg:gap-6">
        {/* List / search results */}
        <div className="lg:col-span-2">
          <div className="glass rounded-xl p-4 sm:p-5">
            {hits !== null ? (
              <>
                <h3 className="text-sm font-semibold text-slate-200 mb-3">
                  Search results <span className="text-slate-500 font-normal">({hits.length})</span>
                </h3>
                {hits.length === 0 ? (
                  <p className="text-xs text-slate-500">No matching events.</p>
                ) : (
                  <ul className="space-y-2">
                    {hits.map((hit) => (
                      <li
                        key={`${hit.sessionId}:${hit.seq}`}
                        onClick={() => void openSession(hit.sessionId)}
                        className="rounded-lg border border-slate-700/20 bg-slate-900/40 px-3 py-2.5 cursor-pointer hover:border-blue-500/30 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className={`text-[10px] px-2 py-0.5 rounded font-mono ${eventColor(hit.type)}`}>{hit.type}</span>
                          <span className="text-[10px] text-slate-500 font-mono">score {hit.score}</span>
                        </div>
                        <p className="text-xs text-slate-300 leading-relaxed">{hit.snippet}</p>
                        <p className="text-[10px] text-slate-500 font-mono mt-1">{hit.sessionId} · #{hit.seq}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <>
                <h3 className="text-sm font-semibold text-slate-200 mb-3">
                  Session log <span className="text-slate-500 font-normal">({sessions.length})</span>
                </h3>
                {loading ? (
                  <p className="text-xs text-slate-500">Loading…</p>
                ) : sessions.length === 0 ? (
                  <p className="text-xs text-slate-500">No sessions recorded yet. Agent runs will appear here.</p>
                ) : (
                  <ul className="space-y-2">
                    {sessions.map((session) => (
                      <li
                        key={session.sessionId}
                        onClick={() => void openSession(session.sessionId)}
                        className={`rounded-lg border px-3 py-2.5 cursor-pointer transition-colors ${
                          selected?.projection.sessionId === session.sessionId
                            ? 'border-blue-500/40 bg-blue-500/5'
                            : 'border-slate-700/20 bg-slate-900/40 hover:border-slate-600/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-slate-200 truncate">
                            {session.title ?? session.sessionId}
                          </span>
                          <span className="text-[10px] text-slate-500 font-mono shrink-0">{relative(session.updatedAt)}</span>
                        </div>
                        {session.preview && (
                          <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">{session.preview}</p>
                        )}
                        <p className="text-[10px] text-slate-600 font-mono mt-1">
                          {session.sessionId} · {session.eventCount} events
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        </div>

        {/* Detail panel */}
        <div>
          {selected ? (
            <div className="glass rounded-xl p-4 sm:p-5 animate-slide-up">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-semibold text-white text-sm">Session detail</h3>
                <button
                  onClick={() => setSelected(null)}
                  className="text-slate-400 hover:text-slate-200 transition-colors cursor-pointer p-1"
                >
                  ✕
                </button>
              </div>

              <div className="space-y-3.5">
                <div>
                  <span className="text-[10px] text-slate-400 block mb-0.5">Title</span>
                  <div className="text-xs text-white">{selected.projection.title ?? selected.projection.sessionId}</div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <span className="text-[10px] text-slate-400 block mb-0.5">Turns</span>
                    <div className="text-xs text-slate-200 font-mono">{selected.projection.usage.turns}</div>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block mb-0.5">Tokens</span>
                    <div className="text-xs text-slate-200 font-mono">{selected.projection.usage.totalTokens}</div>
                  </div>
                </div>

                {/* Replay ledger: reconstruct + cost the conversation */}
                {replay && (
                  <div className="rounded-lg border border-slate-700/20 bg-slate-900/40 p-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[10px] text-slate-400">Token ledger</span>
                      <span className="text-[10px] font-mono text-emerald-300">{formatUsd(replay.totalCostUsd)}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 mb-2">
                      <div>
                        <span className="text-[9px] text-slate-500 block">Prompt</span>
                        <span className="text-[11px] text-blue-300 font-mono">{formatTokens(replay.promptTokens)}</span>
                      </div>
                      <div>
                        <span className="text-[9px] text-slate-500 block">Completion</span>
                        <span className="text-[11px] text-purple-300 font-mono">{formatTokens(replay.completionTokens)}</span>
                      </div>
                      <div>
                        <span className="text-[9px] text-slate-500 block">Total</span>
                        <span className="text-[11px] text-slate-200 font-mono">{formatTokens(replay.totalTokens)}</span>
                      </div>
                    </div>
                    {replay.costByModel.length === 0 ? (
                      <p className="text-[10px] text-slate-600">No billed turns recorded for this session yet.</p>
                    ) : (
                      <ul className="space-y-1">
                        {replay.costByModel.map((row) => (
                          <li key={row.modelId} className="flex items-center justify-between gap-2 text-[10px]">
                            <span className="font-mono text-slate-300 truncate">
                              {row.modelId}
                              {!row.priced && <span className="text-amber-400"> · unpriced</span>}
                            </span>
                            <span className="font-mono text-slate-400 shrink-0">
                              {formatTokens(row.inputTokens)} in / {formatTokens(row.outputTokens)} out
                              <span className="text-slate-200"> · {row.priced ? formatUsd(row.costUsd) : '—'}</span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {replay.unpricedModels.length > 0 && (
                      <p className="text-[9px] text-amber-400/80 mt-1.5">
                        No pricing entry for: {replay.unpricedModels.join(', ')}
                      </p>
                    )}
                  </div>
                )}

                {selected.projection.goals.length > 0 && (
                  <div>
                    <span className="text-[10px] text-slate-400 block mb-1">Goals</span>
                    <div className="flex flex-wrap gap-1.5">
                      {selected.projection.goals.map((goal) => (
                        <span key={goal} className="px-2 py-0.5 rounded text-[10px] bg-teal-500/10 text-teal-300">{goal}</span>
                      ))}
                    </div>
                  </div>
                )}

                {selected.projection.todos.length > 0 && (
                  <div>
                    <span className="text-[10px] text-slate-400 block mb-1">Todos</span>
                    <ul className="space-y-1">
                      {selected.projection.todos.map((todo) => (
                        <li key={todo.id} className="text-[11px] text-slate-300 flex items-center gap-2">
                          <span className={todo.status === 'done' ? 'text-emerald-400' : 'text-slate-600'}>
                            {todo.status === 'done' ? '✓' : '○'}
                          </span>
                          {todo.text || todo.id}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {selected.projection.changedFiles.length > 0 && (
                  <div>
                    <span className="text-[10px] text-slate-400 block mb-1">Changed files</span>
                    <ul className="space-y-0.5">
                      {selected.projection.changedFiles.map((file) => (
                        <li key={file} className="text-[10px] text-slate-400 font-mono truncate">{file}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-700/30">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] text-slate-400">Events ({selected.events.length})</span>
                    <button
                      onClick={() => void handleDelete(selected.projection.sessionId)}
                      className="text-[10px] text-rose-400 hover:text-rose-300 cursor-pointer"
                    >
                      delete
                    </button>
                  </div>
                  <ul className="space-y-1.5 max-h-64 overflow-y-auto">
                    {selected.events.map((event) => (
                      <li key={event.id} className="rounded border border-slate-700/20 bg-slate-900/40 px-2.5 py-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-[9px] px-1.5 py-0.5 rounded font-mono ${eventColor(event.type)}`}>{event.type}</span>
                          <span className="text-[9px] text-slate-600 font-mono">#{event.seq}</span>
                        </div>
                        <p className="text-[10px] text-slate-400 mt-1 break-words line-clamp-3">{compactText(event)}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          ) : (
            <div className="glass rounded-xl p-6 sm:p-8 text-center">
              <div className="text-3xl mb-3 text-slate-600">▤</div>
              <p className="text-slate-500 text-xs sm:text-sm">Select a session to inspect its projection and events</p>
              <p className="text-slate-600 text-[10px] mt-1">Or search across the log above</p>
            </div>
          )}
        </div>
      </div>
    </PageTransition>
  );
}
