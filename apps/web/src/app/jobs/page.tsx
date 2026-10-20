'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PageTransition } from '@optimus/ui';
import {
  fetchJobs,
  createJob,
  deleteJob,
  runJob,
  setJobEnabled,
  fetchJobHistory,
  type ScheduledJob,
  type JobRun,
} from '../../lib/api';

function scheduleLabel(job: ScheduledJob): string {
  if (job.schedule.type === 'interval') {
    const ms = job.schedule.everyMs ?? 0;
    if (ms % 60000 === 0) return `every ${ms / 60000}m`;
    if (ms % 1000 === 0) return `every ${ms / 1000}s`;
    return `every ${ms}ms`;
  }
  return `cron: ${job.schedule.expression ?? '?'}`;
}

export default function JobsPage() {
  const [jobs, setJobs] = useState<ScheduledJob[]>([]);
  const [history, setHistory] = useState<JobRun[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ name: '', prompt: '', scheduleType: 'interval' as 'interval' | 'cron', intervalSeconds: 300, cron: '0 * * * *' });

  const load = useCallback(async () => {
    setError(null);
    const [j, h] = await Promise.all([fetchJobs(), fetchJobHistory()]);
    if (j.success && j.data) setJobs(j.data.jobs);
    else setError(j.error?.message ?? 'Could not reach the orchestrator API');
    if (h.success && h.data) setHistory(h.data.history);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const schedule = form.scheduleType === 'interval'
      ? { type: 'interval' as const, everyMs: Math.max(1000, form.intervalSeconds * 1000) }
      : { type: 'cron' as const, expression: form.cron.trim() };
    const res = await createJob({ name: form.name, prompt: form.prompt, schedule });
    if (res.success) {
      setShowForm(false);
      setForm({ ...form, name: '', prompt: '' });
      await load();
    } else {
      setError(res.error?.message ?? 'Could not create the job');
    }
  }, [form, load]);

  const act = useCallback(async (id: string, fn: () => Promise<{ success: boolean; error?: { message: string } }>) => {
    setBusy(id);
    const res = await fn();
    if (!res.success) setError(res.error?.message ?? 'Action failed');
    await load();
    setBusy(null);
  }, [load]);

  return (
    <PageTransition>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Scheduled Jobs</h1>
          <p className="text-sm text-slate-500 mt-1">Cron and interval automations that run the agent loop on a schedule</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => void load()} className="text-xs px-3 py-1.5 rounded-lg bg-slate-800/50 border border-slate-700/30 text-slate-300 hover:text-white transition-colors cursor-pointer">Refresh</button>
          <button onClick={() => setShowForm((v) => !v)} className="text-xs px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white transition-colors cursor-pointer">
            {showForm ? 'Cancel' : 'New job'}
          </button>
        </div>
      </div>

      {error && <div className="mb-4 rounded-xl border border-rose-500/20 bg-rose-500/5 px-4 py-3 text-xs text-rose-300">{error}</div>}

      {showForm && (
        <form onSubmit={handleCreate} className="glass rounded-xl p-4 sm:p-5 mb-5 space-y-3">
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Job name" required
            className="w-full rounded-lg bg-slate-900/60 border border-slate-700/40 px-3 py-2 text-sm text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-blue-500/50" />
          <textarea value={form.prompt} onChange={(e) => setForm({ ...form, prompt: e.target.value })} placeholder="Prompt the agent should run" required rows={3}
            className="w-full rounded-lg bg-slate-900/60 border border-slate-700/40 px-3 py-2 text-sm text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-blue-500/50" />
          <div className="flex flex-wrap items-center gap-3">
            <select value={form.scheduleType} onChange={(e) => setForm({ ...form, scheduleType: e.target.value as 'interval' | 'cron' })}
              className="rounded-lg bg-slate-900/60 border border-slate-700/40 px-3 py-2 text-sm text-slate-200">
              <option value="interval">Interval</option>
              <option value="cron">Cron</option>
            </select>
            {form.scheduleType === 'interval' ? (
              <label className="text-xs text-slate-400 flex items-center gap-2">
                every
                <input type="number" min={1} value={form.intervalSeconds} onChange={(e) => setForm({ ...form, intervalSeconds: Number(e.target.value) })}
                  className="w-20 rounded-lg bg-slate-900/60 border border-slate-700/40 px-2 py-1.5 text-sm text-slate-200" />
                seconds
              </label>
            ) : (
              <input value={form.cron} onChange={(e) => setForm({ ...form, cron: e.target.value })} placeholder="5-field cron" required
                className="flex-1 rounded-lg bg-slate-900/60 border border-slate-700/40 px-3 py-2 text-sm font-mono text-slate-200" />
            )}
            <button type="submit" className="ml-auto text-xs px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer">Create</button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 lg:gap-6">
        <div className="lg:col-span-2">
          <div className="glass rounded-xl p-4 sm:p-5">
            <h3 className="text-sm font-semibold text-slate-200 mb-3">Jobs <span className="text-slate-500 font-normal">({jobs.length})</span></h3>
            {jobs.length === 0 ? (
              <p className="text-xs text-slate-500">No scheduled jobs yet.</p>
            ) : (
              <ul className="space-y-2">
                {jobs.map((job) => (
                  <li key={job.id} className="rounded-lg border border-slate-700/20 bg-slate-900/40 px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-200 truncate">{job.name}</span>
                      <span className={`text-[10px] px-2 py-0.5 rounded font-mono ${job.enabled ? 'bg-emerald-500/10 text-emerald-300' : 'bg-slate-700/40 text-slate-400'}`}>
                        {job.enabled ? 'enabled' : 'disabled'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">{job.prompt}</p>
                    <div className="flex items-center justify-between mt-2">
                      <span className="text-[10px] text-slate-500 font-mono">{scheduleLabel(job)} · {job.runCount ?? 0} runs</span>
                      <div className="flex gap-2">
                        <button disabled={busy === job.id} onClick={() => void act(job.id, () => runJob(job.id))} className="text-[10px] text-blue-400 hover:text-blue-300 cursor-pointer">run</button>
                        <button disabled={busy === job.id} onClick={() => void act(job.id, () => setJobEnabled(job.id, !job.enabled))} className="text-[10px] text-amber-400 hover:text-amber-300 cursor-pointer">{job.enabled ? 'disable' : 'enable'}</button>
                        <button disabled={busy === job.id} onClick={() => void act(job.id, () => deleteJob(job.id))} className="text-[10px] text-rose-400 hover:text-rose-300 cursor-pointer">delete</button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div>
          <div className="glass rounded-xl p-4 sm:p-5">
            <h3 className="text-sm font-semibold text-slate-200 mb-3">Recent runs</h3>
            {history.length === 0 ? (
              <p className="text-xs text-slate-500">No run history yet.</p>
            ) : (
              <ul className="space-y-1.5 max-h-96 overflow-y-auto">
                {history.slice(0, 30).map((run) => (
                  <li key={run.id} className="rounded border border-slate-700/20 bg-slate-900/40 px-2.5 py-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-[9px] px-1.5 py-0.5 rounded font-mono ${run.status === 'success' ? 'bg-emerald-500/10 text-emerald-300' : run.status === 'failed' ? 'bg-rose-500/10 text-rose-300' : 'bg-slate-700/40 text-slate-400'}`}>{run.status}</span>
                      <span className="text-[9px] text-slate-600 font-mono">{run.startedAt?.slice(11, 19)}</span>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1 line-clamp-2">{run.error ?? run.output ?? run.jobId}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </PageTransition>
  );
}
