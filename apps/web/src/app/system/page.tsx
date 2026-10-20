'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PageTransition, KpiCard } from '@optimus/ui';
import {
  fetchInfraStatus,
  fetchServices,
  fetchEstop,
  setEstop,
  fetchDiagnostics,
  runCleanup,
  fetchExtensions,
  mountExtension,
  unmountExtension,
  type InfraStatus,
  type ServiceDescriptor,
  type EstopState,
  type RuntimeDiagnostics,
  type CleanupResult,
} from '../../lib/api';

function StatusDot({ ok }: { ok: boolean }) {
  return (
    <span
      className={`inline-block w-2 h-2 rounded-full ${ok ? 'bg-emerald-400' : 'bg-rose-400'}`}
      style={{ boxShadow: `0 0 8px ${ok ? 'rgba(52,211,153,0.5)' : 'rgba(244,63,94,0.5)'}` }}
    />
  );
}

export default function SystemPage() {
  const [status, setStatus] = useState<InfraStatus | null>(null);
  const [services, setServices] = useState<ServiceDescriptor[]>([]);
  const [estop, setEstopState] = useState<EstopState[]>([]);
  const [diag, setDiag] = useState<RuntimeDiagnostics | null>(null);
  const [cleanup, setCleanup] = useState<CleanupResult | null>(null);
  const [ext, setExt] = useState<{ mounted: string[]; catalog: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setError(null);
    const [s, svc, es, dg, ex] = await Promise.all([fetchInfraStatus(), fetchServices(), fetchEstop(), fetchDiagnostics(), fetchExtensions()]);
    if (s.success && s.data) setStatus(s.data);
    else setError(s.error?.message ?? 'Could not reach the orchestrator API');
    if (svc.success && svc.data) setServices(svc.data.services);
    if (es.success && es.data) setEstopState(es.data.tripped);
    if (dg.success && dg.data) setDiag(dg.data);
    if (ex.success && ex.data) setExt(ex.data);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const toggleEstop = useCallback(async () => {
    setBusy(true);
    const tripped = estop.length > 0;
    const res = await setEstop(tripped ? 'reset' : 'trip', '*', tripped ? undefined : 'dashboard kill switch');
    if (res.success) await refresh();
    else setError(res.error?.message ?? 'Emergency stop action failed');
    setBusy(false);
  }, [estop.length, refresh]);

  const gc = useCallback(async () => {
    setBusy(true);
    const res = await runCleanup({ dryRun: false });
    if (res.success && res.data) {
      setCleanup(res.data);
      await refresh();
    } else {
      setError(res.error?.message ?? 'Cleanup failed');
    }
    setBusy(false);
  }, [refresh]);

  const toggleExtension = useCallback(async (id: string, mounted: boolean) => {
    setBusy(true);
    const res = mounted ? await unmountExtension(id) : await mountExtension(id);
    if (res.success) {
      setExt((prev) => (prev ? { ...prev, mounted: res.data?.mounted ?? prev.mounted } : prev));
    } else {
      setError(res.error?.message ?? 'Extension action failed');
    }
    setBusy(false);
  }, []);

  const cacheTotal = status ? (status.cache.hits ?? 0) + (status.cache.misses ?? 0) : 0;
  const hitRate = cacheTotal > 0 ? Math.round(((status?.cache.hits ?? 0) / cacheTotal) * 1000) / 10 : 0;
  const stopped = estop.length > 0;

  return (
    <PageTransition>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">System</h1>
          <p className="text-sm text-slate-500 mt-1">
            Capability seams, infrastructure health, and the emergency stop
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => void refresh()}
            className="text-xs px-3 py-1.5 rounded-lg bg-slate-800/50 border border-slate-700/30 text-slate-300 hover:text-white transition-colors cursor-pointer"
          >
            Refresh
          </button>
          <button
            onClick={() => void toggleEstop()}
            disabled={busy}
            className={`text-xs px-3 py-1.5 rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
              stopped
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:text-emerald-200'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-300 hover:text-rose-200'
            }`}
          >
            {stopped ? 'Reset emergency stop' : 'Trip emergency stop'}
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-rose-500/20 bg-rose-500/5 px-4 py-3 text-xs text-rose-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
        <KpiCard title="Cache Hit Rate" value={`${hitRate}%`} icon="⚡" color="emerald" subtitle={`${cacheTotal} lookups`} />
        <KpiCard
          title="Bus"
          value={status?.bus.connected ? 'up' : 'down'}
          icon="⇄"
          color={status?.bus.connected ? 'blue' : 'rose'}
          subtitle={`${status?.bus.transport ?? '—'} · ${status?.bus.subscriptions ?? 0} subs`}
        />
        <KpiCard
          title="Redis"
          value={status?.redis.backend ?? '—'}
          icon="◍"
          color={status?.redis.connected ? 'purple' : 'amber'}
          subtitle={status?.redis.connected ? 'connected' : 'memory fallback'}
        />
        <KpiCard
          title="Tokens"
          value={status?.tokens.totalTokens ?? 0}
          icon="∑"
          color="amber"
          subtitle={status?.tokens.budget ? `${status.tokens.remaining} left of ${status.tokens.budget}` : `${status?.tokens.turns ?? 0} turns`}
        />
        <KpiCard
          title="Heap"
          value={diag ? `${Math.round(diag.memory.heapUsed / (1024 * 1024))} MB` : '—'}
          icon="◧"
          color="blue"
          subtitle={diag ? `rss ${Math.round(diag.memory.rss / (1024 * 1024))} MB · up ${Math.round(diag.uptimeMs / 1000)}s` : 'diagnostics unavailable'}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 lg:gap-6">
        {/* Capability seams */}
        <div className="lg:col-span-2">
          <div className="glass rounded-xl p-4 sm:p-5">
            <h3 className="text-sm font-semibold text-slate-200 mb-3">Capability seams</h3>
            {services.length === 0 ? (
              <p className="text-xs text-slate-500">No seams registered.</p>
            ) : (
              <ul className="space-y-2">
                {services.map((svc) => (
                  <li key={svc.name} className="rounded-lg border border-slate-700/20 bg-slate-900/40 px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono text-blue-300">{svc.name}</span>
                      <span className="text-[10px] text-slate-500">
                        {svc.instantiated ? 'instantiated' : 'lazy'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">{svc.description}</p>
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {svc.providers.map((p) => (
                        <span
                          key={p}
                          className={`px-2 py-0.5 rounded text-[10px] font-mono ${
                            p === svc.active ? 'bg-emerald-500/10 text-emerald-300' : 'bg-slate-700/30 text-slate-400'
                          }`}
                        >
                          {p}
                          {p === svc.active ? ' ●' : ''}
                        </span>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Status detail */}
        <div className="space-y-4">
          <div className="glass rounded-xl p-4 sm:p-5">
            <h3 className="text-sm font-semibold text-slate-200 mb-3">Runtime</h3>
            <dl className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <dt className="text-slate-400 flex items-center gap-2">Redis <StatusDot ok={!!status?.redis.connected} /></dt>
                <dd className="text-slate-200 font-mono">{status?.redis.backend ?? '—'}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-400 flex items-center gap-2">Bus <StatusDot ok={!!status?.bus.connected} /></dt>
                <dd className="text-slate-200 font-mono">{status?.bus.transport ?? '—'}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-400">Scheduled jobs</dt>
                <dd className="text-slate-200 font-mono">{status?.scheduler.jobs ?? 0}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-400">Agent skills</dt>
                <dd className="text-slate-200 font-mono">{status?.agentSkills.total ?? 0}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-400">Approval rules</dt>
                <dd className="text-slate-200 font-mono">{status?.approval.rules ?? 0}</dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-400">Sessions</dt>
                <dd className="text-slate-200 font-mono">{status?.sessions.sessions ?? 0} / {status?.sessions.events ?? 0} ev</dd>
              </div>
            </dl>
          </div>

          <div className="glass rounded-xl p-4 sm:p-5">
            <h3 className="text-sm font-semibold text-slate-200 mb-1">Extensions</h3>
            <p className="text-[10px] text-slate-500 mb-3">Approval-gated self-modification — mounts fail closed without an approver.</p>
            {ext && ext.catalog.length > 0 ? (
              <ul className="space-y-1.5">
                {ext.catalog.map((id) => {
                  const mounted = ext.mounted.includes(id);
                  return (
                    <li key={id} className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono text-blue-300">
                        {id} {mounted && <span className="text-emerald-400">●</span>}
                      </span>
                      <button
                        onClick={() => void toggleExtension(id, mounted)}
                        disabled={busy}
                        className={`text-[10px] px-2 py-0.5 rounded border transition-colors cursor-pointer disabled:opacity-50 ${
                          mounted
                            ? 'bg-rose-500/10 border-rose-500/30 text-rose-300 hover:text-rose-200'
                            : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:text-emerald-200'
                        }`}
                      >
                        {mounted ? 'Unmount' : 'Mount'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-[11px] text-slate-500">No mountable extensions.</p>
            )}
          </div>

          <div className="glass rounded-xl p-4 sm:p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-slate-200">Live gauges</h3>
              <button
                onClick={() => void gc()}
                disabled={busy}
                className="text-[11px] px-2 py-1 rounded-lg bg-slate-800/50 border border-slate-700/30 text-slate-300 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
              >
                Run GC
              </button>
            </div>
            {diag ? (
              <dl className="space-y-2 text-xs">
                {Object.entries(diag.handles).map(([k, v]) => (
                  <div key={`h-${k}`} className="flex items-center justify-between">
                    <dt className="text-slate-400 font-mono">{k}</dt>
                    <dd className="text-slate-200 font-mono">{v}</dd>
                  </div>
                ))}
                {Object.entries(diag.queues).map(([k, v]) => (
                  <div key={`q-${k}`} className="flex items-center justify-between">
                    <dt className="text-slate-400 font-mono">{k} <span className="text-slate-600">(queue)</span></dt>
                    <dd className="text-slate-200 font-mono">{v}</dd>
                  </div>
                ))}
                {Object.keys(diag.handles).length === 0 && Object.keys(diag.queues).length === 0 && (
                  <p className="text-[11px] text-slate-500">No live gauges registered.</p>
                )}
              </dl>
            ) : (
              <p className="text-[11px] text-slate-500">Diagnostics unavailable.</p>
            )}
            {cleanup && (
              <p className="text-[10px] text-slate-500 mt-3 border-t border-slate-700/20 pt-2">
                Last GC: freed {Math.round(cleanup.bytesFreed / 1024)} KB across {cleanup.deleted} of {cleanup.scanned} files
                {cleanup.errors.length > 0 ? ` · ${cleanup.errors.length} errors` : ''}
              </p>
            )}
          </div>

          <div className={`glass rounded-xl p-4 sm:p-5 border ${stopped ? 'border-rose-500/40' : 'border-slate-700/20'}`}>
            <h3 className="text-sm font-semibold text-slate-200 mb-2">Emergency stop</h3>
            {stopped ? (
              <ul className="space-y-1.5">
                {estop.map((e, i) => (
                  <li key={`${e.scope}-${i}`} className="text-[11px] text-rose-300">
                    <span className="font-mono">{e.scope}</span> — {e.reason ?? 'tripped'}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[11px] text-slate-500">No scopes tripped. Agent runs proceed normally.</p>
            )}
          </div>
        </div>
      </div>
    </PageTransition>
  );
}
