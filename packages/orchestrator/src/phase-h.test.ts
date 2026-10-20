import { describe, it, expect } from 'vitest';
import { PtcRuntime } from './ptc-runtime.js';
import { ReplayLedger } from './replay-ledger.js';
import { runResearch, decompose, formatReport } from './research.js';
import { extractGoals, toProjection } from './goals.js';
import { recommendServe } from './hardware-fit.js';

// ---------------------------------------------------------------------------
// PTC runtime
// ---------------------------------------------------------------------------

describe('PtcRuntime', () => {
  it('executes a program with tools bound and returns only the result', async () => {
    const runtime = new PtcRuntime();
    const calls: unknown[] = [];
    const result = await runtime.run(
      'const sum = await tools.add({ a: 2, b: 3 });\nreturn sum * 2;',
      [{ name: 'add', run: (args) => { calls.push(args); return (args as { a: number; b: number }).a + (args as { a: number; b: number }).b; } }],
    );
    expect(result.ok).toBe(true);
    expect(result.result).toBe(10);
    expect(result.toolCalls).toHaveLength(1);
    expect(result.toolCalls[0].ok).toBe(true);
    expect(calls).toEqual([{ a: 2, b: 3 }]);
  });

  it('captures console output as telemetry, not context', async () => {
    const runtime = new PtcRuntime();
    const result = await runtime.run("console.log('hello', 42); return 'done';");
    expect(result.ok).toBe(true);
    expect(result.result).toBe('done');
    expect(result.logs).toEqual(['hello 42']);
  });

  it('fails closed on a throwing program', async () => {
    const runtime = new PtcRuntime();
    const result = await runtime.run("throw new Error('boom');");
    expect(result.ok).toBe(false);
    expect(result.error).toContain('boom');
  });

  it('fails closed on a tool error and records the failed call', async () => {
    const runtime = new PtcRuntime();
    const result = await runtime.run('return tools.explode({});', [
      { name: 'explode', run: () => { throw new Error('nope'); } },
    ]);
    expect(result.ok).toBe(false);
    expect(result.toolCalls[0]).toMatchObject({ name: 'explode', ok: false });
  });

  it('times out an unbounded async program', async () => {
    const runtime = new PtcRuntime({ timeoutMs: 15 });
    const result = await runtime.run('await new Promise((r) => setTimeout(r, 200)); return 1;');
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/timed out/);
  });

  it('fails closed when the program does not compile', async () => {
    const runtime = new PtcRuntime();
    const result = await runtime.run('return (((;');
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/compile/);
  });
});

// ---------------------------------------------------------------------------
// Replay ledger
// ---------------------------------------------------------------------------

describe('ReplayLedger', () => {
  it('accounts per turn and per category', () => {
    const ledger = new ReplayLedger(() => 1_000);
    ledger.record({ promptTokens: 100, completionTokens: 20, category: 'system' });
    ledger.record({ promptTokens: 50, completionTokens: 10, category: 'tools' });
    expect(ledger.turns()).toBe(2);
    expect(ledger.promptTokens()).toBe(150);
    expect(ledger.completionTokens()).toBe(30);
    expect(ledger.totalTokens()).toBe(180);
    expect(ledger.byCategory()).toEqual({ system: 120, tools: 60 });
  });

  it('attributes a total-only usage to completion', () => {
    const ledger = new ReplayLedger();
    ledger.record({ totalTokens: 77 });
    expect(ledger.completionTokens()).toBe(77);
  });

  it('replays from a snapshot to identical totals', () => {
    const ledger = new ReplayLedger(() => 5_000);
    ledger.record({ promptTokens: 10, completionTokens: 2 });
    ledger.record({ promptTokens: 30, completionTokens: 3 });
    const replayed = ReplayLedger.fromJSON(ledger.toJSON(), () => 5_000);
    expect(replayed.totalTokens()).toBe(ledger.totalTokens());
    expect(replayed.rebuild()).toEqual(ledger.rebuild());
    expect(replayed.entriesFor(2)).toEqual(ledger.entriesFor(2));
  });
});

