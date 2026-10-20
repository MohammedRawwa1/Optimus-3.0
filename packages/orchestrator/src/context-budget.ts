/**
 * Context Budget & Token Meter — Level 9 context economy.
 *
 * Two jobs, both learned from deepseek-harness (`compaction`/token-meter) and
 * hermes-agent (context engine references):
 *
 *  - `ContextBudget` assembles a *bounded* block of pinned facts plus optional
 *    references, dropping the lowest-priority items first so nothing unbounded
 *    ever reaches the prompt. It exposes a `fingerprint` that changes only when
 *    the assembled text changes, which is how a caller keeps the system prompt
 *    byte-stable for prompt caching instead of mutating it every turn.
 *
 *  - `TokenMeter` accounts for prompt/completion tokens per category with a
 *    budget, so a run can be steered before it overflows the window.
 */

// =============================================================================
// Token estimation
// =============================================================================

/** Cheap, deterministic estimate: ~4 characters per token. */
export function estimateTextTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

// =============================================================================
// Context references
// =============================================================================

export interface ContextReference {
  id: string;
  title: string;
  content: string;
  /** Higher priority wins when the budget is tight. Default 0. */
  priority?: number;
  /** Free-form kind tag, e.g. 'file' | 'doc' | 'url' | 'summary'. */
  kind?: string;
}

export interface PinnedContext {
  id: string;
  title: string;
  content: string;
}

export interface ContextAssembly {
  /** The rendered block, ready to append to a system/context message. */
  text: string;
  /** Ids of all included references, highest priority first. */
  included: string[];
  /** Ids dropped because the budget was exhausted. */
  dropped: string[];
  tokens: number;
  /** Stable hash of the assembled text — equal ⇒ cache-safe to reuse. */
  fingerprint: string;
}

export interface ContextBudgetOptions {
  /** Maximum tokens for the assembled block. Default 8000. */
  maxTokens?: number;
  /** Tokens reserved for framing/headers, excluded from the budget. Default 0. */
  reservedTokens?: number;
}

export class ContextBudget {
  private readonly maxTokens: number;
  private readonly reservedTokens: number;
  private pinned: PinnedContext[] = [];
  private refs: ContextReference[] = [];
  private lastFingerprint = '';

  constructor(options: ContextBudgetOptions = {}) {
    this.maxTokens = options.maxTokens ?? 8000;
    this.reservedTokens = options.reservedTokens ?? 0;
  }

  /** Pin content that must always be present (identity, workspace facts). */
  pin(title: string, content: string, id = `pin-${this.pinned.length + 1}`): void {
    const existing = this.pinned.findIndex((p) => p.id === id);
    const entry = { id, title, content };
    if (existing >= 0) this.pinned[existing] = entry;
    else this.pinned.push(entry);
  }

  /** Remove a pinned entry by id. */
  unpin(id: string): boolean {
    const before = this.pinned.length;
    this.pinned = this.pinned.filter((p) => p.id !== id);
    return this.pinned.length !== before;
  }

  /** Add or replace a reference. */
  add(ref: ContextReference): void {
    const idx = this.refs.findIndex((r) => r.id === ref.id);
    if (idx >= 0) this.refs[idx] = ref;
    else this.refs.push(ref);
  }

  remove(id: string): boolean {
    const before = this.refs.length;
    this.refs = this.refs.filter((r) => r.id !== id);
    return this.refs.length !== before;
  }

  /**
   * All references, highest priority first. Ties are broken by id so the order
   * — and therefore the assembled text's fingerprint — is independent of the
   * order references were added in, keeping the prompt byte-stable for caching.
   */
  references(): ContextReference[] {
    return [...this.refs].sort(
      (a, b) => (b.priority ?? 0) - (a.priority ?? 0) || a.id.localeCompare(b.id),
    );
  }

  /** The fingerprint of the last assembly (empty before the first call). */
  get fingerprint(): string {
    return this.lastFingerprint;
  }

