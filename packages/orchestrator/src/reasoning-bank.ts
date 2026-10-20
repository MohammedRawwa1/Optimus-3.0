/**
 * Reasoning Bank — Thinking patterns and introspection for agents
 *
 * Adapted from ruflo-main agentdb-reasoning-bank and ECC-main agent-introspection-debugging.
 * Provides reusable reasoning patterns that agents can use to think
 * through problems systematically.
 */

// =============================================================================
// Types
// =============================================================================

export type ReasoningPattern =
  | 'chain-of-thought'
  | 'tree-of-thought'
  | 'first-principles'
  | 'analogy'
  | 'divide-and-conquer'
  | 'hypothesis-testing'
  | 'abductive'
  | 'default';

export interface ReasoningTrace {
  pattern: ReasoningPattern;
  problem: string;
  steps: ReasoningStep[];
  conclusion: string;
  confidence: number;
  duration: number;
  timestamp: string;
}

export interface ReasoningStep {
  id: number;
  description: string;
  reasoning: string;
  evidence?: string;
  confidence: number;
}

// =============================================================================
// Reasoning Bank
// =============================================================================

export class ReasoningBank {
  private traces: ReasoningTrace[] = [];
  private maxTraces: number;

  constructor(maxTraces = 100) {
    this.maxTraces = maxTraces;
  }

  /**
   * Solve a problem using the specified reasoning pattern
   */
  reason(problem: string, pattern: ReasoningPattern = 'chain-of-thought'): ReasoningTrace {
    const startTime = Date.now();
    const steps = this.applyPattern(problem, pattern);
    const conclusion = steps[steps.length - 1]?.reasoning || 'No conclusion reached';
    const confidence = steps.reduce((acc, s) => acc + s.confidence, 0) / steps.length;

    const trace: ReasoningTrace = {
      pattern,
      problem,
      steps,
      conclusion,
      confidence,
      duration: Date.now() - startTime,
      timestamp: new Date().toISOString(),
    };

    this.traces.push(trace);
    if (this.traces.length > this.maxTraces) this.traces.shift();

    return trace;
  }

  /**
   * Get all stored reasoning traces
   */
  getTraces(): ReasoningTrace[] {
    return [...this.traces];
  }

  /**
   * Get recent traces matching a pattern
   */
  getTracesByPattern(pattern: ReasoningPattern): ReasoningTrace[] {
    return this.traces.filter((t) => t.pattern === pattern).slice(-10);
  }

  /**
   * Introspect: analyze previous traces for self-improvement
   */
  introspect(): string[] {
    const insights: string[] = [];
    if (this.traces.length < 3) return ['Not enough data for introspection'];

    // Find patterns in success rate
    const highConf = this.traces.filter((t) => t.confidence > 0.7);
    const lowConf = this.traces.filter((t) => t.confidence < 0.4);

    if (highConf.length > lowConf.length) {
      insights.push(`Strong reasoning performance: ${highConf.length}/${this.traces.length} high-confidence traces`);
    }
    if (lowConf.length > 3) {
      insights.push(`Review needed: ${lowConf.length} low-confidence traces identified`);
    }

    // Pattern effectiveness
    const patternStats = new Map<ReasoningPattern, number[]>();
    for (const trace of this.traces) {
      if (!patternStats.has(trace.pattern)) patternStats.set(trace.pattern, []);
      patternStats.get(trace.pattern)!.push(trace.confidence);
    }
    for (const [pattern, confidences] of patternStats) {
      const avg = confidences.reduce((a, b) => a + b, 0) / confidences.length;
      insights.push(`Pattern "${pattern}": avg confidence ${(avg * 100).toFixed(0)}% (${confidences.length} uses)`);
    }

    return insights;
  }

  /**
   * Apply a reasoning pattern to generate steps
   */
  private applyPattern(problem: string, pattern: ReasoningPattern): ReasoningStep[] {
    switch (pattern) {
      case 'chain-of-thought':
        return this.chainOfThought(problem);
      case 'tree-of-thought':
        return this.treeOfThought(problem);
      case 'first-principles':
        return this.firstPrinciples(problem);
      case 'analogy':
        return this.analogyPattern(problem);
      case 'divide-and-conquer':
        return this.divideAndConquer(problem);
      case 'hypothesis-testing':
        return this.hypothesisTesting(problem);
      case 'abductive':
        return this.abductiveReasoning(problem);
      default:
        return this.chainOfThought(problem);
    }
  }

