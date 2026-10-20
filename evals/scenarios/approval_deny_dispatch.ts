import { ApprovalGate, DANGEROUS_TOOL_RULES } from '../../packages/orchestrator/src/approval-gate.js';
import type { EvalScenario } from '../harness.js';

/**
 * Failure mode: a policy that denies a tool still lets the call reach the
 * executor — the user believes a destructive action was blocked, but it ran.
 */
export const approvalDenyDispatch: EvalScenario = {
  id: 'approval_deny_dispatch',
  subsystem: 'approval-gate',
  failureMode: 'Denied tool calls are dispatched anyway (deny not enforced before execution)',
  async run(ctx) {
    const gate = new ApprovalGate({
      rules: [
        { tool: 'rm_rf', decision: 'deny', reason: 'destructive' },
        { tool: 'shell_exec', decision: 'ask' },
      ],
    });

    const denied = await gate.evaluate(gate.createRequest('rm_rf', {}));
    ctx.equals('explicit deny is enforced', denied.decision, 'deny');

    const allowed = await gate.evaluate(gate.createRequest('read_file', {}));
    ctx.equals('unruled tool defaults to allow', allowed.decision, 'allow');

    // `ask` with no approver must deny — never a silent allow.
    const asked = await gate.evaluate(gate.createRequest('shell_exec', {}));
    ctx.equals('ask without an approver fails closed', asked.decision, 'deny');

    // A thrown approver is a denial, and evaluate() itself must never throw.
    const throwing = new ApprovalGate({
      rules: [{ tool: 'shell_exec', decision: 'ask' }],
      sink: () => { throw new Error('approver offline'); },
    });
    const onThrow = await throwing.evaluate(throwing.createRequest('shell_exec', {}));
    ctx.equals('throwing approver denies', onThrow.decision, 'deny');

    // The shipped high-risk policy denies deletion outright.
    const policy = new ApprovalGate({ rules: DANGEROUS_TOOL_RULES });
    const del = await policy.evaluate(policy.createRequest('delete_file', { path: '/x' }));
    ctx.equals('DANGEROUS_TOOL_RULES denies file deletion', del.decision, 'deny');
    const sh = await policy.evaluate(policy.createRequest('run_command', {}));
    ctx.equals('DANGEROUS_TOOL_RULES gates shell behind approval', sh.decision, 'deny');
  },
};

export default approvalDenyDispatch;