  /**
   * Render the block within `budgetTokens` (defaults to the configured max).
   * Pinned content is always included; references are added in priority order
   * until the budget is exhausted, then the rest are dropped rather than
   * truncated mid-sentence.
   */
  assemble(budgetTokens?: number): ContextAssembly {
    const limit = Math.max(0, (budgetTokens ?? this.maxTokens) - this.reservedTokens);

    const sections: string[] = [];
    let used = 0;
    for (const pin of this.pinned) {
      const block = renderSection(pin.title, pin.content);
      sections.push(block);
      used += estimateTextTokens(block);
    }

    const included: string[] = [];
    const dropped: string[] = [];
    for (const ref of this.references()) {
      // A reference is included when its own body fits; block every retry after
      // the first drop keeps ordering deterministic.
      const block = renderSection(ref.title, ref.content);
      const cost = estimateTextTokens(block);
      if (used + cost <= limit) {
        sections.push(block);
        included.push(ref.id);
        used += cost;
      } else {
        dropped.push(ref.id);
      }
    }

    const text = sections.join('\n\n');
    this.lastFingerprint = fingerprint(text);
    return { text, included, dropped, tokens: estimateTextTokens(text), fingerprint: this.lastFingerprint };
  }

  /** Whether the assembly for these inputs is unchanged since the last call. */
  isStable(budgetTokens?: number): boolean {
    const before = this.lastFingerprint;
    const next = this.assemble(budgetTokens);
    return before !== '' && before === next.fingerprint;
  }
}

function renderSection(title: string, content: string): string {
  return `### ${title}\n${content}`.trim();
}

function fingerprint(text: string): string {
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) + hash) ^ text.charCodeAt(i);
  }
  return (hash >>> 0).toString(16);
}

// =============================================================================
// Token meter
// =============================================================================

export type TokenCategory = 'system' | 'tools' | 'skills' | 'memory' | 'context' | 'messages' | 'toolResults';

export interface TokenMeterReport {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  turns: number;
  byCategory: Record<string, number>;
  budget?: number;
  remaining?: number;
  overBudget: boolean;
}

/** Accounts for token spend across a run, per category, against a budget. */
export class TokenMeter {
  private budget?: number;
  private prompt = 0;
  private completion = 0;
  private turns = 0;
  private byCategory: Map<string, number> = new Map();

  constructor(budget?: number) {
    this.budget = budget;
  }

  setBudget(budget: number | undefined): void {
    this.budget = budget;
  }

  /** Attribute tokens to a prompt region (system prompt, tools index, …). */
  addCategory(category: TokenCategory | string, tokens: number): void {
    if (tokens <= 0) return;
    this.byCategory.set(category, (this.byCategory.get(category) ?? 0) + tokens);
  }

  /** Record one model turn's usage. */
  record(usage: { promptTokens?: number; completionTokens?: number; totalTokens?: number } = {}): void {
    const prompt = usage.promptTokens ?? 0;
    let completion = usage.completionTokens ?? 0;
    // Some providers report only a total; attribute it so the sum stays honest.
    if (prompt === 0 && completion === 0 && usage.totalTokens) completion = usage.totalTokens;
    this.prompt += prompt;
    this.completion += completion;
    this.turns += 1;
  }

  report(): TokenMeterReport {
    const total = this.prompt + this.completion;
    const report: TokenMeterReport = {
      promptTokens: this.prompt,
      completionTokens: this.completion,
      totalTokens: total,
      turns: this.turns,
      byCategory: Object.fromEntries(this.byCategory),
      overBudget: false,
    };
    if (this.budget !== undefined) {
      report.budget = this.budget;
      report.remaining = Math.max(0, this.budget - total);
      report.overBudget = total > this.budget;
    }
    return report;
  }

  /** True when recorded usage has reached/exceeded the budget. */
  isOverBudget(): boolean {
    if (this.budget === undefined) return false;
    return this.prompt + this.completion > this.budget;
  }

  reset(): void {
    this.prompt = 0;
    this.completion = 0;
    this.turns = 0;
    this.byCategory.clear();
  }
}
