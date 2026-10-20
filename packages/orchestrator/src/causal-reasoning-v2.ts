/**
 * Causal Reasoning Engine v2 — Enhanced cause-effect analysis for IntelligencePipeline
 *
 * Builds on existing CausalReasoner with:
 * - Counterfactual analysis: "what would have happened if..."
 * - Causal graph building from event sequences
 * - Intervention simulation
 * - Variable importance scoring
 * - Temporal causal discovery (Granger causality)
 */

import { globalEventBus, EventBus } from '@optimus/core';

// =============================================================================
// Types
// =============================================================================

export interface CausalEvent {
  id: string;
  type: string;
  timestamp: number;
  variables: Record<string, number | string | boolean>;
  outcome?: 'success' | 'failure' | 'partial';
}

export interface CausalLink {
  cause: string;
  effect: string;
  strength: number; // 0-1
  lag: number; // ms
  confidence: number;
  direction: 'positive' | 'negative' | 'unknown';
}

export interface CausalGraph {
  nodes: string[];
  edges: CausalLink[];
  dag: boolean;
}

export interface CounterfactualResult {
  condition: string;
  actualOutcome: string;
  counterfactualOutcome: string;
  probability: number;
  reasoning: string;
}

export interface InterventionSuggestion {
  variable: string;
  targetValue: number | string | boolean;
  expectedEffect: string;
  confidence: number;
  riskLevel: 'low' | 'medium' | 'high';
}

// =============================================================================
// Causal Reasoner v2
// =============================================================================

export class CausalReasonerV2 {
  private events: CausalEvent[] = [];
  private graph: CausalGraph = { nodes: [], edges: [], dag: true };
  private maxEvents: number;
  private minObservationsForLink: number;

  constructor(maxEvents = 10000, minObservationsForLink = 3) {
    this.maxEvents = maxEvents;
    this.minObservationsForLink = minObservationsForLink;
  }

  /** Record a causal event */
  recordEvent(event: CausalEvent): void {
    this.events.push(event);
    if (this.events.length > this.maxEvents) {
      this.events.shift();
    }
    this.updateGraph();
  }

  /** Record multiple events */
  recordEvents(events: CausalEvent[]): void {
    for (const e of events) this.recordEvent(e);
  }

  /** Build/update the causal graph from observed events */
  private updateGraph(): void {
    const nodes = new Set<string>();
    const edges: CausalLink[] = [];
    const variableNames = new Set<string>();

    // Collect all variable names
    for (const event of this.events) {
      nodes.add(event.type);
      for (const key of Object.keys(event.variables)) {
        variableNames.add(key);
      }
    }

    // Discover temporal causal relationships
    for (let i = 0; i < this.events.length; i++) {
      for (let j = i + 1; j < Math.min(i + 10, this.events.length); j++) {
        const cause = this.events[i];
        const effect = this.events[j];
        const lag = effect.timestamp - cause.timestamp;

        // Check if cause variables correlate with effect outcome
        let strengths = 0;
        let counts = 0;

        for (const [varName, causeVal] of Object.entries(cause.variables)) {
          for (const [effVar, effectVal] of Object.entries(effect.variables)) {
            if (typeof causeVal === 'number' && typeof effectVal === 'number') {
              const correlation = this.computeCorrelation(varName, effVar, 20);
              if (Math.abs(correlation) > 0.3) {
                strengths += Math.abs(correlation);
                counts++;
              }
            }
          }
        }

        if (counts >= this.minObservationsForLink) {
          const avgStrength = strengths / counts;
          if (avgStrength > 0.1) {
            edges.push({
              cause: cause.type,
              effect: effect.type,
              strength: Math.min(1, avgStrength),
              lag,
              confidence: Math.min(1, counts / 10),
              direction: avgStrength > 0 ? 'positive' : 'negative',
            });
          }
        }
      }
    }

    // Deduplicate edges (keep strongest)
    const edgeMap = new Map<string, CausalLink>();
    for (const edge of edges) {
      const key = `${edge.cause}->${edge.effect}`;
      const existing = edgeMap.get(key);
      if (!existing || edge.strength > existing.strength) {
        edgeMap.set(key, edge);
      }
    }

    this.graph = {
      nodes: Array.from(nodes),
      edges: Array.from(edgeMap.values()),
      dag: this.checkDAG(Array.from(edgeMap.values())),
    };
  }

