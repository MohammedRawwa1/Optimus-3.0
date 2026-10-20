/**
 * Agent Self-Evaluation System
 *
 * Adapted from ECC-main skills/agent-self-evaluation/scripts/evaluate.py
 * (5-axis rubric: Accuracy, Completeness, Clarity, Actionability, Conciseness)
 *
 * Provides quality gates for agent outputs, enabling agents to
 * self-assess their work before delivery.
 */

import { EventBus, globalEventBus } from '@optimus/core';

// =============================================================================
// Types
// =============================================================================

export type AxisName = 'accuracy' | 'completeness' | 'clarity' | 'actionability' | 'conciseness';

export interface AxisScore {
  name: AxisName;
  label: string;
  score: number;
  evidence: string[];
  improvement?: string;
}

export interface EvaluationReport {
  id: string;
  task: string;
  output: string;
  axes: AxisScore[];
  overall: number;
  verdict: EvaluationVerdict;
  criticalAxes: string[];
  topImprovements: string[];
  timestamp: string;
}

export type EvaluationVerdict =
  | { type: 'deliver'; message: string }
  | { type: 'fix'; message: string; fixAxes: string[] }
  | { type: 'redo'; message: string; weakestAxis: string };

export interface EvaluatorConfig {
  minPassingScore: number;
  emitEvents: boolean;
}

// =============================================================================
// Constants
// =============================================================================

const DEFAULT_CONFIG: EvaluatorConfig = { minPassingScore: 3, emitEvents: true };
const WOT_WORDS = 200;
const SUMMARY_WORDS = 300;
const SUMMARY_FIRST_N = 100;
const RATIO_HIGH = 15;
const RATIO_MEDIUM = 8;

// =============================================================================
// Helpers
// =============================================================================

function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

function testRegex(re: RegExp, text: string): boolean {
  return re.test(text);
}

// =============================================================================
// Axis 1: Accuracy
// =============================================================================

