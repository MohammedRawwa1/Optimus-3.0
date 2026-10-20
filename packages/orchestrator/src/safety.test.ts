import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EmergencyStop, createEmergencyStop } from './estop.js';
import { ApprovalGate, createApprovalGate, DANGEROUS_TOOL_RULES } from './approval-gate.js';
import { ToolOutputSpill, createToolOutputSpill } from './tool-output.js';
import { AgentLoop, type AgentLLMExecutor, type AgentToolProvider } from './agent-loop.js';
import type { LLMRequest, LLMResponse } from './providers.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function response(content: string, toolCalls?: LLMResponse['toolCalls']): LLMResponse {
  return { id: 'r', model: 'm', content, toolCalls };
}

function toolCall(name: string, args: Record<string, unknown>, id = 'c1') {
  return { id, type: 'function' as const, function: { name, arguments: JSON.stringify(args) } };
}

function scriptedExecutor(responses: LLMResponse[]): AgentLLMExecutor & { requests: LLMRequest[] } {
  const requests: LLMRequest[] = [];
  let i = 0;
  return {
    requests,
    async execute(req) { requests.push(req); return responses[Math.min(i++, responses.length - 1)]; },
  };
}

function echoProvider(): AgentToolProvider {
  return {
    listTools: () => [{ name: 'write_file', description: 'write', inputSchema: { type: 'object' } }],
    callTool: async (name, args) => ({ tool: name, args }),
  };
}

// ---------------------------------------------------------------------------
// EmergencyStop
// ---------------------------------------------------------------------------

describe('EmergencyStop', () => {
  it('trips and resets a global scope', () => {
    const estop = createEmergencyStop();
    expect(estop.isStopped()).toBe(false);
    estop.trip('*', 'maintenance');
    expect(estop.isStopped()).toBe(true);
    expect(estop.getState().reason).toBe('maintenance');
    estop.reset('*');
    expect(estop.isStopped()).toBe(false);
  });

  it('scopes a stop so unrelated work keeps running', () => {
    const estop = new EmergencyStop();
    estop.trip('tenant-a', 'runaway');
    expect(estop.isStopped('tenant-a')).toBe(true);
    expect(estop.isStopped('tenant-b')).toBe(false);
    // A tenant stop is not a global stop; only a '*' trip halts the global scope.
    expect(estop.isStopped('*')).toBe(false);
    estop.trip('*', 'all stop');
    expect(estop.isStopped('tenant-b')).toBe(true); // global stop halts every scope
  });
});

// ---------------------------------------------------------------------------
// ApprovalGate
// ---------------------------------------------------------------------------

describe('ApprovalGate', () => {
  it('allows by default and matches rules in order', async () => {
    const gate = createApprovalGate();
    const decision = await gate.evaluate(gate.createRequest('read_file', {}));
    expect(decision.decision).toBe('allow');
    expect(decision.automatic).toBe(true);
  });

  it('applies a deny rule with an argument predicate', async () => {
    const gate = createApprovalGate({
      rules: [{ tool: 'write_file', when: (args) => String(args.path).includes('..'), decision: 'deny', reason: 'path traversal' }],
    });
    const blocked = await gate.evaluate(gate.createRequest('write_file', { path: '../etc/passwd' }));
    const allowed = await gate.evaluate(gate.createRequest('write_file', { path: 'src/a.ts' }));
    expect(blocked.decision).toBe('deny');
    expect(blocked.reason).toBe('path traversal');
    expect(allowed.decision).toBe('allow');
  });

  it('fails closed when an ask has no approver', async () => {
    const gate = createApprovalGate({ rules: [{ tool: 'shell_exec', decision: 'ask' }] });
    const decision = await gate.evaluate(gate.createRequest('shell_exec', {}));
    expect(decision.decision).toBe('deny');
  });

  it('consults the sink for ask decisions', async () => {
    const gate = createApprovalGate({
      rules: [{ tool: 'shell_exec', decision: 'ask' }],
      sink: async () => ({ decision: 'allow', decidedBy: 'alice' }),
    });
    const decision = await gate.evaluate(gate.createRequest('shell_exec', { cmd: 'ls' }));
    expect(decision.decision).toBe('allow');
    expect(decision.decidedBy).toBe('alice');
  });

  it('treats a throwing sink as a denial', async () => {
    const gate = createApprovalGate({
      rules: [{ tool: 'shell_exec', decision: 'ask' }],
      sink: async () => { throw new Error('ui offline'); },
    });
    const decision = await gate.evaluate(gate.createRequest('shell_exec', {}));
    expect(decision.decision).toBe('deny');
    expect(decision.reason).toContain('ui offline');
  });

  it('ships a dangerous-tool default policy that denies deletion', async () => {
    const gate = createApprovalGate({ rules: DANGEROUS_TOOL_RULES });
    const decision = await gate.evaluate(gate.createRequest('delete_file', { path: 'x' }));
    expect(decision.decision).toBe('deny');
  });
});