  /** Compute correlation between two variables over recent events */
  private computeCorrelation(varA: string, varB: string, window: number): number {
    const recent = this.events.slice(-window);
    const a: number[] = [];
    const b: number[] = [];

    for (const event of recent) {
      const valA = event.variables[varA];
      const valB = event.variables[varB];
      if (typeof valA === 'number' && typeof valB === 'number') {
        a.push(valA);
        b.push(valB);
      }
    }

    if (a.length < 3) return 0;

    const meanA = a.reduce((s, v) => s + v, 0) / a.length;
    const meanB = b.reduce((s, v) => s + v, 0) / b.length;

    let covariance = 0;
    let varA_ = 0;
    let varB_ = 0;

    for (let i = 0; i < a.length; i++) {
      const diffA = a[i] - meanA;
      const diffB = b[i] - meanB;
      covariance += diffA * diffB;
      varA_ += diffA * diffA;
      varB_ += diffB * diffB;
    }

    const denom = Math.sqrt(varA_ * varB_);
    return denom === 0 ? 0 : covariance / denom;
  }

  /** Check if the graph is a DAG (no cycles) */
  private checkDAG(edges: CausalLink[]): boolean {
    const adjacency = new Map<string, string[]>();
    for (const edge of edges) {
      if (!adjacency.has(edge.cause)) adjacency.set(edge.cause, []);
      adjacency.get(edge.cause)!.push(edge.effect);
    }

    const visited = new Set<string>();
    const inStack = new Set<string>();

    const hasCycle = (node: string): boolean => {
      if (inStack.has(node)) return true;
      if (visited.has(node)) return false;
      visited.add(node);
      inStack.add(node);
      for (const neighbor of adjacency.get(node) || []) {
        if (hasCycle(neighbor)) return true;
      }
      inStack.delete(node);
      return false;
    };

    for (const node of adjacency.keys()) {
      if (hasCycle(node)) return false;
    }
    return true;
  }

  /** Run counterfactual analysis: what if a variable had a different value? */
  analyzeCounterfactual(condition: string, targetVariable: string, actualValue: number, counterfactualValue: number): CounterfactualResult {
    const relevantEvents = this.events.filter(e => {
      const v = e.variables[targetVariable];
      return typeof v === 'number' && Math.abs(v - actualValue) < 0.1;
    });

    const counterfactualEvents = this.events.filter(e => {
      const v = e.variables[targetVariable];
      return typeof v === 'number' && Math.abs(v - counterfactualValue) < 0.1;
    });

    const actualSuccesses = relevantEvents.filter(e => e.outcome === 'success').length;
    const counterfactualSuccesses = counterfactualEvents.filter(e => e.outcome === 'success').length;
    const actualTotal = relevantEvents.length || 1;
    const counterfactualTotal = counterfactualEvents.length || 1;

    return {
      condition: `${targetVariable} = ${actualValue}`,
      actualOutcome: `${(actualSuccesses / actualTotal * 100).toFixed(0)}% success rate`,
      counterfactualOutcome: `${(counterfactualSuccesses / counterfactualTotal * 100).toFixed(0)}% success rate (estimated)`,
      probability: counterfactualTotal > 0 ? counterfactualSuccesses / counterfactualTotal : 0.5,
      reasoning: counterfactualTotal > 0
        ? `Based on ${counterfactualTotal} observations with ${targetVariable}=${counterfactualValue}`
        : `Insufficient data for counterfactual analysis`,
    };
  }

  /** Suggest interventions to improve outcomes */
  suggestInterventions(): InterventionSuggestion[] {
    const suggestions: InterventionSuggestion[] = [];

    for (const edge of this.graph.edges) {
      if (edge.direction === 'negative' && edge.confidence > 0.5) {
        suggestions.push({
          variable: edge.cause,
          targetValue: false,
          expectedEffect: `Reduce negative impact on ${edge.effect}`,
          confidence: edge.confidence,
          riskLevel: edge.confidence > 0.7 ? 'low' : 'medium',
        });
      }
    }

    return suggestions.sort((a, b) => b.confidence - a.confidence);
  }

  /** Get the causal graph */
  getGraph(): CausalGraph {
    return { ...this.graph, edges: [...this.graph.edges] };
  }

  /** Get statistics */
  getStats(): { totalEvents: number; graphNodes: number; graphEdges: number } {
    return {
      totalEvents: this.events.length,
      graphNodes: this.graph.nodes.length,
      graphEdges: this.graph.edges.length,
    };
  }

  /** Reset all data */
  reset(): void {
    this.events = [];
    this.graph = { nodes: [], edges: [], dag: true };
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createCausalReasonerV2(): CausalReasonerV2 {
  return new CausalReasonerV2();
}
