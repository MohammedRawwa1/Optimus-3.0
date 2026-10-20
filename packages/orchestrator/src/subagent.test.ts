import { describe, it, expect } from 'vitest';
import { AgentLoop, type AgentLLMExecutor } from './agent-loop.js';
import { SubagentManager, BUILTIN_SUBAGENTS } from './subagent.js';
import type { LLMRequest, LLMResponse } from './providers.js';

function echoExecutor(): AgentLLMExecutor & { requests: LLMRequest[] } {
  const requests: LLMRequest[] = [];
  return {
    requests,
    async execute(request: LLMRequest): Promise<LLMResponse> {
      requests.push(request);
      const user = [...request.messages].reverse().find((m) => m.role === 'user');
      return { id: 'r', model: request.model, content: `handled: ${user?.content}`, usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 } };
    },
  };
}

describe('SubagentManager', () => {
  it('ships the built-in subagents', () => {
    const loop = new AgentLoop(echoExecutor(), { model: 'm' });
    const manager = new SubagentManager(loop);
    const ids = manager.list().map((s) => s.id).sort();
    expect(ids).toContain('researcher');
    expect(ids).toContain('coder');
    expect(ids).toContain('reviewer');
    expect(ids).toContain('planner');
    expect(manager.list()).toHaveLength(BUILTIN_SUBAGENTS.length);
  });

  it('delegates a task and returns a structured run', async () => {
    const executor = echoExecutor();
    const loop = new AgentLoop(executor, { model: 'default-model' });
    const manager = new SubagentManager(loop);
    const run = await manager.spawn('researcher', 'find the answer');

    expect(run.ok).toBe(true);
    expect(run.output).toBe('handled: find the answer');
    expect(run.specId).toBe('researcher');
    expect(run.steps).toBe(1);
    // The subagent's own system prompt must be used, not a generic one.
    const system = executor.requests[0].messages.find((m) => m.role === 'system');
    expect(system?.content).toContain('Researcher subagent');
    expect(run.model).toBe('default-model');
  });

  it('returns an error run for an unknown subagent', async () => {
    const manager = new SubagentManager(new AgentLoop(echoExecutor(), { model: 'm' }));
    const run = await manager.spawn('nope', 'task');
    expect(run.ok).toBe(false);
    expect(run.error).toContain('Unknown subagent');
  });

  it('registers custom subagents and records run history', async () => {
    const manager = new SubagentManager(new AgentLoop(echoExecutor(), { model: 'm' }), { includeBuiltins: false });
    manager.register({ id: 'custom', name: 'Custom', description: 'd', systemPrompt: 'You are custom.', allowedTools: ['read_file'] });
    expect(manager.list()).toHaveLength(1);

    await manager.spawn('custom', 'task one');
    await manager.spawn('custom', 'task two');
    expect(manager.runHistory('custom')).toHaveLength(2);
    expect(manager.unregister('custom')).toBe(true);
    expect(manager.list()).toHaveLength(0);
  });
});
