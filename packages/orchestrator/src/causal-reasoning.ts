/**
 * Causal Reasoning Adapter — Causal inference and counterfactual reasoning
 *
 * Adapted from ruflo-main/plugins/ruflo-graph-intelligence/src/adapters/causal/.
 * Enables the IntelligencePipeline to reason about cause-and-effect relationships
 * between tasks, actions, and outcomes, improving planning accuracy.
 *
 * Features:
 * - Causal graph construction from task-actor-event triples
 * - Counterfactual reasoning ("what would happen if...")
 * - Causal effect estimation for routing decisions
 * - Intervention planning for goal optimization
 */

import { Result, success, failure, EventBus, globalEventBus } from '@optimus/core';

// =============================================================================
// Types
// =============================================================================

export interface CausalEvent {
  id: string;
  timestamp: number;
  variables: Record<string, number | string | boolean>;
  outcome: 'positive' | 'negative' | 'neutral';
  confidence: number;
}

export interface CausalRelation {
  cause: string;
  effect: string;
  strength: number;        // -1 (strongly negative) to +1 (strongly positive)
  confidence: number;      // 0-1
  samples: number;
  direction: 'direct' | 'mediated' | 'confounded';
}

export interface CausalGraph {
  variables: Set<string>;
  edges: CausalRelation[];
  timestamp: number;
}

export interface CounterfactualQuery {
  targetVariable: string;
  proposedAction: Record<string, number | string | boolean>;
  currentState: Record<string, number | string | boolean>;
}

export interface CounterfactualResult {
  predictedOutcome: number;
  confidence: number;
  contributingCauses: Array<{ variable: string; effectSize: number }>;
  alternativeScenarios: Array<{
    scenario: string;
    probability: number;
    outcomeDelta: number;
  }>;
}

export interface Intervention {
  variable: string;
  targetValue: number | string | boolean;
  expectedEffect: number;
  confidence: number;
  sideEffects: Array<{ variable: string; effect: number }>;
}

// =============================================================================
// Causal Reasoning Adapter
// =============================================================================

export class CausalReasoningAdapter {
  private graph: CausalGraph;
  private eventHistory: CausalEvent[] = [];
  private maxEvents: number;
  private variableRange: Map<string, [number, number]> = new Map();

  // Configurable constants for causal strength computation
  private readonly NEW_EDGE_BASE_CONFIDENCE = 0.3;
  private readonly CONFIDENCE_INCREMENT = 0.05;
  private readonly CONFIDENCE_INCREMENT_MAX = 1.0;
  // Neutral outcome multiplier: small positive value so neutral events still contribute
  private readonly NEUTRAL_OUTCOME_MULTIPLIER = 0.1;

  constructor(maxEvents = 1000) {
    this.graph = {
      variables: new Set(),
      edges: [],
      timestamp: Date.now(),
    };
    this.maxEvents = maxEvents;
  }

  // =========================================================================
  // Event Ingestion
  // =========================================================================

