'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PageTransition } from '@optimus/ui';
import {
  fetchAgentSkills,
  createAgentSkill,
  deleteAgentSkill,
  recordSkillUsage,
  learnSkill,
  type AgentSkill,
} from '../../lib/api';

export default function SkillsPage() {
  const [skills, setSkills] = useState<AgentSkill[]>([]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<AgentSkill | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ name: '', description: '', instructions: '', tags: '' });

  const load = useCallback(async (q?: string) => {
    setError(null);
    const res = await fetchAgentSkills(q);
    if (res.success && res.data) setSkills(res.data.skills);
    else setError(res.error?.message ?? 'Could not reach the orchestrator API');
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSearch = useCallback((q: string) => {
    setQuery(q);
    void load(q.trim() ? q : undefined);
  }, [load]);

  const handleCreate = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await createAgentSkill({
      name: form.name,
      description: form.description,
      instructions: form.instructions,
      tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean),
    });
    if (res.success) {
      setShowForm(false);
      setForm({ name: '', description: '', instructions: '', tags: '' });
      await load();
    } else {
      setError(res.error?.message ?? 'Could not create the skill');
    }
  }, [form, load]);

  const handleLearn = useCallback(async () => {
    const res = await learnSkill({
      task: 'Review the latest agent run',
      outcome: 'success',
      summary: 'Captured from the dashboard',
    });
    setNotice(res.success ? (res.data?.learned ? 'Distilled a new skill from experience.' : 'Run did not yield a reusable skill.') : null);
    if (res.success) await load();
    else setError(res.error?.message ?? 'Learn failed');
    setTimeout(() => setNotice(null), 4000);
  }, [load]);

  return (
    <PageTransition>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Agent Skills</h1>
          <p className="text-sm text-slate-500 mt-1">Reusable procedures the agent learns and applies across runs</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => void handleLearn()} className="text-xs px-3 py-1.5 rounded-lg bg-slate-800/50 border border-slate-700/30 text-slate-300 hover:text-white transition-colors cursor-pointer">Distil from run</button>
          <button onClick={() => setShowForm((v) => !v)} className="text-xs px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white transition-colors cursor-pointer">
            {showForm ? 'Cancel' : 'New skill'}
          </button>
        </div>
      </div>

      {error && <div className="mb-4 rounded-xl border border-rose-500/20 bg-rose-500/5 px-4 py-3 text-xs text-rose-300">{error}</div>}
      {notice && <div className="mb-4 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-4 py-3 text-xs text-emerald-300">{notice}</div>}

      <div className="mb-5">
        <input
          value={query}
          onChange={(e) => handleSearch(e.target.value)}
          placeholder="Search skills by name, description or tag…"
          className="w-full rounded-xl bg-slate-900/60 border border-slate-700/30 px-4 py-3 text-sm text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-blue-500/40"
        />
      </div>

      {showForm && (
        <form onSubmit={handleCreate} className="glass rounded-xl p-4 sm:p-5 mb-5 space-y-3">
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Skill name" required
            className="w-full rounded-lg bg-slate-900/60 border border-slate-700/40 px-3 py-2 text-sm text-slate-200 placeholder:text-slate-600" />
          <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Short description"
            className="w-full rounded-lg bg-slate-900/60 border border-slate-700/40 px-3 py-2 text-sm text-slate-200 placeholder:text-slate-600" />
          <textarea value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} placeholder="Instructions the agent should follow" required rows={4}
            className="w-full rounded-lg bg-slate-900/60 border border-slate-700/40 px-3 py-2 text-sm text-slate-200 placeholder:text-slate-600" />
          <input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="tags, comma, separated"
            className="w-full rounded-lg bg-slate-900/60 border border-slate-700/40 px-3 py-2 text-sm text-slate-200 placeholder:text-slate-600" />
          <button type="submit" className="text-xs px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer">Create skill</button>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 lg:gap-6">
        <div className="lg:col-span-2">
          <div className="glass rounded-xl p-4 sm:p-5">
            <h3 className="text-sm font-semibold text-slate-200 mb-3">Skills <span className="text-slate-500 font-normal">({skills.length})</span></h3>
            {skills.length === 0 ? (
              <p className="text-xs text-slate-500">No skills found.</p>
            ) : (
              <ul className="space-y-2">
                {skills.map((skill) => (
                  <li key={skill.id} onClick={() => setSelected(skill)}
                    className={`rounded-lg border px-3 py-2.5 cursor-pointer transition-colors ${selected?.id === skill.id ? 'border-blue-500/40 bg-blue-500/5' : 'border-slate-700/20 bg-slate-900/40 hover:border-slate-600/40'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-200 truncate">{skill.name}</span>
                      <span className="text-[10px] text-slate-500 font-mono">{skill.source ?? 'builtin'}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">{skill.description}</p>
                    {skill.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {skill.tags.slice(0, 6).map((t) => (
                          <span key={t} className="px-1.5 py-0.5 rounded text-[9px] bg-slate-700/30 text-slate-400">#{t}</span>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div>
          {selected ? (
            <div className="glass rounded-xl p-4 sm:p-5">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-semibold text-white text-sm">{selected.name}</h3>
                <button onClick={() => setSelected(null)} className="text-slate-400 hover:text-slate-200 cursor-pointer p-1">✕</button>
              </div>
              <p className="text-[11px] text-slate-400 mb-3">{selected.description}</p>
              <div className="text-[11px] text-slate-300 whitespace-pre-wrap rounded-lg bg-slate-900/40 border border-slate-700/20 p-3 max-h-56 overflow-y-auto">{selected.instructions}</div>
              <div className="flex items-center justify-between mt-3">
                <span className="text-[10px] text-slate-500 font-mono">
                  {selected.usage ? `${selected.usage.successes}/${selected.usage.attempts} ok` : 'no usage'}
                </span>
                <div className="flex gap-2">
                  <button onClick={() => void recordSkillUsage(selected.id, true).then(() => load(query || undefined))} className="text-[10px] text-emerald-400 hover:text-emerald-300 cursor-pointer">+success</button>
                  <button onClick={() => void recordSkillUsage(selected.id, false).then(() => load(query || undefined))} className="text-[10px] text-amber-400 hover:text-amber-300 cursor-pointer">+failure</button>
                  <button onClick={() => void deleteAgentSkill(selected.id).then(() => { setSelected(null); return load(query || undefined); })} className="text-[10px] text-rose-400 hover:text-rose-300 cursor-pointer">delete</button>
                </div>
              </div>
            </div>
          ) : (
            <div className="glass rounded-xl p-6 sm:p-8 text-center">
              <div className="text-3xl mb-3 text-slate-600">✦</div>
              <p className="text-slate-500 text-xs sm:text-sm">Select a skill to see its instructions and usage</p>
            </div>
          )}
        </div>
      </div>
    </PageTransition>
  );
}