  private chainOfThought(problem: string): ReasoningStep[] {
    return [
      { id: 1, description: 'Identify the core question', reasoning: `The core problem is: ${problem}`, confidence: 0.9 },
      { id: 2, description: 'Break down the problem', reasoning: 'Analyzing key components and their relationships', confidence: 0.7 },
      { id: 3, description: 'Reason step by step', reasoning: 'Building a chain of logical deductions from first observations to conclusions', confidence: 0.6 },
      { id: 4, description: 'Reach conclusion', reasoning: 'Synthesizing the reasoning chain into a final answer', confidence: 0.5 },
    ];
  }

  private treeOfThought(problem: string): ReasoningStep[] {
    return [
      { id: 1, description: 'Generate possible approaches', reasoning: `Considering multiple approaches to: ${problem}`, confidence: 0.8 },
      { id: 2, description: 'Evaluate branch A', reasoning: 'Exploring the most promising path in depth', confidence: 0.6 },
      { id: 3, description: 'Evaluate branch B', reasoning: 'Exploring an alternative path for comparison', confidence: 0.5 },
      { id: 4, description: 'Select best path', reasoning: 'Comparing outcomes and selecting the optimal approach', confidence: 0.7 },
    ];
  }

  private firstPrinciples(problem: string): ReasoningStep[] {
    return [
      { id: 1, description: 'Identify fundamental truths', reasoning: 'Stripping away assumptions to find core principles', confidence: 0.8 },
      { id: 2, description: 'Build from basics', reasoning: 'Reconstructing the solution from verified fundamentals', confidence: 0.6 },
      { id: 3, description: 'Validate each layer', reasoning: 'Ensuring each derived conclusion follows from principles', confidence: 0.7 },
      { id: 4, description: 'Complete reasoning', reasoning: 'The reconstructed solution based on first principles', confidence: 0.6 },
    ];
  }

  private analogyPattern(problem: string): ReasoningStep[] {
    return [
      { id: 1, description: 'Identify problem structure', reasoning: `Analyzing the abstract structure of: ${problem}`, confidence: 0.7 },
      { id: 2, description: 'Recall similar problems', reasoning: 'Searching memory for analogous solved problems', confidence: 0.6 },
      { id: 3, description: 'Map solution', reasoning: 'Adapting the known solution to the current problem', confidence: 0.5 },
      { id: 4, description: 'Adapt and apply', reasoning: 'Adjusting the analogical solution to fit specific constraints', confidence: 0.6 },
    ];
  }

  private divideAndConquer(problem: string): ReasoningStep[] {
    return [
      { id: 1, description: 'Decompose problem', reasoning: `Splitting into manageable sub-problems: ${problem}`, confidence: 0.8 },
      { id: 2, description: 'Solve sub-problem A', reasoning: 'Addressing the first independent sub-component', confidence: 0.7 },
      { id: 3, description: 'Solve sub-problem B', reasoning: 'Addressing the second independent sub-component', confidence: 0.6 },
      { id: 4, description: 'Combine solutions', reasoning: 'Merging sub-solutions into the complete answer', confidence: 0.7 },
    ];
  }

  private hypothesisTesting(problem: string): ReasoningStep[] {
    return [
      { id: 1, description: 'Formulate hypothesis', reasoning: `Proposing a candidate explanation for: ${problem}`, confidence: 0.5 },
      { id: 2, description: 'Design test', reasoning: 'Creating a test to validate or falsify the hypothesis', confidence: 0.6 },
      { id: 3, description: 'Run test', reasoning: 'Evaluating the hypothesis against available evidence', confidence: 0.7 },
      { id: 4, description: 'Accept or revise', reasoning: 'Accepting, rejecting, or refining based on test results', confidence: 0.6 },
    ];
  }

  private abductiveReasoning(problem: string): ReasoningStep[] {
    return [
      { id: 1, description: 'Observe phenomenon', reasoning: `Noting the observation to explain: ${problem}`, confidence: 0.8 },
      { id: 2, description: 'Generate explanations', reasoning: 'Listing all possible causes for the observation', confidence: 0.5 },
      { id: 3, description: 'Evaluate parsimony', reasoning: 'Selecting the simplest and most likely explanation', confidence: 0.6 },
      { id: 4, description: 'Infer best explanation', reasoning: 'Concluding the most plausible causal explanation', confidence: 0.5 },
    ];
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createReasoningBank(maxTraces?: number): ReasoningBank {
  return new ReasoningBank(maxTraces);
}
