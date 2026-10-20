/**
 * DAG (Directed Acyclic Graph) Engine — Adapted from OpenSpace-main and ruflo-main
 *
 * Defines workflow nodes with dependencies and provides topological
 * sorting and execution planning for DAG-based workflows.
 */

export interface DAGNode {
  id: string;
  name: string;
  type: 'task' | 'skill' | 'subworkflow' | 'condition' | 'parallel';
  config: Record<string, unknown>;
  input?: Record<string, unknown>;
  timeout?: number;
  retryAttempts?: number;
  metadata?: Record<string, unknown>;
}

export interface DAGEdge {
  from: string;
  to: string;
  condition?: 'success' | 'failure' | 'always';
  data?: Record<string, unknown>;
}

export interface DAGDefinition {
  id: string;
  name: string;
  description: string;
  nodes: DAGNode[];
  edges: DAGEdge[];
  metadata?: Record<string, unknown>;
}

export interface DAGExecutionPlan {
  stages: DAGNode[][]; // Nodes grouped by execution stage (parallel within stage)
  criticalPath: string[]; // IDs on the critical path
  estimatedDuration: number;
  parallelizable: boolean;
}

export class DAGEngine {
  private definitions: Map<string, DAGDefinition> = new Map();

  /**
   * Register a DAG definition
   */
  register(dag: DAGDefinition): void {
    if (this.hasCycle(dag)) {
      throw new Error(`DAG "${dag.id}" contains a cycle`);
    }
    this.definitions.set(dag.id, dag);
  }

  /**
   * Get a DAG definition
   */
  get(id: string): DAGDefinition | undefined {
    return this.definitions.get(id);
  }

  /**
   * Check if a DAG definition exists
   */
  has(id: string): boolean {
    return this.definitions.has(id);
  }

  /**
   * Build an execution plan from a DAG definition
   */
  buildExecutionPlan(dagId: string): DAGExecutionPlan {
    const dag = this.definitions.get(dagId);
    if (!dag) {
      throw new Error(`DAG not found: ${dagId}`);
    }

    return this.planExecution(dag);
  }

  /**
   * Topological sort of DAG nodes
   */
  topologicalSort(dag: DAGDefinition): DAGNode[] {
    const visited = new Set<string>();
    const result: DAGNode[] = [];
    const temp = new Set<string>();

    const visit = (nodeId: string) => {
      if (temp.has(nodeId)) {
        throw new Error(`Cycle detected involving node: ${nodeId}`);
      }
      if (visited.has(nodeId)) return;

      temp.add(nodeId);

      const outgoingEdges = dag.edges.filter((e) => e.from === nodeId);
      for (const edge of outgoingEdges) {
        visit(edge.to);
      }

      temp.delete(nodeId);
      visited.add(nodeId);

      const node = dag.nodes.find((n) => n.id === nodeId);
      if (node) {
        result.unshift(node); // Reverse order for topological sort
      }
    };

    for (const node of dag.nodes) {
      if (!visited.has(node.id)) {
        visit(node.id);
      }
    }

    return result;
  }

  /**
   * Get immediate dependencies for a node
   */
  getDependencies(dag: DAGDefinition, nodeId: string): DAGNode[] {
    const incomingEdges = dag.edges.filter((e) => e.to === nodeId);
    return incomingEdges
      .map((e) => dag.nodes.find((n) => n.id === e.from))
      .filter((n): n is DAGNode => n !== undefined);
  }

  /**
   * Get downstream nodes (dependents)
   */
  getDependents(dag: DAGDefinition, nodeId: string): DAGNode[] {
    const outgoingEdges = dag.edges.filter((e) => e.from === nodeId);
    return outgoingEdges
      .map((e) => dag.nodes.find((n) => n.id === e.to))
      .filter((n): n is DAGNode => n !== undefined);
  }

