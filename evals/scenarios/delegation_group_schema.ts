import { SubagentManager, BUILTIN_SUBAGENTS } from '../../packages/orchestrator/src/subagent.js';
import type { AgentLoop } from '../../packages/orchestrator/src/agent-loop.js';
import type { EvalScenario } from '../harness.js';

/**
 * Failure mode: a delegation to an unknown/malformed subagent throws or returns
 * fabricated output instead of a structured, explicit failure.
 */
export const delegationGroupSchema: EvalScenario = {
  id: 'delegation_group_schema',
  subsystem: 'subagent manager',
  failureMode: 'Delegation to a malformed/unknown subagent throws or fabricates output',
  async run(ctx) {
    // The loop is never used for unknown-spec or schema checks.
    const manager = new SubagentManager({} as unknown as AgentLoop);

    const ids = BUILTIN_SUBAGENTS.map((s) => s.id);
    ctx.equals('builtin subagent ids are unique', new Set(ids).size, ids.length);
    ctx.check(
      'every builtin has a name, system prompt, and positive step budget',
      BUILTIN_SUBAGENTS.every((s) => !!s.name && s.systemPrompt.length > 0 && (s.maxSteps ?? 0) > 0),
    );
    ctx.equals('manager loads the builtins', manager.list().length, BUILTIN_SUBAGENTS.length);

    const custom = manager.register({ name: 'Auditor', description: 'd', systemPrompt: 'you audit' });
    ctx.check('register returns a spec with a generated id', !!custom.id);
    ctx.equals('registered spec is retrievable', manager.get(custom.id)?.name, 'Auditor');
    ctx.equals('unregister removes it', manager.unregister(custom.id), true);

    // Unknown delegation → structured failure, never a throw.
    const run = await manager.spawn('nope', 'do something');
    ctx.equals('unknown delegation is not ok', run.ok, false);
    ctx.equals('unknown delegation stop reason is error', run.stopReason, 'error');
    ctx.check('unknown delegation explains why', (run.error ?? '').includes('Unknown subagent'));

    const empty = new SubagentManager({} as unknown as AgentLoop, { includeBuiltins: false });
    ctx.equals('builtins can be excluded', empty.list().length, 0);
  },
};

export default delegationGroupSchema;