  /**
   * Observe a causal event and update the causal graph
   */
  observeEvent(event: CausalEvent): void {
    this.eventHistory.push(event);
    if (this.eventHistory.length > this.maxEvents) {
      this.eventHistory.shift();
    }

    // Register new variables
    for (const varName of Object.keys(event.variables)) {
      this.graph.variables.add(varName);
      this.updateVariableRange(varName, event.variables[varName]);
    }

    // Update causal relations
    this.updateCausalRelations(event);
    this.graph.timestamp = Date.now();

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'causal-reasoning', {
        action: 'event-observed',
        eventId: event.id,
        outcome: event.outcome,
        variablesCount: Object.keys(event.variables).length,
        graphSize: this.graph.edges.length,
      })
    );
  }

  /**
   * Batch observe multiple events
   */
  observeEvents(events: CausalEvent[]): number {
    let count = 0;
    for (const event of events) {
      this.observeEvent(event);
      count++;
    }
    return count;
  }

  // =========================================================================
  // Causal Queries
  // =========================================================================

  /**
   * Estimate the causal effect of one variable on another
   * Returns a value from -1 (strong negative) to +1 (strong positive)
   */
  estimateCausalEffect(cause: string, effect: string): number {
    const relations = this.graph.edges.filter(
      (e) => e.cause === cause && e.effect === effect
    );
    if (relations.length === 0) return 0;

    const weightedSum = relations.reduce(
      (sum, r) => sum + r.strength * r.confidence,
      0
    );
    const totalWeight = relations.reduce((sum, r) => sum + r.confidence, 0);
    return totalWeight > 0 ? weightedSum / totalWeight : 0;
  }

  /**
   * Find all causal paths between two variables
   */
  findCausalPaths(source: string, target: string): CausalRelation[][] {
    const paths: CausalRelation[][] = [];
    const visited = new Set<string>();

    const dfs = (current: string, path: CausalRelation[]) => {
      if (current === target) {
        paths.push([...path]);
        return;
      }
      if (visited.has(current)) return;
      visited.add(current);

      const outgoing = this.graph.edges.filter((e) => e.cause === current);
      for (const edge of outgoing) {
        path.push(edge);
        dfs(edge.effect, path);
        path.pop();
      }
      visited.delete(current);
    };

    dfs(source, []);
    return paths;
  }

  /**
   * Perform counterfactual reasoning: what if we changed X?
   */
  reasonCounterfactual(query: CounterfactualQuery): CounterfactualResult {
    const effects = this.estimateMultiCausalEffect(
      query.proposedAction,
      query.currentState
    );

    const contributingCauses = Object.keys(query.proposedAction)
      .map((v) => ({
        variable: v,
        effectSize: effects.variableEffects[v] || 0,
      }))
      .filter((c) => Math.abs(c.effectSize) > 0.01)
      .sort((a, b) => Math.abs(b.effectSize) - Math.abs(a.effectSize));

    // Generate alternative scenarios
    const alternativeScenarios = this.generateScenarios(
      query.proposedAction,
      query.currentState
    );

    return {
      predictedOutcome: effects.netEffect,
      confidence: effects.confidence,
      contributingCauses,
      alternativeScenarios,
    };
  }

  /**
   * Propose an intervention to achieve a target outcome
   */
  proposeIntervention(
    targetVariable: string,
    targetOutcome: number,
    constraints?: Record<string, number | string | boolean>
  ): Intervention[] {
    const candidates: Intervention[] = [];

    for (const variable of this.graph.variables) {
      if (variable === targetVariable) continue;
      if (constraints && variable in constraints) continue;

      const effect = this.estimateCausalEffect(variable, targetVariable);
      if (Math.abs(effect) < 0.05) continue;

      const currentValue = this.getTypicalValue(variable);
      const desiredDirection = targetOutcome > (currentValue as number) ? 1 : -1;

      if (effect * desiredDirection > 0) {
        const sideEffects = this.getSideEffects(variable, targetVariable);

        candidates.push({
          variable,
          targetValue: typeof currentValue === 'number'
            ? (currentValue as number) + desiredDirection * 0.5
            : currentValue,
          expectedEffect: effect,
          confidence: this.getAverageConfidence(variable, targetVariable),
          sideEffects,
        });
      }
    }

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'causal-reasoning', {
        action: 'intervention-proposed',
        targetVariable,
        candidatesCount: candidates.length,
      })
    );

    return candidates
      .sort((a, b) => Math.abs(b.expectedEffect) - Math.abs(a.expectedEffect))
      .slice(0, 5);
  }

  // =========================================================================
  // Graph Maintenance
  // =========================================================================

  getGraph(): CausalGraph {
    return {
      variables: new Set(this.graph.variables),
      edges: [...this.graph.edges],
      timestamp: this.graph.timestamp,
    };
  }

  getStats(): { variables: number; edges: number; events: number } {
    return {
      variables: this.graph.variables.size,
      edges: this.graph.edges.length,
      events: this.eventHistory.length,
    };
  }

  reset(): void {
    this.graph = { variables: new Set(), edges: [], timestamp: Date.now() };
    this.eventHistory = [];
    this.variableRange.clear();

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'causal-reasoning', {
        action: 'reset',
      })
    );
  }

  // =========================================================================
  // Private
  // =========================================================================

  private updateVariableRange(
    name: string,
    value: number | string | boolean
  ): void {
    if (typeof value !== 'number') return;
    const range = this.variableRange.get(name) || [value, value];
    range[0] = Math.min(range[0], value);
    range[1] = Math.max(range[1], value);
    this.variableRange.set(name, range);
  }

  private updateCausalRelations(event: CausalEvent): void {
    const vars = Object.entries(event.variables);

    for (const [causeName, causeVal] of vars) {
      for (const [effectName, effectVal] of vars) {
        if (causeName === effectName) continue;

        const existingIdx = this.graph.edges.findIndex(
          (e) => e.cause === causeName && e.effect === effectName
        );

        const causality = this.computeCausalityStrength(
          causeVal,
          effectVal,
          event.outcome
        );

        if (existingIdx >= 0) {
          const existing = this.graph.edges[existingIdx];
          existing.strength =
            (existing.strength * existing.samples + causality) /
            (existing.samples + 1);
          existing.confidence = Math.min(
            this.CONFIDENCE_INCREMENT_MAX,
            existing.confidence + this.CONFIDENCE_INCREMENT * (1 - existing.confidence)
          );
          existing.samples++;
        } else {
          this.graph.edges.push({
            cause: causeName,
            effect: effectName,
            strength: causality,
            confidence: this.NEW_EDGE_BASE_CONFIDENCE,
            samples: 1,
            direction: 'direct',
          });
        }
      }
    }
  }

  private computeCausalityStrength(
    cause: number | string | boolean,
    effect: number | string | boolean,
    outcome: CausalEvent['outcome']
  ): number {
    const causeNum = typeof cause === 'number' ? cause : (cause ? 1 : 0);
    const effectNum = typeof effect === 'number' ? effect : (effect ? 1 : 0);
    const outcomeMul = outcome === 'positive' ? 1 : outcome === 'negative' ? -1 : this.NEUTRAL_OUTCOME_MULTIPLIER;

    // Simplified causal strength: correlation with outcome direction
    const change = effectNum - causeNum;
    return Math.tanh(change * outcomeMul);
  }

  private estimateMultiCausalEffect(
    proposed: Record<string, number | string | boolean>,
    current: Record<string, number | string | boolean>
  ): { netEffect: number; confidence: number; variableEffects: Record<string, number> } {
    const variableEffects: Record<string, number> = {};
    let netEffect = 0;
    let totalConfidence = 0;

    for (const [varName, proposedVal] of Object.entries(proposed)) {
      const currentVal = current[varName];
      if (currentVal === undefined) continue;

      const change = typeof proposedVal === 'number' && typeof currentVal === 'number'
        ? proposedVal - currentVal
        : (proposedVal !== currentVal ? 1 : 0);

      // Find downstream effects
      for (const edge of this.graph.edges) {
        if (edge.cause === varName) {
          const downstreamEffect = change * edge.strength * edge.confidence;
          variableEffects[edge.effect] =
            (variableEffects[edge.effect] || 0) + downstreamEffect;
          netEffect += downstreamEffect;
          totalConfidence += edge.confidence;
        }
      }
    }

    return {
      netEffect: Math.tanh(netEffect),
      confidence: totalConfidence > 0
        ? Math.min(1, totalConfidence / Math.max(1, Object.keys(proposed).length))
        : 0.1,
      variableEffects,
    };
  }

  private generateScenarios(
    proposed: Record<string, number | string | boolean>,
    current: Record<string, number | string | boolean>
  ): CounterfactualResult['alternativeScenarios'] {
    const scenarios: CounterfactualResult['alternativeScenarios'] = [];
    const vars = Object.keys(proposed);

    for (let i = 0; i < Math.min(3, vars.length); i++) {
      const varName = vars[i];
      const proposedVal = proposed[varName];
      const range = this.variableRange.get(varName);

      if (range && typeof proposedVal === 'number') {
        const alternative = range[0] + Math.random() * (range[1] - range[0]);
        const altProposed = { ...proposed, [varName]: alternative };
        const effects = this.estimateMultiCausalEffect(altProposed, current);

        scenarios.push({
          scenario: `If ${varName} were ${alternative.toFixed(2)} instead of ${Number(proposedVal).toFixed(2)}`,
          probability: 0.1 + Math.random() * 0.3,
          outcomeDelta: effects.netEffect,
        });
      }
    }

    return scenarios;
  }

  private getSideEffects(
    variable: string,
    excludeEffect: string
  ): Array<{ variable: string; effect: number }> {
    return this.graph.edges
      .filter((e) => e.cause === variable && e.effect !== excludeEffect)
      .map((e) => ({ variable: e.effect, effect: e.strength }));
  }

  private getTypicalValue(variable: string): number {
    const range = this.variableRange.get(variable);
    if (range) return (range[0] + range[1]) / 2;

    // Check event history for most common value
    const values = this.eventHistory
      .filter((e) => variable in e.variables)
      .map((e) => e.variables[variable]);

    if (values.length === 0) return 0;
    const numericValues = values.filter((v): v is number => typeof v === 'number');
    if (numericValues.length > 0) {
      return numericValues.reduce((sum, val) => sum + val, 0) / numericValues.length;
    }
    return 0.5;
  }

  private getAverageConfidence(cause: string, effect: string): number {
    const edges = this.graph.edges.filter(
      (e) => e.cause === cause && e.effect === effect
    );
    if (edges.length === 0) return 0;
    return edges.reduce((sum, e) => sum + e.confidence, 0) / edges.length;
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createCausalReasoningAdapter(maxEvents?: number): CausalReasoningAdapter {
  return new CausalReasoningAdapter(maxEvents);
}
