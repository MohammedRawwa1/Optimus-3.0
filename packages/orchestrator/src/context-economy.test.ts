import { describe, it, expect } from 'vitest';
import { ContextBudget, TokenMeter, estimateTextTokens } from './context-budget.js';
import { pruneToolResults, microCompact } from './compaction.js';
import { WorkspaceChangeTracker, createWorkspaceChangeTracker } from './workspace-changes.js';
import { AgentLoop, type AgentLLMExecutor, type AgentToolProvider } from './agent-loop.js';
import type { LLMMessage, LLMResponse } from './providers.js';
import { SessionLog } from './session-log.js';

function response(content: string, toolCalls?: LLMResponse['toolCalls']): LLMResponse {
  return { id: 'r', model: 'm', content, toolCalls };
}

function scriptedExecutor(responses: LLMResponse[]): AgentLLMExecutor {
  let i = 0;
  return { async execute() { return responses[Math.min(i++, responses.length - 1)]; } };
}

// ---------------------------------------------------------------------------
// ContextBudget
// ---------------------------------------------------------------------------

describe('ContextBudget', () => {
  it('always includes pinned content and orders references by priority', () => {
    const budget = new ContextBudget({ maxTokens: 1000 });
    budget.pin('Identity', 'You are Optimus.');
    budget.add({ id: 'low', title: 'Low', content: 'low priority', priority: 1 });
    budget.add({ id: 'high', title: 'High', content: 'high priority', priority: 10 });

    const assembly = budget.assemble();
    expect(assembly.text).toContain('You are Optimus.');
    expect(assembly.included).toEqual(['high', 'low']);
    expect(assembly.text.indexOf('high priority')).toBeLessThan(assembly.text.indexOf('low priority'));
  });

  it('drops the lowest-priority references when the budget is tight', () => {
    const budget = new ContextBudget({ maxTokens: 30 });
    budget.add({ id: 'keep', title: 'Keep', content: 'k'.repeat(80), priority: 5 });
    budget.add({ id: 'drop', title: 'Drop', content: 'd'.repeat(80), priority: 1 });

    const assembly = budget.assemble();
    expect(assembly.included).toEqual(['keep']);
    expect(assembly.dropped).toEqual(['drop']);
    expect(assembly.text).not.toContain('d'.repeat(80));
  });

  it('exposes a fingerprint that is stable until content changes', () => {
    const budget = new ContextBudget();
    budget.pin('Facts', 'redis on top of caching');
    const first = budget.assemble();
    expect(budget.isStable()).toBe(true);

    budget.add({ id: 'r', title: 'Ref', content: 'new reference' });
    const second = budget.assemble();
    expect(second.fingerprint).not.toBe(first.fingerprint);
  });

  it('unpin and remove change the assembly', () => {
    const budget = new ContextBudget();
    budget.pin('A', 'pinned', 'a');
    expect(budget.unpin('a')).toBe(true);
    expect(budget.unpin('a')).toBe(false);
    budget.add({ id: 'x', title: 'X', content: 'x' });
    expect(budget.remove('x')).toBe(true);
    expect(budget.references()).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// TokenMeter
// ---------------------------------------------------------------------------

describe('TokenMeter', () => {
  it('accumulates usage per turn and reports against a budget', () => {
    const meter = new TokenMeter(1000);
    meter.record({ promptTokens: 100, completionTokens: 50 });
    meter.record({ promptTokens: 200, completionTokens: 100 });
    meter.addCategory('tools', 300);

    const report = meter.report();
    expect(report.promptTokens).toBe(300);
    expect(report.completionTokens).toBe(150);
    expect(report.totalTokens).toBe(450);
    expect(report.turns).toBe(2);
    expect(report.remaining).toBe(550);
    expect(report.overBudget).toBe(false);
    expect(report.byCategory.tools).toBe(300);
  });

  it('flags over-budget and can reset', () => {
    const meter = new TokenMeter(10);
    meter.record({ totalTokens: 100 });
    expect(meter.isOverBudget()).toBe(true);
    expect(meter.report().overBudget).toBe(true);
    meter.reset();
    expect(meter.report().totalTokens).toBe(0);
  });

  it('estimates text tokens deterministically', () => {
    expect(estimateTextTokens('')).toBe(0);
    expect(estimateTextTokens('abcd')).toBe(1);
    expect(estimateTextTokens('a'.repeat(9))).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// pruneToolResults
// ---------------------------------------------------------------------------

describe('pruneToolResults', () => {
  it('dedupes repeated tool outputs outside the protected recent window', () => {
    const messages: LLMMessage[] = [
      { role: 'user', content: 'go' },
      { role: 'tool', content: 'SAME BODY', toolCallId: 'a', name: 'read_file' },
      { role: 'tool', content: 'SAME BODY', toolCallId: 'b', name: 'read_file' },
      { role: 'tool', content: 'distinct tail', toolCallId: 'c', name: 'read_file' },
    ];
    const result = pruneToolResults(messages, { keepRecentToolResults: 1 });
    expect(result.deduped).toBe(1);
    expect(result.messages[2].content).toContain('duplicate of tool result');
    expect(result.messages[3].content).toBe('distinct tail');
  });

  it('elides oversized older tool results and keeps the most recent verbatim', () => {
    const big = 'x'.repeat(5000);
    const messages: LLMMessage[] = [
      { role: 'tool', content: big, toolCallId: 'a', name: 'read_file' },
      { role: 'tool', content: big, toolCallId: 'b', name: 'read_file' },
    ];
    const result = pruneToolResults(messages, { keepRecentToolResults: 1 });
    // Older one is elided (or deduped); the most recent stays full.
    expect(result.messages[1].content).toBe(big);
    expect(result.messages[0].content.length).toBeLessThan(big.length);
    expect(result.savedTokens).toBeGreaterThan(0);
  });

  it('is a no-op when nothing is oversized or repeated', () => {
    const messages: LLMMessage[] = [{ role: 'tool', content: 'small', toolCallId: 'a', name: 'x' }];
    const result = pruneToolResults(messages);
    expect(result.elided).toBe(0);
    expect(result.deduped).toBe(0);
    expect(result.messages[0].content).toBe('small');
  });
});

// ---------------------------------------------------------------------------
// WorkspaceChangeTracker
// ---------------------------------------------------------------------------

describe('WorkspaceChangeTracker', () => {
  it('distinguishes created from modified and ignores reads', () => {
    const tracker = createWorkspaceChangeTracker();
    tracker.record('write_file', { path: 'src/a.ts' }, true);
    tracker.record('write_file', { path: 'src/a.ts' }, true);
    tracker.record('write_file', { path: 'src/b.ts' }, true);
    tracker.record('read_file', { path: 'src/c.ts' }, true);

    const summary = tracker.summary();
    expect(summary.created).toContain('src/a.ts');
    expect(summary.modified).toContain('src/a.ts');
    expect(summary.created).toContain('src/b.ts');
    expect(summary.reads).toContain('src/c.ts');
    expect(summary.files).toEqual(['src/a.ts', 'src/b.ts']);
    expect(summary.text).toContain('2 files changed');
  });

  it('records deletes and ignores failed mutations', () => {
    const tracker = new WorkspaceChangeTracker();
    tracker.record('delete_file', { path: 'gone.txt' }, true);
    tracker.record('write_file', { path: 'nope.txt' }, false);
    const summary = tracker.summary();
    expect(summary.deleted).toEqual(['gone.txt']);
    expect(summary.files).not.toContain('nope.txt');
  });

  it('returns undefined for tools that do not touch files', () => {
    const tracker = new WorkspaceChangeTracker();
    expect(tracker.record('echo', { message: 'hi' }, true)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Agent-loop integration
// ---------------------------------------------------------------------------

describe('agent loop → context economy', () => {
  it('prunes duplicates and records workspace changes + session facts', async () => {
    const log = new SessionLog({ inMemory: true });
    await log.initialize();

    const calls: string[] = [];
    const provider: AgentToolProvider = {
      listTools: () => [{ name: 'write_file', description: 'write', inputSchema: { type: 'object' } }],
      callTool: async (name, args) => {
        calls.push(name);
        return { path: args.path, bytesWritten: 3 };
      },
    };

    const tracker = new WorkspaceChangeTracker();
    const meter = new TokenMeter();

    const loop = new AgentLoop(scriptedExecutor([
      response('writing', [{ id: 'c1', type: 'function', function: { name: 'write_file', arguments: '{"path":"out.txt"}' } }]),
      response('done'),
    ]), { model: 'test', tools: provider, sessionLog: log, sessionId: 'ctx', changes: tracker, tokenMeter: meter });

    const result = await loop.run('write a file');
    expect(result.stopReason).toBe('completed');
    expect(calls).toEqual(['write_file']);

    const summary = tracker.summary();
    expect(summary.created).toContain('out.txt');

    const events = await log.events('ctx', { limit: 100 });
    const changed = events.find((e) => e.type === 'workspace:changed');
    expect(changed?.data.files).toEqual(['out.txt']);
  });

  it('keeps microCompact working alongside the pruner', () => {
    const messages: LLMMessage[] = [
      { role: 'tool', content: 'y'.repeat(3000), toolCallId: 'a', name: 'read' },
      { role: 'tool', content: 'small tail', toolCallId: 'b', name: 'read' },
    ];
    const result = microCompact(messages, { keepRecentToolResults: 1 });
    expect(result.messages[0].content).toContain('elided');
    expect(result.messages[1].content).toBe('small tail');
  });
});
