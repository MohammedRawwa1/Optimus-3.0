import { describe, it, expect } from 'vitest';
import {
  createAgent,
  createRuntime,
  type LLMExecutor,
  type LLMRequest,
  type LLMResponse,
} from '@optimus/agent-design';
import {
  ApprovalGate,
  ExtensionManager,
  ReplayLedger,
  createReplayLedger,
  type Extension,
} from '@optimus/orchestrator';

const FAKE_USAGE = { promptTokens: 10, completionTokens: 5, totalTokens: 15 };

function makeAgent() {
  return createAgent({
    name: 'ledger-test',
    version: '0.1.0',
    author: 'test',
    description: 'ReplayLedger wiring test',
    role: 'test',
    languages: ['en'],
    capabilities: ['testing'],
    createdAt: new Date().toISOString(),
    supportedModels: ['gpt-4o'],
  })
    .withSystemPrompt({
      version: '1.0.0',
      label: 'test',
      template: 'You are a test agent.',
      objectives: ['respond'],
      reasoningRules: ['be terse'],
      codingStandards: [],
      responseFormatting: [],
      limitations: [],
      safetyRules: [],
      ethicalConstraints: [],
      executionPolicies: [],
    })
    .withModelRouter({
      strategy: 'cost-optimized',
      models: {
        reasoning: [{ modelId: 'gpt-4o', provider: 'openai', priority: 1, capabilities: ['reasoning'] }],
        coding: [],
        vision: [],
        creative: [],
        fast: [],
        local: [],
        fallback: [],
      },
    })
    .build();
}

function makeExecutor(calls: LLMRequest[]): LLMExecutor {
  const respond = (): LLMResponse => ({ id: 'x', model: 'fake-model', content: 'ok', usage: { ...FAKE_USAGE } });
  return {
    async execute(req) {
      calls.push(req);
      return respond();
    },
    async *executeStream(req) {
      calls.push(req);
      yield 'ok';
      return respond();
    },
  };
}

describe('AgentRuntime → ReplayLedger wiring', () => {
  it('records per-turn usage into a replayable ledger (execute)', async () => {
    const calls: LLMRequest[] = [];
    const ledger = createReplayLedger();
    const runtime = createRuntime(makeAgent(), makeExecutor(calls), {
      // Same mapping the API wires: model becomes the ledger category.
      usageSink: (usage) => ledger.record({ ...usage, category: usage.model }),
    });

    const res = await runtime.execute({ message: 'hello', sessionId: 's1' });

    expect(res.success).toBe(true);
    expect(calls.length).toBeGreaterThanOrEqual(1);
    expect(ledger.turns()).toBe(calls.length);
    // Every call billed the exact fake usage — reconstructable and costable.
    expect(ledger.totalTokens()).toBe(FAKE_USAGE.totalTokens * calls.length);
    expect(ledger.promptTokens()).toBe(FAKE_USAGE.promptTokens * calls.length);
    expect(ledger.completionTokens()).toBe(FAKE_USAGE.completionTokens * calls.length);
    // The ledger is categorised by the selected model, and can be rebuilt.
    expect(ledger.byCategory()).toEqual({ 'gpt-4o': FAKE_USAGE.totalTokens * calls.length });
    expect(ledger.rebuild().length).toBeGreaterThan(0);
    // A serialised ledger rebuilds to exactly the same totals.
    const restored = ReplayLedger.fromJSON(ledger.toJSON());
    expect(restored.totalTokens()).toBe(ledger.totalTokens());
    expect(restored.turns()).toBe(ledger.turns());
  });

  it('records usage on the streaming path too', async () => {
    const calls: LLMRequest[] = [];
    const ledger = createReplayLedger();
    const runtime = createRuntime(makeAgent(), makeExecutor(calls), {
      usageSink: (usage) => ledger.record({ ...usage, category: usage.model }),
    });

    const gen = runtime.executeStream({ message: 'hi', sessionId: 's2' });
    let result = await gen.next();
    while (!result.done) result = await gen.next();

    expect(result.value.success).toBe(true);
    expect(ledger.completionTokens()).toBe(FAKE_USAGE.completionTokens);
  });

  it('a broken usage sink never fails a run', async () => {
    const runtime = createRuntime(makeAgent(), makeExecutor([]), {
      usageSink: () => {
        throw new Error('sink boom');
      },
    });

    const res = await runtime.execute({ message: 'still works' });
    expect(res.success).toBe(true);
  });
});

describe('API self-modification wiring is fail-closed', () => {
  // Mirrors state.ts: a permissive gate plus an explicit `ask` rule, with no
  // approver available, must deny — the agent cannot silently rewrite itself.
  it('denies a mount even when the gate default is allow', async () => {
    const gate = new ApprovalGate({ defaultDecision: 'allow', rules: [{ tool: 'mount_extension', decision: 'ask' }] });
    const manager = new ExtensionManager(gate);
    const extension: Extension = { id: 'any', mount() {}, unmount() {} };

    const outcome = await manager.mount(extension);

    expect(outcome.ok).toBe(false);
    expect(manager.list()).toEqual([]);
  });
});