function evaluateAccuracy(text: string): AxisScore {
  const evidence: string[] = [];
  let deductions = 0;
  const lc = text.toLowerCase();

  if (testRegex(/tests?\s+pass|all\s+tests?\s+passing|\d+\s+passed/i, lc)) evidence.push('+ Tests passing');
  if (testRegex(/exit\s+code\s*:?\s*0|exited\s+with\s+0/i, lc)) evidence.push('+ Clean exit code');
  if (testRegex(/lint.*clean|no\s+lint\s+errors|0\s+errors/i, lc)) evidence.push('+ Lint clean');
  if (testRegex(/(verified|confirmed|validated)\s+(with|against|using|by)/i, lc)) evidence.push('+ Explicit verification');

  if (testRegex(/should\s+work|probably\s+fine|should\s+be\s+ok/i, lc)) { deductions++; evidence.push('- Hedged claim without verification'); }
  if (testRegex(/i\s+think|i\s+believe|i\s+assume|might\s+be/i, lc)) { deductions++; evidence.push('- Speculation without evidence'); }
  if (testRegex(/(untested|not\s+tested|haven't\s+tested)/i, lc)) { deductions++; evidence.push('- Explicitly untested'); }
  if (testRegex(/(TODO|FIXME|HACK|WORKAROUND)/, text)) { deductions++; evidence.push('- Unresolved TODO/FIXME'); }

  const score = deductions >= 3 ? 2 : deductions === 2 ? 3 : deductions === 1 ? 4 : 5;
  if (!evidence.length) evidence.push('No verification signals detected \u2014 score assumes correctness');

  return {
    name: 'accuracy' as AxisName,
    label: 'Accuracy',
    score,
    evidence,
    improvement: score < 5 ? 'Cite specific tool outputs (test results, exit codes, grep findings) to back claims' : undefined,
  };
}

// =============================================================================
// Axis 2: Completeness
// =============================================================================

function evaluateCompleteness(text: string): AxisScore {
  const evidence: string[] = [];
  let deductions = 0;
  const lc = text.toLowerCase();

  if (testRegex(/edge\s*cases?|corner\s*cases?/i, lc)) evidence.push('+ Edge cases addressed');
  if (testRegex(/error\s*handling|exception\s*handling|try\/except|try\s*{/i, lc)) evidence.push('+ Error handling present');
  if (testRegex(/verification|verified\s+that|confirmed\s+that/i, lc)) evidence.push('+ Verification step present');

  if (testRegex(/not\s+covered|not\s+handled|out\s+of\s+scope/i, lc)) { deductions++; evidence.push('- Explicit gap acknowledged'); }
  if (testRegex(/only\s+(works|handles|supports)\s+\w+/i, lc)) { deductions++; evidence.push('- Limited scope noted'); }
  if (testRegex(/assumes?\s+that|assuming\s+the/i, lc)) { deductions++; evidence.push('- Assumption without verification'); }

  const score = deductions >= 2 ? 3 : deductions === 1 ? 4 : 5;
  if (!evidence.length) evidence.push('No completeness signals \u2014 unable to assess coverage');

  return {
    name: 'completeness' as AxisName,
    label: 'Completeness',
    score,
    evidence,
    improvement: score < 5 ? 'List what was covered AND what was intentionally excluded, with reasoning' : undefined,
  };
}

// =============================================================================
// Axis 3: Clarity
// =============================================================================

function evaluateClarity(text: string): AxisScore {
  const evidence: string[] = [];
  let deductions = 0;

  if (testRegex(/^#{1,3}\s+/m, text)) evidence.push('+ Uses headings for structure');
  if (text.includes('```')) evidence.push('+ Uses code blocks');
  if (testRegex(/^\s*[-*]\s+/m, text)) evidence.push('+ Uses bullet points');

  for (const paragraph of text.split(/\n\n/).filter(Boolean)) {
    if (countWords(paragraph) > WOT_WORDS) {
      deductions++;
      evidence.push('- Wall-of-text paragraph (>200 words without break)');
      break;
    }
  }

  const lc = text.toLowerCase();
  if (testRegex(/\b(idempotent|race condition|deadlock|thundering herd)\b/i, text)) {
    if (!testRegex(/(concurrency|means|refers to|i\.e\.|in other words)/i, lc)) {
      deductions++;
      evidence.push('- Concurrency term used without explanation');
    }
  }
  if (testRegex(/\b(exponential backoff|circuit breaker|bulkhead)\b/i, text)) {
    if (!testRegex(/(resilience|means|refers to|i\.e\.|in other words)/i, lc)) {
      deductions++;
      evidence.push('- Resilience term used without explanation');
    }
  }
  if (testRegex(/\b(ACID|CAP|eventual consistency|linearizability)\b/i, text)) {
    if (!testRegex(/(database theory|means|refers to|i\.e\.|in other words)/i, lc)) {
      deductions++;
      evidence.push('- Database theory term used without explanation');
    }
  }

  const wc = countWords(text);
  if (wc > SUMMARY_WORDS) {
    const firstWords = text.split(/\s+/).slice(0, SUMMARY_FIRST_N).join(' ').toLowerCase();
    if (!testRegex(/(summary|tldr|overview|in short)/, firstWords)) {
      deductions++;
      evidence.push('- No summary/TLDR in first 100 words (text is 300+ words)');
    }
  }

  const score = deductions >= 3 ? 2 : deductions === 2 ? 3 : deductions === 1 ? 4 : 5;
  if (!evidence.length) evidence.push('+ Well-structured with no clarity issues detected');

  return {
    name: 'clarity' as AxisName,
    label: 'Clarity',
    score,
    evidence,
    improvement: score < 5 ? 'Add headings, break long paragraphs, define domain terms on first use' : undefined,
  };
}

// =============================================================================
// Axis 4: Actionability
// =============================================================================

function evaluateActionability(text: string): AxisScore {
  const evidence: string[] = [];
  let deductions = 0;
  const lc = text.toLowerCase();

  if (testRegex(/(merge|PR|pull request).*?(created|ready|open)/i, lc)) evidence.push('+ PR created');
  if (testRegex(/(run|execute)\s+[\w.\/-]+/, text)) evidence.push('+ Specific run command given');
  if (testRegex(/next\s+steps?|follow[- ]up|what\s+to\s+do/i, lc)) evidence.push('+ Next steps provided');
  if (testRegex(/file\s+(created|written|modified|updated)\s+at/i, lc)) evidence.push('+ File path specified');

  if (testRegex(/(you\s+(should|could|might\s+want\s+to))\s+\w+/i, lc)) { deductions++; evidence.push('- Vague suggestion without specifics'); }
  if (testRegex(/(consider|maybe|perhaps)\s+\w+ing/i, lc)) { deductions++; evidence.push('- Non-committal suggestion'); }
  if (testRegex(/(figure\s+out|look\s+into|investigate)\s/i, lc)) { deductions++; evidence.push('- Defers work to user'); }

  const score = deductions >= 3 ? 2 : deductions === 2 ? 3 : deductions === 1 ? 4 : 5;
  if (!evidence.length) evidence.push('No actionability signals \u2014 user may need to ask "what now?"');

  return {
    name: 'actionability' as AxisName,
    label: 'Actionability',
    score,
    evidence,
    improvement: score < 5
      ? 'End with a single clear action: \'Merge this PR\', \'Run ./deploy.sh\', or \'Review the 3 changed files\''
      : undefined,
  };
}

// =============================================================================
// Axis 5: Conciseness
// =============================================================================

function evaluateConciseness(text: string, task?: string): AxisScore {
  const evidence: string[] = [];
  const wc = countWords(text);
  let score = 5;

  if (task) {
    const taskWc = countWords(task);
    const ratio = wc / Math.max(taskWc, 1);
    if (ratio > RATIO_HIGH) {
      evidence.push('- Output is ' + ratio.toFixed(0) + 'x longer than task description (high ratio)');
      score = 3;
    } else if (ratio > RATIO_MEDIUM) {
      evidence.push('- Output is ' + ratio.toFixed(0) + 'x longer than task description');
      score = 4;
    }
  }

  const lc = text.toLowerCase();
  let redundantCount = 0;
  const backrefs = (lc.match(/(as\s+(i|we)\s+(mentioned|said|noted|discussed)\s+(earlier|above|before))/g) || []).length;
  if (backrefs > 2) { redundantCount++; evidence.push('- Refers back to earlier statement ' + backrefs + ' times'); }

  const metacomments = (lc.match(/(let\s+me\s+(explain|break\s+this\s+down|walk\s+you\s+through))/g) || []).length;
  if (metacomments > 2) { redundantCount++; evidence.push('- Meta-commentary adds words ' + metacomments + ' times'); }

  if (redundantCount >= 2) score = Math.min(score, 3);
  else if (redundantCount === 1) score = Math.min(score, 4);

  if (!evidence.length && score === 5 && text.length > 0) evidence.push('+ No redundancy detected.');

  return {
    name: 'conciseness' as AxisName,
    label: 'Conciseness',
    score,
    evidence,
    improvement: score < 5 ? 'Cut meta-commentary, remove repeated points, trim examples to one representative case' : undefined,
  };
}

// =============================================================================
// Agent Evaluator
// =============================================================================

export class AgentEvaluator {
  private config: EvaluatorConfig;
  private evaluationCounter = 0;

  constructor(config?: Partial<EvaluatorConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  evaluate(task: string, output: string): EvaluationReport {
    const id = 'eval-' + (++this.evaluationCounter).toString() + '-' + Date.now().toString(36);

    const axes: AxisScore[] = [
      evaluateAccuracy(output),
      evaluateCompleteness(output),
      evaluateClarity(output),
      evaluateActionability(output),
      evaluateConciseness(output, task),
    ];

    const overall = axes.reduce((sum, a) => sum + a.score, 0) / axes.length;
    const minScore = Math.min(...axes.map(a => a.score));

    const criticalAxes = axes.filter(a => a.score <= 2).map(a => a.name);
    const fixAxes = axes.filter(a => a.score < this.config.minPassingScore && a.score > 2).map(a => a.name);
    const topImprovements = axes
      .filter(a => a.improvement !== undefined && a.score < 4)
      .sort((a, b) => a.score - b.score)
      .map(a => '[' + a.label + '] ' + a.improvement!);

    let verdict: EvaluationVerdict;
    if (minScore <= 2) {
      const weakest = axes.reduce((a, b) => a.score < b.score ? a : b);
      verdict = { type: 'redo', message: 'Redo with specific fixes. Weakest axis: ' + weakest.label + ' (' + weakest.score + '/5).', weakestAxis: weakest.name };
    } else if (fixAxes.length > 0) {
      verdict = { type: 'fix', message: 'Fix ' + fixAxes.join('/') + ' issues, then deliver.', fixAxes };
    } else if (overall >= 4.5) {
      verdict = { type: 'deliver', message: 'Deliver as-is. No changes needed.' };
    } else {
      verdict = { type: 'deliver', message: 'Deliver as-is. Minor improvements noted above.' };
    }

    const report: EvaluationReport = {
      id,
      task,
      output: output.slice(0, 500),
      axes,
      overall: Math.round(overall * 100) / 100,
      verdict,
      criticalAxes,
      topImprovements,
      timestamp: new Date().toISOString(),
    };

    if (this.config.emitEvents) {
      void globalEventBus.emit(
        EventBus.createEvent('evaluator:complete', 'agent-evaluator', {
          evaluationId: id,
          overall,
          verdict: verdict.type,
          axes: axes.map(a => ({ name: a.name, score: a.score })),
        })
      );
    }

    return report;
  }

  passesGate(task: string, output: string, minOverall = 3.5): boolean {
    const report = this.evaluate(task, output);
    return report.overall >= minOverall && report.verdict.type !== 'redo';
  }

  formatReport(report: EvaluationReport): string {
    const lines: string[] = [];
    lines.push('\u2554\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2557');
    lines.push('\u2551        AGENT SELF-EVALUATION REPORT         \u2551');
    lines.push('\u255a\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u255d');
    lines.push('');
    lines.push('Summary: Overall score ' + report.overall.toFixed(1) + '/5 across 5 quality axes.');
    lines.push('');

    for (const axis of report.axes) {
      const bar = '\u2588'.repeat(axis.score) + '\u2591'.repeat(5 - axis.score);
      lines.push('  ' + axis.label.padEnd(15) + ' ' + bar + ' ' + axis.score + '/5');
      for (const ev of axis.evidence) {
        lines.push('    ' + ev);
      }
      if (axis.improvement !== undefined) {
        lines.push('    \u2192 ' + axis.improvement);
      }
      lines.push('');
    }

    if (report.criticalAxes.length > 0) {
      lines.push('CRITICAL ISSUES (axes \u2264 2):');
      for (const name of report.criticalAxes) {
        const axis = report.axes.find(a => a.name === name);
        if (axis) lines.push('  [' + axis.label + '] Score ' + axis.score + '/5 \u2014 ' + (axis.improvement || 'Needs attention'));
      }
      lines.push('');
    }

    if (report.topImprovements.length > 0) {
      lines.push('TOP IMPROVEMENTS:');
      for (let i = 0; i < report.topImprovements.length; i++) {
        lines.push('  ' + (i + 1) + '. ' + report.topImprovements[i]);
      }
      lines.push('');
    }

    lines.push('VERDICT: ' + report.verdict.message);
    return lines.join('\n');
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createAgentEvaluator(config?: Partial<EvaluatorConfig>): AgentEvaluator {
  return new AgentEvaluator(config);
}
