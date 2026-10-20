/**
 * Self-Improvement — a closed loop: evaluate → propose → approve → apply → record.
 *
 * Self-modification is never silent. A change is only applied after the
 * `ApprovalGate` allows it; a denial (or an `ask` with no approver, which fails
 * closed) is recorded as a rejection and the system is left unchanged. This is
 * the level-11 guardrail from the sweep plan.
 *
 * `SkillCurator` is the complementary maintenance pass: it recommends pruning
 * skills that have proven unreliable, which the same loop can then act on.
 */

import type { ApprovalGate } from './approval-gate.js';

export type ImprovementKind = 'skill' | 'prompt' | 'policy';

export interface Evaluation {
  /** What was evaluated, e.g. an agent run id or a skill name. */
  target: string;
  /** Normalised 0..1 quality score. */
  score: number;
  /** Whether the evaluation is considered a pass. */
  passed: boolean;
  details?: Record<string, unknown>;
}

export interface ImprovementProposal {
  id: string;
  kind: ImprovementKind;
  title: string;
  rationale: string;
  /** The concrete change; interpreted by the applier. */
  payload: unknown;
  createdAt: string;
}

export interface ApplyResult {
  ok: boolean;
  error?: string;
}

export interface Applier {
  apply(proposal: ImprovementProposal): Promise<ApplyResult>;
}

export interface ImprovementRecord {
  proposal: ImprovementProposal;
  decision: 'applied' | 'rejected';
  at: string;
  reason?: string;
  applyResult?: ApplyResult;
}

export interface ImprovementLoopOptions {
  approval: ApprovalGate;
  applier: Applier;
  /** Skip proposing when an evaluation passes at or above this score. Default 0.8. */
  minScore?: number;
  /** Scope passed to the approval gate. Default 'self-improvement'. */
  scope?: string;
  now?: () => Date;
}

export class ImprovementLoop {
  private approval: ApprovalGate;
  private applier: Applier;
  private minScore: number;
  private scope: string;
  private now: () => Date;
  private records: ImprovementRecord[] = [];

  constructor(options: ImprovementLoopOptions) {
    this.approval = options.approval;
    this.applier = options.applier;
    this.minScore = options.minScore ?? 0.8;
    this.scope = options.scope ?? 'self-improvement';
    this.now = options.now ?? (() => new Date());
  }

  /**
   * Run one iteration. Returns the record, or `null` when the evaluation already
   * passes and no change is warranted.
   */
  async run(
    evaluation: Evaluation,
    propose: (evaluation: Evaluation) => ImprovementProposal | Promise<ImprovementProposal>,
  ): Promise<ImprovementRecord | null> {
    if (evaluation.passed && evaluation.score >= this.minScore) return null;

    const proposal = await propose(evaluation);
    const request = this.approval.createRequest(
      'apply_improvement',
      { kind: proposal.kind, title: proposal.title, target: evaluation.target },
      this.scope,
    );
    const decision = await this.approval.evaluate(request);

    const at = this.now().toISOString();
    if (decision.decision !== 'allow') {
      const record: ImprovementRecord = {
        proposal,
        decision: 'rejected',
        at,
        reason: decision.reason ?? 'not approved',
      };
      this.records.push(record);
      return record;
    }

    const applyResult = await this.applier.apply(proposal);
    const record: ImprovementRecord = {
      proposal,
      decision: applyResult.ok ? 'applied' : 'rejected',
      at,
      ...(applyResult.ok ? {} : { reason: applyResult.error }),
      applyResult,
    };
    this.records.push(record);
    return record;
  }

  history(): ImprovementRecord[] {
    return [...this.records];
  }

  get appliedCount(): number {
    return this.records.filter((r) => r.decision === 'applied').length;
  }
}

// =============================================================================
// Skill curator
// =============================================================================

export interface CuratableSkill {
  id: string;
  name: string;
  attempts: number;
  successes: number;
  lastUsedAt?: string;
}

export interface CuratorOptions {
  /** Only judge skills with at least this many attempts. Default 5. */
  minAttempts?: number;
  /** Prune skills whose success rate is below this. Default 0.4. */
  minSuccessRate?: number;
  /** Prune skills unused for longer than this (ms). Default 30 days. */
  maxIdleMs?: number;
  now?: () => number;
}

export interface CurationResult {
  keep: string[];
  prune: string[];
  reasons: Record<string, string>;
}

export class SkillCurator {
  private minAttempts: number;
  private minSuccessRate: number;
  private maxIdleMs: number;
  private now: () => number;

  constructor(options: CuratorOptions = {}) {
    this.minAttempts = options.minAttempts ?? 5;
    this.minSuccessRate = options.minSuccessRate ?? 0.4;
    this.maxIdleMs = options.maxIdleMs ?? 30 * 24 * 60 * 60 * 1000;
    this.now = options.now ?? (() => Date.now());
  }

  review(skills: CuratableSkill[]): CurationResult {
    const keep: string[] = [];
    const prune: string[] = [];
    const reasons: Record<string, string> = {};

    for (const skill of skills) {
      const rate = skill.attempts > 0 ? skill.successes / skill.attempts : 1;
      if (skill.attempts >= this.minAttempts && rate < this.minSuccessRate) {
        prune.push(skill.id);
        reasons[skill.id] = `low success rate ${(rate * 100).toFixed(0)}% over ${skill.attempts} attempts`;
        continue;
      }
      if (skill.lastUsedAt) {
        const idle = this.now() - new Date(skill.lastUsedAt).getTime();
        if (idle > this.maxIdleMs) {
          prune.push(skill.id);
          reasons[skill.id] = `idle for ${Math.round(idle / 86_400_000)} days`;
          continue;
        }
      }
      keep.push(skill.id);
    }

    return { keep, prune, reasons };
  }
}

export function createImprovementLoop(options: ImprovementLoopOptions): ImprovementLoop {
  return new ImprovementLoop(options);
}

export function createSkillCurator(options?: CuratorOptions): SkillCurator {
  return new SkillCurator(options);
}
