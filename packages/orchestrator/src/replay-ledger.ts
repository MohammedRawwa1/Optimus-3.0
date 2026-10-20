/**
 * Replay Ledger — a deterministic, replayable token-accounting log.
 *
 * Mined from deepseek-harness's `compaction` accounting. `TokenMeter` answers
 * "how many tokens so far"; the ledger answers "what did each turn cost, and can
 * I rebuild a compacted conversation's cost exactly?" It records one entry per
 * turn (prompt + completion, per category) and can be serialised and replayed to
 * the same totals — essential for costing a reconstructed context window and for
 * asserting compaction did not change the billed work.
 */

export type LedgerPhase = 'prompt' | 'completion';

export interface LedgerEntry {
  /** Monotonic turn number, starting at 1. */
  turn: number;
  phase: LedgerPhase;
  tokens: number;
  category?: string;
  at: string;
}

export interface LedgerUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  category?: string;
}

export class ReplayLedger {
  private entries: LedgerEntry[] = [];
  private turn = 0;
  private now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  /** Record one turn's usage. A total-only usage is attributed to completion. */
  record(usage: LedgerUsage = {}): LedgerEntry[] {
    this.turn += 1;
    const at = new Date(this.now()).toISOString();
    const written: LedgerEntry[] = [];

    const prompt = usage.promptTokens ?? 0;
    let completion = usage.completionTokens ?? 0;
    if (prompt === 0 && completion === 0 && usage.totalTokens) completion = usage.totalTokens;

    if (prompt > 0) written.push(this.push({ turn: this.turn, phase: 'prompt', tokens: prompt, category: usage.category, at }));
    if (completion > 0) written.push(this.push({ turn: this.turn, phase: 'completion', tokens: completion, category: usage.category, at }));
    return written;
  }

  /** Rebuild the ledger from a prior snapshot (idempotent determinism check). */
  static fromJSON(json: string, now?: () => number): ReplayLedger {
    const parsed = JSON.parse(json) as { entries?: LedgerEntry[] };
    const ledger = new ReplayLedger(now);
    ledger.entries = (parsed.entries ?? []).map((e) => ({ ...e }));
    ledger.turn = ledger.entries.reduce((max, e) => Math.max(max, e.turn), 0);
    return ledger;
  }

  toJSON(): string {
    return JSON.stringify({ entries: this.entries });
  }

  entriesFor(turn: number): LedgerEntry[] {
    return this.entries.filter((e) => e.turn === turn);
  }

  /** The exact ordered entries — replaying this list reproduces every total. */
  rebuild(): LedgerEntry[] {
    return this.entries.map((e) => ({ ...e }));
  }

  totalTokens(): number {
    return this.entries.reduce((sum, e) => sum + e.tokens, 0);
  }

  promptTokens(): number {
    return this.entries.filter((e) => e.phase === 'prompt').reduce((s, e) => s + e.tokens, 0);
  }

  completionTokens(): number {
    return this.entries.filter((e) => e.phase === 'completion').reduce((s, e) => s + e.tokens, 0);
  }

  byCategory(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const e of this.entries) {
      const key = e.category ?? 'uncategorised';
      out[key] = (out[key] ?? 0) + e.tokens;
    }
    return out;
  }

  turns(): number {
    return this.turn;
  }

  reset(): void {
    this.entries = [];
    this.turn = 0;
  }

  private push(entry: LedgerEntry): LedgerEntry {
    this.entries.push(entry);
    return entry;
  }
}

export function createReplayLedger(now?: () => number): ReplayLedger {
  return new ReplayLedger(now);
}
