// =============================================================================
// Optimus 3.0 — Ledger cost summarisation
// =============================================================================
//
// Pure function turning a session's replay-ledger entries into a per-model cost
// breakdown using the real pricing catalog. No fabrication: a model with no
// price entry is reported as unpriced (cost 0 but flagged), never silently
// costed at zero.

import type { LedgerEntry, ModelPricing } from '@optimus/orchestrator';

export interface ModelCostRow {
  modelId: string;
  provider?: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  priced: boolean;
}

export interface LedgerCostSummary {
  costByModel: ModelCostRow[];
  totalCostUsd: number;
  unpricedModels: string[];
}

const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

function priceMap(pricing: ModelPricing[]): Map<string, ModelPricing> {
  return new Map(pricing.map((p) => [p.modelId.toLowerCase(), p]));
}

/** Cost of one ledger entry at the catalog rate, or 0 when unpriced. */
function entryCost(entry: LedgerEntry, prices: Map<string, ModelPricing>): number {
  const price = entry.category ? prices.get(entry.category.toLowerCase()) : undefined;
  if (!price) return 0;
  const rate = entry.phase === 'prompt' ? price.inputCostPerMTok : price.outputCostPerMTok;
  return (entry.tokens / 1_000_000) * rate;
}

export function summariseLedgerCost(entries: LedgerEntry[], pricing: ModelPricing[]): LedgerCostSummary {
  const prices = priceMap(pricing);
  const rows = new Map<string, ModelCostRow>();

  for (const entry of entries) {
    const modelId = entry.category ?? 'unknown';
    let row = rows.get(modelId);
    if (!row) {
      row = { modelId, inputTokens: 0, outputTokens: 0, costUsd: 0, priced: false };
      rows.set(modelId, row);
    }
    // Tokens are always counted; only the cost needs a price entry.
    if (entry.phase === 'prompt') row.inputTokens += entry.tokens;
    else row.outputTokens += entry.tokens;

    const price = prices.get(modelId.toLowerCase());
    if (!price) continue;
    row.priced = true;
    row.provider = price.provider;
    row.costUsd += entryCost(entry, prices);
  }

  const costByModel = [...rows.values()].map((r) => ({ ...r, costUsd: round6(r.costUsd) }));
  return {
    costByModel,
    totalCostUsd: round6(costByModel.reduce((sum, r) => sum + r.costUsd, 0)),
    unpricedModels: costByModel.filter((r) => !r.priced).map((r) => r.modelId),
  };
}

export interface LedgerLike {
  sessionId: string;
  turns: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  entries: LedgerEntry[];
}

export interface SessionLedgerRow {
  sessionId: string;
  turns: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  unpricedModels: string[];
}

export interface DailyLedgerRow {
  date: string;
  tokens: number;
  costUsd: number;
}

export interface HourlyLedgerRow {
  /** Bucket start, ISO without seconds: `YYYY-MM-DDTHH:00`. */
  hour: string;
  tokens: number;
  costUsd: number;
}

export interface LedgerOverview {
  sessions: SessionLedgerRow[];
  daily: DailyLedgerRow[];
  hourly: HourlyLedgerRow[];
  totals: { sessions: number; turns: number; tokens: number; costUsd: number };
}

function bucket(rows: Map<string, { tokens: number; costUsd: number }>, key: string, tokens: number, costUsd: number): void {
  let row = rows.get(key);
  if (!row) {
    row = { tokens: 0, costUsd: 0 };
    rows.set(key, row);
  }
  row.tokens += tokens;
  row.costUsd += costUsd;
}

/** Aggregate every in-memory session ledger into per-session + time-series views. */
export function summariseLedgerOverview(ledgers: LedgerLike[], pricing: ModelPricing[]): LedgerOverview {
  const prices = priceMap(pricing);
  const sessions: SessionLedgerRow[] = [];
  const days = new Map<string, { tokens: number; costUsd: number }>();
  const hours = new Map<string, { tokens: number; costUsd: number }>();

  for (const ledger of ledgers) {
    const cost = summariseLedgerCost(ledger.entries, pricing);
    sessions.push({
      sessionId: ledger.sessionId,
      turns: ledger.turns,
      promptTokens: ledger.promptTokens,
      completionTokens: ledger.completionTokens,
      totalTokens: ledger.totalTokens,
      costUsd: cost.totalCostUsd,
      unpricedModels: cost.unpricedModels,
    });
    for (const entry of ledger.entries) {
      const c = entryCost(entry, prices);
      bucket(days, entry.at.slice(0, 10), entry.tokens, c);
      bucket(hours, `${entry.at.slice(0, 13)}:00`, entry.tokens, c);
    }
  }

  sessions.sort((a, b) => (b.costUsd - a.costUsd) || (b.totalTokens - a.totalTokens));
  const daily = [...days.entries()]
    .map(([date, v]) => ({ date, tokens: v.tokens, costUsd: round6(v.costUsd) }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const hourly = [...hours.entries()]
    .map(([hour, v]) => ({ hour, tokens: v.tokens, costUsd: round6(v.costUsd) }))
    .sort((a, b) => a.hour.localeCompare(b.hour));

  return {
    sessions,
    daily,
    hourly,
    totals: {
      sessions: sessions.length,
      turns: sessions.reduce((s, r) => s + r.turns, 0),
      tokens: sessions.reduce((s, r) => s + r.totalTokens, 0),
      costUsd: round6(sessions.reduce((s, r) => s + r.costUsd, 0)),
    },
  };
}
