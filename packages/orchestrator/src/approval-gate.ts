/**
 * ApprovalGate — human-in-the-loop permission decisions for tool calls.
 *
 * Not every tool call is safe to run unattended: writing files, running shell
 * commands, or spending money may need a human decision. This mirrors the
 * `ctx.approval` seam in deepseek-harness and the approval subsystem in
 * hermes-agent: a one-shot permission decision evaluated *before* a tool runs.
 *
 * Rules are matched in order; the first match wins. A rule may `allow`, `deny`,
 * or `ask`. When a rule says `ask` the gate defers to the configured sink (a UI
 * promise, an approval queue, a webhook). If no sink is available the gate
 * **fails closed** — an unanswerable approval is a denial, never a silent allow.
 */

import { randomUUID } from 'node:crypto';

export type ApprovalDecision = 'allow' | 'deny' | 'ask';

export interface ApprovalRequest {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  /** Logical caller (agent/tenant), used by scopes and audit. */
  scope?: string;
  /** Human-readable explanation for the requester. */
  reason?: string;
  requestedAt: string;
}

export interface ApprovalRule {
  /** Tool name to match, or a predicate. Omit to match every tool. */
  tool?: string | ((name: string) => boolean);
  /** Optional argument predicate — the rule only matches when it returns true. */
  when?: (args: Record<string, unknown>) => boolean;
  decision: ApprovalDecision;
  reason?: string;
}

export interface ApprovalResolution {
  decision: 'allow' | 'deny';
  /** True when no human was involved (a rule decided it). */
  automatic: boolean;
  reason?: string;
  /** Who decided, when a sink answered. */
  decidedBy?: string;
}

export type ApprovalSink = (request: ApprovalRequest) => Promise<ApprovalResolution> | ApprovalResolution;

export interface ApprovalGateOptions {
  rules?: ApprovalRule[];
  /** Decision when no rule matches. Default 'allow'. */
  defaultDecision?: ApprovalDecision;
  /** Answerer for `ask` decisions. Absence fails closed to deny. */
  sink?: ApprovalSink;
}

export class ApprovalGate {
  private rules: ApprovalRule[];
  private defaultDecision: ApprovalDecision;
  private sink?: ApprovalSink;

  constructor(options: ApprovalGateOptions = {}) {
    this.rules = options.rules ? [...options.rules] : [];
    this.defaultDecision = options.defaultDecision ?? 'allow';
    this.sink = options.sink;
  }

  /** Append a rule (matched after all previously registered rules). */
  register(rule: ApprovalRule): void {
    this.rules.push(rule);
  }

  /** Replace the answerer used for `ask` decisions. */
  setSink(sink?: ApprovalSink): void {
    this.sink = sink;
  }

  listRules(): ApprovalRule[] {
    return [...this.rules];
  }

  /** Build the request object passed to rules and the sink. */
  createRequest(tool: string, args: Record<string, unknown>, scope?: string): ApprovalRequest {
    return {
      id: randomUUID(),
      tool,
      args,
      scope,
      requestedAt: new Date().toISOString(),
    };
  }

  /**
   * Decide whether a tool call may run. Never throws: any failure to obtain a
   * human answer is treated as a denial.
   */
  async evaluate(request: ApprovalRequest): Promise<ApprovalResolution> {
    const matched = this.match(request);
    const decision = matched?.decision ?? this.defaultDecision;
    const reason = matched?.reason;

    if (decision === 'allow') return { decision: 'allow', automatic: true, reason };
    if (decision === 'deny') return { decision: 'deny', automatic: true, reason };

    // decision === 'ask'
    if (!this.sink) {
      return {
        decision: 'deny',
        automatic: false,
        reason: reason ?? 'Approval required but no approver is available',
      };
    }
    try {
      const resolved = await this.sink({ ...request, reason });
      return {
        decision: resolved.decision === 'allow' ? 'allow' : 'deny',
        automatic: false,
        reason: resolved.reason ?? reason,
        decidedBy: resolved.decidedBy,
      };
    } catch (err) {
      return {
        decision: 'deny',
        automatic: false,
        reason: `Approval failed: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  private match(request: ApprovalRequest): ApprovalRule | undefined {
    for (const rule of this.rules) {
      const toolMatches = rule.tool === undefined
        ? true
        : typeof rule.tool === 'function'
          ? rule.tool(request.tool)
          : rule.tool === request.tool;
      if (!toolMatches) continue;
      if (rule.when && !rule.when(request.args)) continue;
      return rule;
    }
    return undefined;
  }
}

export function createApprovalGate(options?: ApprovalGateOptions): ApprovalGate {
  return new ApprovalGate(options);
}

/**
 * Rules that deny the highest-risk operations outright. Intended as a sensible
 * starting policy a deployment can extend; shell and destructive writes should
 * require explicit approval rather than an implicit allow.
 */
export const DANGEROUS_TOOL_RULES: ApprovalRule[] = [
  { tool: 'shell_exec', decision: 'ask', reason: 'Shell execution requires approval' },
  { tool: 'run_command', decision: 'ask', reason: 'Command execution requires approval' },
  { tool: 'write_file', decision: 'ask', reason: 'Writing files requires approval' },
  { tool: 'delete_file', decision: 'deny', reason: 'File deletion is disabled' },
];