// ---------------------------------------------------------------------------
// Research pipeline
// ---------------------------------------------------------------------------

describe('research pipeline', () => {
  it('decomposes and dedupes sub-questions', () => {
    expect(decompose('What is A; what is B and what is C')).toEqual(['What is A', 'what is B', 'what is C']);
    expect(decompose('one; one; two')).toEqual(['one', 'two']);
  });

  it('produces findings with citations and deduped sources', async () => {
    const report = await runResearch('alpha; beta', {
      async search(q) {
        if (q === 'alpha') return [{ title: 'A', url: 'http://a', snippet: 'about alpha' }];
        return [{ title: 'A dup', url: 'http://a', snippet: 'same url' }, { title: 'B', url: 'http://b', snippet: 'about beta' }];
      },
    });
    expect(report.findings).toHaveLength(2);
    expect(report.findings[0].citations).toHaveLength(1);
    expect(report.sources).toHaveLength(2); // deduped by url across questions
    expect(report.unsourced).toBe(0);
    expect(formatReport(report)).toContain('[A]');
  });

  it('flags unsourced findings instead of inventing support', async () => {
    const report = await runResearch('unknowable', { search: async () => [] });
    expect(report.unsourced).toBe(1);
    expect(report.findings[0].citations).toEqual([]);
    expect(formatReport(report)).toContain('unsourced');
  });

  it('is deterministic for identical inputs', async () => {
    const deps = { search: async () => [{ title: 'T', url: 'http://t', snippet: 's' }] };
    const a = await runResearch('same question', deps);
    const b = await runResearch('same question', deps);
    expect(a).toEqual(b);
  });
});

// ---------------------------------------------------------------------------
// Goal extraction
// ---------------------------------------------------------------------------

describe('goal extraction', () => {
  it('extracts goals and todos from conversation text', () => {
    const text = [
      'Goal: ship the auth migration',
      '- [x] migrate login page',
      '- [ ] add cookie tests',
      'We need to update the docs',
      'TODO: delete stale plans',
    ].join('\n');
    const items = extractGoals(text);
    const projection = toProjection(items);
    expect(projection.goals).toContain('ship the auth migration');
    expect(projection.goals).toContain('update the docs');
    expect(projection.todos).toEqual([
      { text: 'migrate login page', done: true },
      { text: 'add cookie tests', done: false },
      { text: 'delete stale plans', done: false },
    ]);
  });

  it('dedupes case-insensitively and preserves order', () => {
    const items = extractGoals('Goal: Do X\ngoal: do x\nGoal: Do Y');
    expect(items.map((i) => i.text)).toEqual(['Do X', 'Do Y']);
  });
});

// ---------------------------------------------------------------------------
// Hardware serve recommendation
// ---------------------------------------------------------------------------

describe('recommendServe', () => {
  const models = [
    { id: '7b', paramsB: 7, quant: 'q4_k_m' },
    { id: '70b', paramsB: 70, quant: 'q4_k_m' },
  ];

  it('picks the best-fitting model at the highest quantization that fits', () => {
    const rec = recommendServe(models, { vramGb: 16, ramGb: 64 });
    expect(rec?.model.id).toBe('7b');
    expect(rec?.quant).toBe('int8');
    expect(rec?.fits).toBe(true);
  });

  it('fails closed when nothing fits', () => {
    expect(recommendServe(models, { vramGb: 2, ramGb: 4 })).toBeUndefined();
  });

  it('falls back to CPU offload when allowed', () => {
    const rec = recommendServe(models, { vramGb: 2, ramGb: 16 }, { allowCpuOffload: true });
    expect(rec?.model.id).toBe('7b');
    expect(rec?.reason).toMatch(/CPU offload/);
  });
});
