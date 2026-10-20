'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { KpiCard, CostBreakdown, MetricChart, Footer, HeaderBadge, PageTransition, type CostItem, type MetricDataPoint } from '@optimus/ui';
import {
  fetchCostDashboard,
  fetchReplayOverview,
  type CostDashboard,
  type LedgerOverview,
} from '../../lib/api';

const PALETTE = ['#8b5cf6', '#a78bfa', '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#06b6d4', '#f472b6'];

function money(value: number): string {
  if (value === 0) return '$0.00';
  if (value < 0.01) return `$${value.toFixed(5)}`;
  return `$${value.toFixed(2)}`;
}

function tokens(value: number): string {
  return value.toLocaleString('en-US');
}

function budgetLevel(pct: number): 'green' | 'amber' | 'red' {
  if (pct >= 100) return 'red';
  if (pct >= 80) return 'amber';
  return 'green';
}

export default function CostPage() {
  const [dashboard, setDashboard] = useState<CostDashboard | null>(null);
  const [ledger, setLedger] = useState<LedgerOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [granularity, setGranularity] = useState<'day' | 'hour'>('day');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [cost, replay] = await Promise.all([fetchCostDashboard(), fetchReplayOverview()]);
    if (cost.success && cost.data) setDashboard(cost.data);
    else setError(cost.error?.message ?? 'Could not reach the orchestrator API');
    if (replay.success && replay.data) setLedger(replay.data);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const todayCost = dashboard?.today.totalCost ?? 0;
  const monthCost = dashboard?.dashboard.totalCost ?? 0;
  const projected = dashboard?.dashboard.projectedCost ?? 0;
  const ledgerCost = ledger?.totals.costUsd ?? 0;

  const modelItems: CostItem[] = useMemo(
    () => (dashboard?.dashboard.costByModel ?? []).map((m, i) => ({ label: m.modelId, value: m.cost, color: PALETTE[i % PALETTE.length] })),
    [dashboard]
  );
  const agentItems: CostItem[] = useMemo(
    () => (dashboard?.dashboard.costByAgent ?? []).map((a, i) => ({ label: a.agentId, value: a.cost, color: PALETTE[i % PALETTE.length] })),
    [dashboard]
  );

  // Cost over time, aggregated from every session ledger. No synthesis: an
  // empty ledger yields an empty series and the chart shows an empty state.
  const series: MetricDataPoint[] = useMemo(() => {
    if (granularity === 'day') {
      return (ledger?.daily ?? []).map((d) => ({ label: d.date.slice(5), value: d.costUsd, secondary: d.tokens }));
    }
    return (ledger?.hourly ?? []).map((h) => ({ label: h.hour.slice(11, 16), value: h.costUsd, secondary: h.tokens }));
  }, [ledger, granularity]);

  const budgetStatus = dashboard?.dashboard.budgetStatus ?? [];
  const worstPct = budgetStatus.reduce((max, b) => Math.max(max, b.pct), 0);
  const worstBadge = worstPct >= 100 ? 'critical' : worstPct >= 80 ? 'warning' : 'ok';

  return (
    <PageTransition>
      <div className="space-y-5 sm:space-y-6 lg:space-y-8">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-3 mb-1">
              <h2 className="text-xl sm:text-2xl font-bold text-white">Cost Governance</h2>
              <HeaderBadge label={`month: ${money(monthCost)}`} variant="amber" />
            </div>
            <p className="text-slate-400 text-xs sm:text-sm">
              Live spend from recorded cost entries and per-session token ledgers
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] sm:text-xs px-3 py-1.5 rounded-full bg-slate-800/60 text-slate-300 font-mono">
              {loading ? 'loading…' : `updated ${new Date().toLocaleTimeString()}`}
            </span>
            <button
              onClick={() => void refresh()}
              className="text-xs px-3 py-1.5 rounded-lg bg-slate-800/50 border border-slate-700/30 text-slate-300 hover:text-white transition-colors cursor-pointer"
            >
              Refresh
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 px-4 py-3 text-xs text-rose-300">{error}</div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 lg:gap-5">
          <KpiCard label="Today's Spend" value={money(todayCost)} color="blue" subtitle={`${dashboard?.today.totalRequests ?? 0} requests`} />
          <KpiCard label="This Month" value={money(monthCost)} color="purple" subtitle={`${dashboard?.today.agentCount ?? 0} agents`} />
          <KpiCard label="Projected Monthly" value={money(projected)} color="amber" subtitle="From current usage" />
          <KpiCard label="Ledger Cost" value={money(ledgerCost)} color="emerald" subtitle={`${tokens(ledger?.totals.tokens ?? 0)} tokens`} />
        </div>

        {/* Cost by Model and Agent */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:gap-5">
          {modelItems.length > 0 ? (
            <CostBreakdown title="Cost by Model (This Month)" items={modelItems} total={monthCost} />
          ) : (
            <EmptyCard title="Cost by Model (This Month)" hint="No cost entries recorded yet." />
          )}
          {agentItems.length > 0 ? (
            <CostBreakdown title="Cost by Agent (This Month)" items={agentItems} total={monthCost} />
          ) : (
            <EmptyCard title="Cost by Agent (This Month)" hint="No agent cost entries recorded yet." />
          )}
        </div>

        {/* Cost over time */}
        <div className="space-y-3">
          <div className="flex items-center justify-end gap-1">
            <span className="text-[10px] text-slate-500 mr-1">Granularity</span>
            <button
              onClick={() => setGranularity('day')}
              className={`text-[10px] px-2.5 py-1 rounded-lg border transition-colors cursor-pointer ${
                granularity === 'day' ? 'bg-blue-500/10 border-blue-500/30 text-blue-300' : 'bg-slate-800/50 border-slate-700/30 text-slate-400 hover:text-white'
              }`}
            >
              Day
            </button>
            <button
              onClick={() => setGranularity('hour')}
              className={`text-[10px] px-2.5 py-1 rounded-lg border transition-colors cursor-pointer ${
                granularity === 'hour' ? 'bg-blue-500/10 border-blue-500/30 text-blue-300' : 'bg-slate-800/50 border-slate-700/30 text-slate-400 hover:text-white'
              }`}
            >
              Hour
            </button>
          </div>
          {series.length > 0 ? (
            <MetricChart
              title={`Cost over time (${granularity === 'day' ? 'per day' : 'per hour'})`}
              data={series}
              color="#10b981"
              gradientFrom="rgba(16,185,129,0.35)"
              gradientTo="rgba(16,185,129,0)"
              formatValue={money}
              badge={`${series.length} buckets`}
              height={180}
            />
          ) : (
            <EmptyCard title={`Cost over time (${granularity === 'day' ? 'per day' : 'per hour'})`} hint="No ledger activity yet — cost will plot here as billed turns accumulate." />
          )}
        </div>

        {/* Daily ledger spend */}
        <div className="glass rounded-xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-700/30">
            <h3 className="font-semibold text-white text-sm sm:text-base">Daily Ledger Spend</h3>
          </div>
          <div className="table-responsive">
            <table className="w-full">
              <thead>
                <tr className="text-left text-[11px] sm:text-xs text-slate-400 border-b border-slate-700/30">
                  <th className="px-4 sm:px-5 py-3 font-medium">Date</th>
                  <th className="px-4 sm:px-5 py-3 font-medium">Tokens</th>
                  <th className="px-4 sm:px-5 py-3 font-medium">Cost</th>
                </tr>
              </thead>
              <tbody>
                {(!ledger || ledger.daily.length === 0) ? (
                  <tr>
                    <td colSpan={3} className="px-4 sm:px-5 py-4 text-xs text-slate-500">
                      No ledger activity yet. Billed turns will appear here.
                    </td>
                  </tr>
                ) : (
                  ledger.daily.map((row) => (
                    <tr key={row.date} className="border-b border-slate-700/20 hover:bg-slate-700/20 transition-colors">
                      <td className="px-4 sm:px-5 py-3.5 text-xs sm:text-sm text-white">{row.date}</td>
                      <td className="px-4 sm:px-5 py-3.5 font-mono text-xs text-slate-300">{tokens(row.tokens)}</td>
                      <td className="px-4 sm:px-5 py-3.5 font-mono text-xs sm:text-sm text-white font-semibold">{money(row.costUsd)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Per-session ledger */}
        <div className="glass rounded-xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-700/30 flex items-center justify-between">
            <h3 className="font-semibold text-white text-sm sm:text-base">Per-Session Ledger</h3>
            <span className="text-xs text-slate-500 font-mono">{ledger?.totals.sessions ?? 0} sessions · {tokens(ledger?.totals.turns ?? 0)} turns</span>
          </div>
          <div className="table-responsive">
            <table className="w-full">
              <thead>
                <tr className="text-left text-[11px] sm:text-xs text-slate-400 border-b border-slate-700/30">
                  <th className="px-4 sm:px-5 py-3 font-medium">Session</th>
                  <th className="px-4 sm:px-5 py-3 font-medium">Turns</th>
                  <th className="px-4 sm:px-5 py-3 font-medium">Prompt</th>
                  <th className="px-4 sm:px-5 py-3 font-medium">Completion</th>
                  <th className="px-4 sm:px-5 py-3 font-medium">Total</th>
                  <th className="px-4 sm:px-5 py-3 font-medium">Cost</th>
                </tr>
              </thead>
              <tbody>
                {(!ledger || ledger.sessions.length === 0) ? (
                  <tr>
                    <td colSpan={6} className="px-4 sm:px-5 py-4 text-xs text-slate-500">
                      No session ledgers recorded in this process yet.
                    </td>
                  </tr>
                ) : (
                  ledger.sessions.map((s) => (
                    <tr key={s.sessionId} className="border-b border-slate-700/20 hover:bg-slate-700/20 transition-colors">
                      <td className="px-4 sm:px-5 py-3.5 font-mono text-xs text-blue-300 truncate max-w-[16rem]">{s.sessionId}</td>
                      <td className="px-4 sm:px-5 py-3.5 font-mono text-xs text-slate-300">{s.turns}</td>
                      <td className="px-4 sm:px-5 py-3.5 font-mono text-xs text-slate-400">{tokens(s.promptTokens)}</td>
                      <td className="px-4 sm:px-5 py-3.5 font-mono text-xs text-slate-400">{tokens(s.completionTokens)}</td>
                      <td className="px-4 sm:px-5 py-3.5 font-mono text-xs text-slate-200">{tokens(s.totalTokens)}</td>
                      <td className="px-4 sm:px-5 py-3.5 font-mono text-xs text-white">
                        {money(s.costUsd)}
                        {s.unpricedModels.length > 0 && <span className="text-amber-400"> · unpriced</span>}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Budget Rules */}
        <div className="glass rounded-xl">
          <div className="p-4 sm:p-5 border-b border-slate-700/30 flex items-center justify-between">
            <h3 className="font-semibold text-white text-sm sm:text-base">Budget Status</h3>
            {budgetStatus.length > 0 && (
              <HeaderBadge
                label={`worst: ${worstBadge}`}
                variant={worstBadge === 'ok' ? 'emerald' : worstBadge === 'warning' ? 'amber' : 'red'}
              />
            )}
          </div>
          <div className="p-3 sm:p-4 space-y-2.5">
            {budgetStatus.length === 0 ? (
              <p className="text-xs text-slate-500 px-1">No budget rules configured.</p>
            ) : (
              budgetStatus.map((rule) => {
                const level = budgetLevel(rule.pct);
                const dot = level === 'red' ? 'bg-red-400' : level === 'amber' ? 'bg-amber-400' : 'bg-emerald-400';
                const bar = level === 'red' ? 'bg-red-400' : level === 'amber' ? 'bg-amber-400' : 'bg-emerald-400';
                const text = level === 'red' ? 'text-red-400' : level === 'amber' ? 'text-amber-400' : 'text-emerald-400';
                return (
                  <div key={rule.ruleId} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-lg bg-slate-700/20">
                    <div className="flex items-center gap-3">
                      <span className={`w-2 h-2 rounded-full ${dot}`} />
                      <div>
                        <div className="text-xs sm:text-sm text-white font-medium">{rule.name}</div>
                        <div className="text-[10px] sm:text-xs text-slate-400">Budget: {money(rule.budget)} · on exceed: {rule.action}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 sm:gap-4">
                      <div className="font-mono text-xs sm:text-sm text-white">{money(rule.spent)}</div>
                      <div className="flex items-center gap-2">
                        <div className="w-16 sm:w-20 h-1.5 rounded-full bg-slate-600 overflow-hidden">
                          <div className={`h-full rounded-full ${bar}`} style={{ width: `${Math.min(100, rule.pct)}%` }} />
                        </div>
                        <span className={`font-mono text-[10px] sm:text-xs ${text}`}>{Math.round(rule.pct)}%</span>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Footer */}
        <Footer
          page="Cost"
          statusDot="online"
          statusText={`${budgetStatus.length} budget rule(s)`}
          stats={[
            { label: 'Today', value: money(todayCost), color: 'text-blue-400' },
            { label: 'Month', value: money(monthCost), color: 'text-purple-400' },
            { label: 'Ledger', value: money(ledgerCost), color: 'text-emerald-400' },
          ]}
          actions={[
            { label: 'Export CSV', variant: 'ghost', onClick: () => {} },
          ]}
        />
      </div>
    </PageTransition>
  );
}

function EmptyCard({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="rounded-2xl bg-slate-900/60 backdrop-blur-xl border border-slate-700/30 p-5">
      <h3 className="text-sm font-semibold text-slate-200 mb-2">{title}</h3>
      <p className="text-xs text-slate-500">{hint}</p>
    </div>
  );
}
