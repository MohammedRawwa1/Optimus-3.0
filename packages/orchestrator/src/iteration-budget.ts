/**
 * Iteration Budget — a per-agent consume/refund counter.
 *
 * Ported from hermes-agent's `agent/iteration_budget.py`. Each agent (parent or
 * subagent) holds its own budget so total iterations across a delegation tree
 * can exceed any single agent's cap. Programmatic/executable turns can refund
 * iterations so they do not eat into the interactive budget.
 */

export class IterationBudget {
  readonly maxTotal: number;
  private used = 0;

  constructor(maxTotal: number) {
    this.maxTotal = Math.max(0, Math.floor(maxTotal));
  }

  /** Try to consume one iteration. Returns false when the budget is exhausted. */
  consume(): boolean {
    if (this.used >= this.maxTotal) return false;
    this.used += 1;
    return true;
  }

  /** Give back one iteration (e.g. for a programmatic/executable turn). */
  refund(): void {
    if (this.used > 0) this.used -= 1;
  }

  get consumed(): number {
    return this.used;
  }

  get remaining(): number {
    return Math.max(0, this.maxTotal - this.used);
  }

  get exhausted(): boolean {
    return this.used >= this.maxTotal;
  }
}
