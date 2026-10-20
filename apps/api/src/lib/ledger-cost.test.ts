import { describe, it, expect } from 'vitest';
import type { LedgerEntry, ModelPricing } from '@optimus/orchestrator';
import { summariseLedgerCost, summariseLedgerOverview } from './ledger-cost.js';

const PRICING: ModelPricing[] = [
  { modelId: 'gpt-4o', provider: 'openai', inputCostPerMTok: 2.5, outputCostPerMTok: 10, tier: 'standard' },
];

function entry(over: Partial<LedgerEntry>): LedgerEntry {
  return { turn: 1, phase: 'prompt', tokens: 0, at: '2026-01-01T00:00:00.000Z', ...over };
}

describe('summariseLedgerCost', () => {
  it('prices prompt and completion tokens at their respective rates', () => {
    const entries: LedgerEntry[] = [
      entry({ turn: 1, phase: 'prompt', tokens: 1_000_000, category: 'gpt-4o' }),
      entry({ turn: 1, phase: 'completion', tokens: 1_000_000, category: 'gpt-4o' }),
    ];
    const result = summariseLedgerCost(entries, PRICING);

    expect(result.totalCostUsd).toBeCloseTo(12.5, 6); // 2.5 + 10
    expect(result.costByModel).toHaveLength(1);
    expect(result.costByModel[0]).toMatchObject({
      modelId: 'gpt-4o',
      provider: 'openai',
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
      priced: true,
    });
    expect(result.unpricedModels).toEqual([]);
  });

  it('flags an unknown model as unpriced but still counts its tokens', () => {
    const entries: LedgerEntry[] = [
      entry({ phase: 'prompt', tokens: 500, category: 'mystery-model' }),
      entry({ phase: 'completion', tokens: 200, category: 'mystery-model' }),
    ];
    const result = summariseLedgerCost(entries, PRICING);

    expect(result.totalCostUsd).toBe(0);
    expect(result.costByModel[0]).toMatchObject({ modelId: 'mystery-model', inputTokens: 500, outputTokens: 200, priced: false });
    expect(result.unpricedModels).toEqual(['mystery-model']);
  });

  it('is empty for an empty ledger', () => {
    expect(summariseLedgerCost([], PRICING)).toEqual({ costByModel: [], totalCostUsd: 0, unpricedModels: [] });
  });
});

describe('summariseLedgerOverview', () => {
  it('aggregates per-session cost, per-day tokens, and totals', () => {
    const ledgers = [
      {
        sessionId: 'a',
        turns: 1,
        promptTokens: 1_000_000,
        completionTokens: 0,
        totalTokens: 1_000_000,
        entries: [
          entry({ phase: 'prompt', tokens: 1_000_000, category: 'gpt-4o', at: '2026-02-01T10:00:00.000Z' }),
        ],
      },
      {
        sessionId: 'b',
        turns: 2,
        promptTokens: 0,
        completionTokens: 2_000_000,
        totalTokens: 2_000_000,
        entries: [
          entry({ phase: 'completion', tokens: 1_000_000, category: 'gpt-4o', at: '2026-02-01T12:00:00.000Z' }),
          entry({ phase: 'completion', tokens: 1_000_000, category: 'unknown-x', at: '2026-02-02T09:00:00.000Z' }),
        ],
      },
    ];

    const overview = summariseLedgerOverview(ledgers, PRICING);

    // Session 'b' costs more (10) than 'a' (2.5) and is listed first.
    expect(overview.sessions.map((s) => s.sessionId)).toEqual(['b', 'a']);
    expect(overview.sessions[0].costUsd).toBeCloseTo(10, 6);
    expect(overview.sessions[0].unpricedModels).toEqual(['unknown-x']);

    // Daily rows are grouped by date and ordered.
    expect(overview.daily.map((d) => d.date)).toEqual(['2026-02-01', '2026-02-02']);
    expect(overview.daily[0].tokens).toBe(2_000_000);
    expect(overview.daily[0].costUsd).toBeCloseTo(12.5, 6);
    expect(overview.daily[1].costUsd).toBe(0); // unpriced model

    // Hourly rows bucket entries by hour, in order.
    expect(overview.hourly.map((h) => h.hour)).toEqual([
      '2026-02-01T10:00',
      '2026-02-01T12:00',
      '2026-02-02T09:00',
    ]);
    expect(overview.hourly[1].costUsd).toBeCloseTo(10, 6);

    expect(overview.totals).toMatchObject({ sessions: 2, turns: 3, tokens: 3_000_000 });
    expect(overview.totals.costUsd).toBeCloseTo(12.5, 6);
  });

  it('is empty when there are no ledgers', () => {
    expect(summariseLedgerOverview([], PRICING)).toEqual({
      sessions: [],
      daily: [],
      hourly: [],
      totals: { sessions: 0, turns: 0, tokens: 0, costUsd: 0 },
    });
  });
});