  /**
   * Find the critical path (longest path through the DAG)
   */
  findCriticalPath(dag: DAGDefinition): string[] {
    const sorted = this.topologicalSort(dag);
    const dist = new Map<string, number>();
    const prev = new Map<string, string | null>();

    for (const node of sorted) {
      dist.set(node.id, 1);
      prev.set(node.id, null);
    }

    for (const node of sorted) {
      const currentDist = dist.get(node.id) ?? 0;
      const outgoingEdges = dag.edges.filter((e) => e.from === node.id);

      for (const edge of outgoingEdges) {
        const newDist = currentDist + 1;
        if (newDist > (dist.get(edge.to) ?? 0)) {
          dist.set(edge.to, newDist);
          prev.set(edge.to, node.id);
        }
      }
    }

    // Find the farthest node
    let farthest = sorted[0]?.id ?? '';
    for (const [id, d] of dist) {
      if (d > (dist.get(farthest) ?? 0)) {
        farthest = id;
      }
    }

    // Reconstruct path
    const path: string[] = [];
    let current: string | null = farthest;
    while (current) {
      path.unshift(current);
      current = prev.get(current) ?? null;
    }

    return path;
  }

  /**
   * Group nodes into execution stages (parallelizable within each stage)
   */
  groupIntoStages(dag: DAGDefinition): DAGNode[][] {
    const sorted = this.topologicalSort(dag);
    const stages: DAGNode[][] = [];
    const processed = new Set<string>();
    const inDegree = new Map<string, number>();

    // Calculate in-degree for each node
    for (const node of dag.nodes) {
      inDegree.set(node.id, dag.edges.filter((e) => e.to === node.id).length);
    }

    while (processed.size < dag.nodes.length) {
      const stage: DAGNode[] = [];
      for (const node of sorted) {
        if (!processed.has(node.id) && (inDegree.get(node.id) ?? 0) === 0) {
          stage.push(node);
        }
      }

      if (stage.length === 0) {
        break; // Shouldn't happen if DAG is valid
      }

      for (const node of stage) {
        processed.add(node.id);
        // Decrease in-degree for dependents
        const outgoing = dag.edges.filter((e) => e.from === node.id);
        for (const edge of outgoing) {
          inDegree.set(edge.to, (inDegree.get(edge.to) ?? 1) - 1);
        }
      }

      stages.push(stage);
    }

    return stages;
  }

  /**
   * Check if a DAG contains a cycle
   */
  hasCycle(dag: DAGDefinition): boolean {
    const visited = new Set<string>();
    const recStack = new Set<string>();

    const dfs = (nodeId: string): boolean => {
      if (recStack.has(nodeId)) return true;
      if (visited.has(nodeId)) return false;

      visited.add(nodeId);
      recStack.add(nodeId);

      const outgoingEdges = dag.edges.filter((e) => e.from === nodeId);
      for (const edge of outgoingEdges) {
        if (dfs(edge.to)) return true;
      }

      recStack.delete(nodeId);
      return false;
    };

    for (const node of dag.nodes) {
      if (dfs(node.id)) return true;
    }

    return false;
  }

  /**
   * Validate a DAG definition
   */
  validate(dag: DAGDefinition): string[] {
    const errors: string[] = [];

    // Check for cycles
    if (this.hasCycle(dag)) {
      errors.push('DAG contains a cycle');
    }

    // Check for missing node references in edges
    const nodeIds = new Set(dag.nodes.map((n) => n.id));
    for (const edge of dag.edges) {
      if (!nodeIds.has(edge.from)) {
        errors.push(`Edge references non-existent source node: ${edge.from}`);
      }
      if (!nodeIds.has(edge.to)) {
        errors.push(`Edge references non-existent target node: ${edge.to}`);
      }
    }

    // Check for duplicate node IDs
    const seenIds = new Set<string>();
    for (const node of dag.nodes) {
      if (seenIds.has(node.id)) {
        errors.push(`Duplicate node ID: ${node.id}`);
      }
      seenIds.add(node.id);
    }

    // Warn about disconnected nodes
    const connectedNodes = new Set<string>();
    for (const edge of dag.edges) {
      connectedNodes.add(edge.from);
      connectedNodes.add(edge.to);
    }
    for (const node of dag.nodes) {
      if (!connectedNodes.has(node.id)) {
        errors.push(`Disconnected node: ${node.id}`);
      }
    }

    return errors;
  }

  private planExecution(dag: DAGDefinition): DAGExecutionPlan {
    const stages = this.groupIntoStages(dag);
    const criticalPath = this.findCriticalPath(dag);

    return {
      stages,
      criticalPath,
      estimatedDuration: stages.length * 1000, // Rough estimate
      parallelizable: stages.some((s) => s.length > 1),
    };
  }
}

export function createDAGEngine(): DAGEngine {
  return new DAGEngine();
}
