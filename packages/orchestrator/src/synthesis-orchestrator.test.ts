/**
 * SynthesisOrchestrator tests — Phase 3.5 Full Pipeline with QualityScorer + OutputAssembler
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createSynthesisOrchestrator, SynthesisOrchestrator } from './synthesis-orchestrator.js';
import { createResultAggregator, ResultAggregator } from './result-aggregator.js';
import { createFactChecker, FactChecker } from './fact-checker.js';
import { createQualityScorer, QualityScorer } from './quality-scorer.js';
import { createOutputAssembler, OutputAssembler } from './output-assembler.js';
import type { FanOutResult } from './fan-out-dispatcher.js';

// Test helpers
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

describe('SynthesisOrchestrator', () => {
  let orchestrator: SynthesisOrchestrator;
  let resultAggregator: ResultAggregator;
  let factChecker: FactChecker;
  let qualityScorer: QualityScorer;
  let outputAssembler: OutputAssembler;

  beforeEach(() => {
    resultAggregator = createResultAggregator({
      emitEvents: false,
      similarityThreshold: 0.8,
      preserveIndividualResults: true,
    });
    factChecker = createFactChecker({
      emitEvents: false,
      useLLMExtraction: false,
      minClaimLength: 5,
      enableCrossReference: true,
    });
    qualityScorer = createQualityScorer({ emitEvents: false, minPassingScore: 3.0 });
    outputAssembler = createOutputAssembler({ emitEvents: false });

    orchestrator = createSynthesisOrchestrator(
      resultAggregator,
      factChecker,
      { emitEvents: false, enableQualityScoring: true, enableOutputAssembly: true },
      qualityScorer,
      outputAssembler
    );
  });

  it('should create with factory function', () => {
    expect(orchestrator).toBeDefined();
    expect(orchestrator.getResultAggregator()).toBe(resultAggregator);
    expect(orchestrator.getFactChecker()).toBe(factChecker);
    expect(orchestrator.getQualityScorer()).toBe(qualityScorer);
    expect(orchestrator.getOutputAssembler()).toBe(outputAssembler);
  });

  it('should handle empty inputs', async () => {
    const result = await orchestrator.orchestrate([]);
    expect(result.totalInputs).toBe(0);
    expect(result.aggregatedOutput).toBeDefined();
    expect(result.aggregationSummary.totalInputs).toBe(0);
    expect(result.factCheckReport).toBeUndefined();
    expect(result.qualityReport).toBeUndefined();
    expect(result.assembledDocument).toBeUndefined();
    expect(result.verificationScore).toBe(0);
    expect(result.qualityScore).toBe(0);
    expect(result.duplicatesRemoved).toBe(0);
    expect(result.processingTimeMs).toBeGreaterThanOrEqual(0);
  });

  it('should return identity for single input with full pipeline', async () => {
    const outputs = [makeResult('single-1',
      '# Analysis\nAll tests pass with exit code 0.\n## Next Steps\nRun ./deploy.sh')];
    const result = await orchestrator.orchestrate(outputs);
    expect(result.totalInputs).toBe(1);
    expect(result.duplicatesRemoved).toBe(0);
    expect(result.factCheckReport).toBeDefined();
    expect(result.qualityReport).toBeDefined();
    expect(result.qualityReport!.resultsEvaluated).toBe(1);
    expect(result.assembledDocument).toBeDefined();
    expect(result.renderedOutput).toBeDefined();
    expect(result.renderedOutput).toContain('# Analysis');
    expect(result.qualityScore).toBeGreaterThanOrEqual(0);
    expect(result.verificationScore).toBeGreaterThan(0);
  });

  it('should deduplicate and run full pipeline', async () => {
    const outputs = [
      makeResult('t1', '# Report\nSystem has 100 users.\n## Verify\nTests pass.'),
      makeResult('t2', '# Report\nSystem has 100 users.\n## Verify\nTests pass.'),
    ];
    const result = await orchestrator.orchestrate(outputs);
    expect(result.totalInputs).toBe(2);
    expect(result.duplicatesRemoved).toBe(1);
    expect(result.factCheckReport).toBeDefined();
    expect(result.qualityReport).toBeDefined();
    expect(result.assembledDocument).toBeDefined();
    expect(result.renderedOutput).toContain('Report');
  });

  it('should produce assembled markdown output', async () => {
    const outputs = [makeResult('md-1',
      '# Final Report\n\n## Findings\n- Performance improved by 42%\n- Memory usage reduced\n\n## Verification\nAll edge cases covered.')];
    const result = await orchestrator.orchestrate(outputs, { outputFormat: 'markdown' });
    expect(result.renderedOutput).toBeDefined();
    expect(result.renderedOutput!).toContain('# Final Report');
  });

  it('should produce HTML output', async () => {
    const outputs = [makeResult('html-1', '# HTML Report\nContent here.')];
    const result = await orchestrator.orchestrate(outputs, { outputFormat: 'html' });
    expect(result.renderedOutput).toBeDefined();
    expect(result.renderedOutput!).toContain('<!DOCTYPE html>');
    expect(result.renderedOutput!).toContain('<h1>');
  });

  it('should produce JSON output', async () => {
    const outputs = [makeResult('json-1', '# JSON output\nStructured data.')];
    const result = await orchestrator.orchestrate(outputs, { outputFormat: 'json' });
    expect(result.renderedOutput).toBeDefined();
    const parsed = JSON.parse(result.renderedOutput!);
    expect(parsed.title).toBeDefined();
  });

  it('should detect contradictions and score quality together', async () => {
    // Use very distinct content to avoid Jaccard deduplication (similarity < 0.8 threshold).
    // Numerical regex requires verb+NUMBER adjacency: "costs 5000" matches, "cost is 5000" does not.
    const outputs = [
      makeResult('t1', '# Analysis\nThe entity costs 5000 dollars for complete setup of server infrastructure.'),
      makeResult('t2', '# Analysis\nAn item costs 100 dollars total for each component separately.'),
    ];
    const result = await orchestrator.orchestrate(outputs);
    // Fact-check: should extract claims
    expect(result.factCheckReport).toBeDefined();
    expect(result.factCheckReport!.claims.length).toBeGreaterThanOrEqual(1);
    // Quality: should evaluate both outputs (no dedup)
    expect(result.qualityReport).toBeDefined();
    expect(result.qualityReport!.resultsEvaluated).toBe(2);
    // Assembly: should produce document
    expect(result.assembledDocument).toBeDefined();
    expect(result.renderedOutput).toContain('Analysis');
  });

  it('should handle quality gate', async () => {
    const strictOrchestrator = createSynthesisOrchestrator(
      resultAggregator,
      factChecker,
      { emitEvents: false, enableQualityScoring: true, minQualityScore: 5.0, lenientQualityGate: false },
      qualityScorer,
      outputAssembler
    );

    const outputs = [makeResult('strict-1',
      '# Maybe\nI think this might work. Probably fine.\n## Verification\nUntested.')];
    const result = await strictOrchestrator.orchestrate(outputs);
    expect(result.qualityGatePassed).toBe(false);
    expect(result.qualityReport!.overallScore).toBeLessThan(5);
  });

  it('should handle missing quality scorer gracefully', async () => {
    const basicOrch = createSynthesisOrchestrator(
      resultAggregator,
      factChecker,
      { emitEvents: false, enableQualityScoring: false, enableOutputAssembly: false }
    );
    const outputs = [makeResult('basic-1', '# Test\nSystem operational.')];
    const result = await basicOrch.orchestrate(outputs);
    expect(result.qualityReport).toBeUndefined();
    expect(result.assembledDocument).toBeUndefined();
    expect(result.renderedOutput).toBeUndefined();
    expect(result.factCheckReport).toBeDefined(); // Fact-check still runs
  });

  it('should orchestrate from a Map', async () => {
    const map = new Map<string, FanOutResult>([
      ['x', makeResult('x', '# A\nUnique result.')],
      ['y', makeResult('y', '# B\nDifferent result.')],
    ]);
    const result = await orchestrator.orchestrateFromMap(map);
    expect(result.totalInputs).toBe(2);
    expect(result.qualityReport).toBeDefined();
    expect(result.assembledDocument).toBeDefined();
  });

  it('should support updateConfig', () => {
    orchestrator.updateConfig({ aggregationStrategy: 'vote', outputFormat: 'html' });
    const config = orchestrator.getConfig();
    expect(config.aggregationStrategy).toBe('vote');
    expect(config.outputFormat).toBe('html');
  });

  it('should include metadata in assembled output', async () => {
    const outputs = [
      makeResult('m1', '# Meta\nPerformance data.'),
      makeResult('m2', '# Meta\nPerformance data.'),
    ];
    const result = await orchestrator.orchestrate(outputs);
    expect(result.assembledDocument).toBeDefined();
    expect(result.assembledDocument!.metadata.outputCount).toBe(2);
    expect(result.assembledDocument!.metadata.duplicatesRemoved).toBe(1);
  });
});
