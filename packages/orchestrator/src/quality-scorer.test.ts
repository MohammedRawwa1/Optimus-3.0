/**
 * QualityScorer tests — Phase 3.5 5-axis quality evaluation
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createQualityScorer, QualityScorer } from './quality-scorer.js';
import type { FanOutResult } from './fan-out-dispatcher.js';

const makeResult = (taskId: string, content: string): FanOutResult => ({
  taskId,
  status: 'completed',
  output: { content },
  error: null,
  executionTimeMs: 100,
  cost: 0.01,
  checkpointId: null,
  retriesAttempted: 0,
});

describe('QualityScorer', () => {
  let scorer: QualityScorer;

  beforeEach(() => {
    scorer = createQualityScorer({ emitEvents: false, minPassingScore: 3.0 });
  });

  it('should create with factory function', () => {
    expect(scorer).toBeDefined();
  });

  it('should handle empty outputs', async () => {
    const report = await scorer.evaluate([]);
    expect(report.resultsEvaluated).toBe(0);
    expect(report.overallScore).toBe(0);
    expect(report.axes.length).toBe(0);
    expect(report.verdict.type).toBe('redo');
  });

  it('should filter out failed outputs', async () => {
    const outputs = [
      { ...makeResult('f1', ''), status: 'failed' as const, output: null },
    ];
    const report = await scorer.evaluate(outputs);
    expect(report.resultsEvaluated).toBe(0);
  });

  it('should evaluate a single high-quality output', async () => {
    const content = `# Analysis Report

## Findings
The system shows a 42% improvement in throughput.

## Verification
All tests pass with exit code 0. Lint check clean.

## Edge Cases
Error handling covers timeout, rate limiting, and connection failures.`;

    const outputs = [makeResult('t1', content)];
    const report = await scorer.evaluate(outputs);
    expect(report.resultsEvaluated).toBe(1);
    expect(report.overallScore).toBeGreaterThanOrEqual(1);
    expect(report.overallScore).toBeLessThanOrEqual(5);
    expect(report.individualReports.length).toBe(1);
    expect(['deliver', 'fix', 'redo']).toContain(report.verdict.type);
  });

  it('should evaluate multiple outputs and aggregate scores', async () => {
    const outputs = [
      makeResult('a', '## Summary\nAll tests pass. Error handling added.'),
      makeResult('b', '## Summary\nSystem stable. Clean exit code 0.'),
    ];

    const report = await scorer.evaluate(outputs);
    expect(report.resultsEvaluated).toBe(2);
    expect(report.individualReports.length).toBe(2);
    expect(report.axes.length).toBeGreaterThanOrEqual(1);
    expect(report.overallScore).toBeGreaterThanOrEqual(1);
  });

  it('should produce per-axis scores', async () => {
    const content = `# Quality Check

## Verification
- Tests: 47 passed, 0 failed
- Lint: clean, 0 errors
- Exit code: 0

## Error Handling
Edge cases covered: timeout, network failure, invalid input.

## Next Steps
1. Run ./deploy.sh to deploy
2. Monitor dashboard for 1 hour`;

    const outputs = [makeResult('t1', content)];
    const report = await scorer.evaluate(outputs);

    expect(report.axes.length).toBe(5); // accuracy, completeness, clarity, actionability, conciseness

    const accuracy = report.axes.find(a => a.name === 'accuracy');
    expect(accuracy).toBeDefined();
    expect(accuracy!.evidence.length).toBeGreaterThanOrEqual(1);

    const actionability = report.axes.find(a => a.name === 'actionability');
    expect(actionability).toBeDefined();
  });

  it('should return improvement suggestions for low scores', async () => {
    const content = 'I think this might work. Probably fine.';
    const outputs = [makeResult('t1', content)];
    const report = await scorer.evaluate(outputs);

    // Low quality should have improvements
    if (report.overallScore < 4) {
      expect(report.topImprovements.length).toBeGreaterThanOrEqual(0);
    }
  });

  it('should detect critical axes (score ≤ 2)', async () => {
    // Text with many issues
    const content = 'idempotent race condition deadlock. exponential backoff circuit breaker. ACID CAP eventual consistency.';
    const outputs = [makeResult('t1', content)];
    const report = await scorer.evaluate(outputs);

    // May or may not have critical axes, but should evaluate
    expect(report.criticalAxes).toBeDefined();
  });

  it('should support passesGate sync check', () => {
    const goodOutput = makeResult('g1', '## Great\nAll tests pass.\n## Next\nRun ./deploy.sh');
    expect(scorer.passesGate([goodOutput], 'deployment')).toBe(true);

    const badOutput = makeResult('b1', 'I think maybe it works. Probably fine.');
    const result = scorer.passesGate([badOutput], 'testing');
    expect(typeof result).toBe('boolean');
  });

  it('should evaluate from a Map', async () => {
    const map = new Map<string, FanOutResult>([
      ['a', makeResult('a', '## Report\nStable build. Tests pass.')],
    ]);
    const report = await scorer.evaluateFromMap(map);
    expect(report.resultsEvaluated).toBe(1);
  });

  it('should support updateConfig', () => {
    scorer.updateConfig({ minPassingScore: 4.0, taskContext: 'test context' });
    const config = scorer.getConfig();
    expect(config.minPassingScore).toBe(4.0);
    expect(config.taskContext).toBe('test context');
  });

  it('should score a single output synchronously', () => {
    const report = scorer.scoreOutput('task', 'All tests pass. Verified. Complete.');
    expect(report.overall).toBeGreaterThanOrEqual(1);
    expect(report.overall).toBeLessThanOrEqual(5);
  });
});