// ---------------------------------------------------------------------------
// ToolOutputSpill
// ---------------------------------------------------------------------------

describe('ToolOutputSpill', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'optimus-spill-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('passes small outputs through untouched', async () => {
    const spill = new ToolOutputSpill({ directory: dir, maxInlineChars: 100 });
    const result = await spill.capture('read_file', 'short');
    expect(result.spilled).toBe(false);
    expect(result.output).toBe('short');
    expect(result.ref).toBeUndefined();
  });

  it('spills large outputs and keeps them retrievable', async () => {
    const spill = new ToolOutputSpill({ directory: dir, maxInlineChars: 50 });
    const payload = 'x'.repeat(5000);
    const result = await spill.capture('read_file', payload);

    expect(result.spilled).toBe(true);
    expect(result.ref).toBeDefined();
    expect(result.output.length).toBeLessThan(payload.length);
    expect(result.output).toContain(result.ref!);
    await expect(spill.retrieve(result.ref!)).resolves.toBe(payload);
  });

  it('rejects malformed spill references', async () => {
    const spill = new ToolOutputSpill({ directory: dir });
    await expect(spill.retrieve('../escape')).rejects.toThrow(/Invalid spill reference/);
  });

  it('lists and prunes spilled payloads by size', async () => {
    const spill = new ToolOutputSpill({ directory: dir, maxInlineChars: 10, maxBytes: 1 });
    await spill.capture('a', 'a'.repeat(2000));
    await spill.capture('b', 'b'.repeat(2000));
    expect((await spill.list()).length).toBe(2);

    const freed = await spill.prune();
    expect(freed).toBeGreaterThan(0);
    expect((await spill.list()).length).toBeLessThan(2);
  });
});

// ---------------------------------------------------------------------------
// AgentLoop integration
// ---------------------------------------------------------------------------

describe('AgentLoop safety integration', () => {
  it('aborts before the first turn when the estop is tripped', async () => {
    const executor = scriptedExecutor([response('never')]);
    const estop = new EmergencyStop();
    estop.trip('*', 'shutdown');
    const loop = new AgentLoop(executor, { model: 'm', estop });

    const result = await loop.run('go');
    expect(result.stopReason).toBe('aborted');
    expect(executor.requests).toHaveLength(0);
  });

  it('aborts for a scoped stop only', async () => {
    const executor = scriptedExecutor([response('done')]);
    const estop = new EmergencyStop();
    estop.trip('tenant-a');
    const loop = new AgentLoop(executor, { model: 'm', estop, scope: 'tenant-b' });
    const result = await loop.run('go');
    expect(result.stopReason).toBe('completed');
  });

  it('turns a denied tool call into an observation instead of an execution', async () => {
    const executor = scriptedExecutor([
      response('', [toolCall('write_file', { path: 'secret' })]),
      response('open the file another way'),
    ]);
    const gate = createApprovalGate({ rules: [{ tool: 'write_file', decision: 'deny', reason: 'read-only' }] });
    const loop = new AgentLoop(executor, { model: 'm', tools: echoProvider(), approval: gate });

    const result = await loop.run('write it');
    expect(result.executions[0].ok).toBe(false);
    expect(result.executions[0].output).toContain('denied');
    expect(result.output).toBe('open the file another way');
  });

  it('spills a large tool observation before it reaches the model', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'optimus-spill-loop-'));
    try {
      const bigProvider: AgentToolProvider = {
        listTools: () => [{ name: 'read_file', description: 'read', inputSchema: { type: 'object' } }],
        callTool: async () => 'x'.repeat(8000),
      };
      const executor = scriptedExecutor([
        response('', [toolCall('read_file', { path: 'big.txt' })]),
        response('summarised'),
      ]);
      const spill = createToolOutputSpill({ directory: dir, maxInlineChars: 100 });
      const loop = new AgentLoop(executor, { model: 'm', tools: bigProvider, spill });

      const result = await loop.run('read the file');
      expect(result.executions[0].output).toContain('spill reference');
      // The next model request carries the bounded preview, not the full 8k.
      const secondRequest = executor.requests[1];
      const toolMessage = secondRequest.messages.find((m) => m.role === 'tool');
      expect(toolMessage!.content.length).toBeLessThan(400);

      const ref = result.executions[0].output.match(/"([^"]+)"/)?.[1];
      await expect(spill.retrieve(ref!)).resolves.toHaveLength(8000);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
