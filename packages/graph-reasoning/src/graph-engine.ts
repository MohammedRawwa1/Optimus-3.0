// =============================================================================
// Graph Engine — Ported from graphify-8
//
// Core graph algorithms: Dijkstra, A*, topological sort, cycle detection,
// reachability analysis, and BFS/DFS traversal.
//
// graphify-8 sources:
//   - serve.py → shortest_path, BFS/DFS traversal
//   - analyze.py → find_import_cycles, community analysis
//   - global_graph.py → graph merging and management
// =============================================================================

import type {
  PathResult,
  TopologicalSortResult,
  ShortestPathOptions,
  DijkstraOptions,
  DijkstraResult,
  PriorityNode,
  AdjacencyEntry,
  AdjacencyList,
} from './types.js';
import { GraphBuilder } from './graph-builder.js';

// =============================================================================
// Graph Engine
// =============================================================================

export class GraphEngine {
  private builder: GraphBuilder;

  constructor(builder: GraphBuilder) {
    this.builder = builder;
  }

  // ===========================================================================
  // Adjacency List Construction
  // ===========================================================================

  /**
   * Build a weighted adjacency list from the graph.
   * Optionally filter edges by type and/or apply a weight function.
   */
  private buildAdjacencyList(
    weightFn?: (edge: { source: string; target: string; type: string }) => number,
    edgeTypes?: string[]
  ): AdjacencyList {
    const adj: AdjacencyList = new Map();
    const graph = this.builder.getGraph();

    for (const node of graph.nodes.values()) {
      adj.set(node.id, []);
    }

    for (const edge of graph.edges) {
      if (edgeTypes && !edgeTypes.includes(edge.type)) continue;
      const weight = weightFn
        ? weightFn({ source: edge.source, target: edge.target, type: edge.type })
        : 1;

      if (!adj.has(edge.source)) adj.set(edge.source, []);
      adj.get(edge.source)!.push({ target: edge.target, weight, label: edge.type });

      // Undirected: also add reverse edge
      if (!adj.has(edge.target)) adj.set(edge.target, []);
      adj.get(edge.target)!.push({ target: edge.source, weight, label: edge.type });
    }

    return adj;
  }

  /**
   * Build a directed adjacency list (only follows edge direction).
   */
  private buildDirectedAdjacencyList(
    weightFn?: (edge: { source: string; target: string; type: string }) => number,
    edgeTypes?: string[]
  ): AdjacencyList {
    const adj: AdjacencyList = new Map();
    const graph = this.builder.getGraph();

    for (const node of graph.nodes.values()) {
      adj.set(node.id, []);
    }

    for (const edge of graph.edges) {
      if (edgeTypes && !edgeTypes.includes(edge.type)) continue;
      const weight = weightFn
        ? weightFn({ source: edge.source, target: edge.target, type: edge.type })
        : 1;

      if (!adj.has(edge.source)) adj.set(edge.source, []);
      adj.get(edge.source)!.push({ target: edge.target, weight, label: edge.type });
    }

    return adj;
  }

  // ===========================================================================
  // Dijkstra's Shortest Path
  // ===========================================================================

  /**
   * Dijkstra's shortest path algorithm.
   * Finds the shortest path from source to all nodes (or to a specific target).
   *
   * Ported from graphify-8's `shortest_path` tool in serve.py
   * which uses networkx's shortest_path under the hood.
   */
  /**
   * Dijkstra's shortest path algorithm.
   * Returns both distances and the predecessor map for path reconstruction.
   * Finds shortest paths from source to all nodes (or to a specific target).
   *
   * Note: priority queue uses linear sort + shift (O(n²·log n)) for simplicity.
   * For large graphs (>1000 nodes), replace with a binary heap.
   *
   * Ported from graphify-8's `shortest_path` tool in serve.py
   * which uses networkx's shortest_path under the hood.
   */
  dijkstra(
    source: string,
    options?: DijkstraOptions
  ): DijkstraResult {
    const adj = this.buildAdjacencyList();
    const distances = new Map<string, number>();
    const predecessors = new Map<string, string | null>();
    const visited = new Set<string>();

    // Initialize
    for (const node of adj.keys()) {
      distances.set(node, Infinity);
      predecessors.set(node, null);
    }
    distances.set(source, 0);

    // Priority queue (linear scan for small graphs)
    const pq: PriorityNode[] = [{ id: source, distance: 0 }];

    while (pq.length > 0) {
      pq.sort((a, b) => a.distance - b.distance);
      const current = pq.shift()!;

      if (visited.has(current.id)) continue;
      visited.add(current.id);

      // Early exit if target reached
      if (options?.target && current.id === options.target) break;

      // Max hops check
      if (options?.maxHops) {
        const hopCount = this.reconstructPath(predecessors, current.id).length - 1;
        if (hopCount >= options.maxHops) continue;
      }

      const neighbors = adj.get(current.id) || [];
      for (const edge of neighbors) {
        if (visited.has(edge.target)) continue;

        const newDist = distances.get(current.id)! + edge.weight;
        if (newDist < distances.get(edge.target)!) {
          distances.set(edge.target, newDist);
          predecessors.set(edge.target, current.id);
          pq.push({ id: edge.target, distance: newDist });
        }
      }
    }

    return { distances, predecessors };
  }

  /**
   * Find the shortest path between two nodes using Dijkstra.
   * Returns the path, total weight, and hop count.
   */
  findShortestPath(
    source: string,
    target: string,
    options?: ShortestPathOptions
  ): PathResult {
    const { distances, predecessors } = this.dijkstra(source, {
      target,
      maxHops: options?.maxHops,
    });

    const distEntry = distances.get(target);
    if (distEntry === undefined || distEntry === Infinity) {
      return { path: [], totalWeight: 0, hops: 0, found: false };
    }

    // Reconstruct path via predecessors from the SAME Dijkstra run
    const path = this.reconstructPath(predecessors, target);

    return {
      path,
      totalWeight: distEntry,
      hops: path.length - 1,
      found: true,
    };
  }

  // ===========================================================================
  // A* Search
  // ===========================================================================

  /**
   * A* search algorithm. Uses a heuristic function to guide the search
   * toward the target, often finding the shortest path faster than Dijkstra.
   *
   * The heuristic must be admissible (never overestimates the true cost).
   * Default heuristic returns 0 (degenerates to Dijkstra).
   */
  aStar(
    source: string,
    target: string,
    options?: ShortestPathOptions
  ): PathResult {
    const adj = this.buildAdjacencyList();
    const maxHops = options?.maxHops || 100;
    const heuristic = options?.heuristic || ((_node: string, _goal: string) => 0);

    if (!adj.has(source) || !adj.has(target)) {
      return { path: [], totalWeight: 0, hops: 0, found: false };
    }

    const gScore = new Map<string, number>();
    const fScore = new Map<string, number>();
    const predecessors = new Map<string, string | null>();
    const openSet = new Set<string>();

    // Initialize
    for (const node of adj.keys()) {
      gScore.set(node, Infinity);
      fScore.set(node, Infinity);
      predecessors.set(node, null);
    }
    gScore.set(source, 0);
    fScore.set(source, heuristic(source, target));
    openSet.add(source);

    while (openSet.size > 0) {
      // Find node with lowest fScore in openSet
      let current: string | null = null;
      let lowestF = Infinity;
      for (const node of openSet) {
        const f = fScore.get(node) || Infinity;
        if (f < lowestF) {
          lowestF = f;
          current = node;
        }
      }

      if (!current) break;

      if (current === target) {
        // Reconstruct path
        const path = this.reconstructPath(predecessors, target);
        return {
          path,
          totalWeight: gScore.get(target) || 0,
          hops: path.length - 1,
          found: true,
        };
      }

      openSet.delete(current);

      // Max hops check
      const pathToCurrent = this.reconstructPath(predecessors, current);
      if (pathToCurrent.length - 1 >= maxHops) continue;

      const neighbors = adj.get(current) || [];
      for (const edge of neighbors) {
        const tentativeG = (gScore.get(current) || 0) + edge.weight;

        if (tentativeG < (gScore.get(edge.target) || Infinity)) {
          predecessors.set(edge.target, current);
          gScore.set(edge.target, tentativeG);
          fScore.set(edge.target, tentativeG + heuristic(edge.target, target));
          openSet.add(edge.target);
        }
      }
    }

    return { path: [], totalWeight: 0, hops: 0, found: false };
  }

  // ===========================================================================
  // Topological Sort
  // ===========================================================================

  /**
   * Topological sort of the directed graph using Kahn's algorithm.
   * Detects cycles in the dependency graph.
   *
   * Ported from graphify-8's find_import_cycles in analyze.py
   * which uses networkx's simple_cycles for cycle detection.
   */
  topologicalSort(edgeTypes?: string[]): TopologicalSortResult {
    const adj = this.buildDirectedAdjacencyList(undefined, edgeTypes);
    const inDegree = new Map<string, number>();

    // Initialize in-degrees
    for (const node of adj.keys()) {
      inDegree.set(node, 0);
    }
    for (const [_, edges] of adj) {
      for (const edge of edges) {
        inDegree.set(edge.target, (inDegree.get(edge.target) || 0) + 1);
      }
    }

    // Queue nodes with zero in-degree
    const queue: string[] = [];
    for (const [node, degree] of inDegree) {
      if (degree === 0) queue.push(node);
    }

    const sorted: string[] = [];
    while (queue.length > 0) {
      const node = queue.shift()!;
      sorted.push(node);

      const edges = adj.get(node) || [];
      for (const edge of edges) {
        const newDegree = (inDegree.get(edge.target) || 0) - 1;
        inDegree.set(edge.target, newDegree);
        if (newDegree === 0) queue.push(edge.target);
      }
    }

    // If sorted doesn't include all nodes, there's a cycle
    if (sorted.length < adj.size) {
      const remaining = new Set(adj.keys());
      for (const node of sorted) remaining.delete(node);

      // Find one cycle in the remaining subgraph using DFS
      const cycle = this.findCycleInSubgraph(adj, remaining);

      return { sorted, hasCycle: true, cycle };
    }

    return { sorted, hasCycle: false };
  }

  /**
   * Find a single cycle in a subgraph using DFS.
   */
  private findCycleInSubgraph(adj: AdjacencyList, nodes: Set<string>): string[] | undefined {
    const visited = new Set<string>();
    const inStack = new Set<string>();
    const stack: string[] = [];

    function dfs(node: string): string[] | undefined {
      visited.add(node);
      inStack.add(node);
      stack.push(node);

      const edges = adj.get(node) || [];
      for (const edge of edges) {
        if (!nodes.has(edge.target)) continue;
        if (!visited.has(edge.target)) {
          const result = dfs(edge.target);
          if (result) return result;
        } else if (inStack.has(edge.target)) {
          // Found a cycle — extract it
          const cycleStart = stack.indexOf(edge.target);
          return stack.slice(cycleStart).concat(edge.target);
        }
      }

      stack.pop();
      inStack.delete(node);
      return undefined;
    }

    for (const node of nodes) {
      if (!visited.has(node)) {
        const result = dfs(node);
        if (result) return result;
      }
    }

    return undefined;
  }

  // ===========================================================================
  // Cycle Detection
  // ===========================================================================

  /**
   * Detect all cycles in the directed dependency graph.
   * Ported from graphify-8's find_import_cycles in analyze.py.
   * Uses Johnson's algorithm for elementary cycles.
   */
  detectCycles(edgeTypes?: string[], maxCycles = 20): Array<{ cycle: string[]; length: number }> {
    const adj = this.buildDirectedAdjacencyList(undefined, edgeTypes);
    const cycles: Array<{ cycle: string[]; length: number }> = [];
    const nodeList = Array.from(adj.keys());

    // Johnson's algorithm for finding elementary cycles
    // Simplified: uses DFS with blocked set
    const blocked = new Set<string>();
    const stack: string[] = [];

    function findCyclesFrom(
      start: string,
      current: string,
      depth: number,
      maxDepth: number
    ): void {
      if (depth > maxDepth) return;

      stack.push(current);
      blocked.add(current);

      const edges = adj.get(current) || [];
      for (const edge of edges) {
        if (edge.target === start && stack.length >= 2) {
          // Found a cycle
          const cycle = [...stack];
          cycles.push({ cycle, length: cycle.length });
          if (cycles.length >= maxCycles) return;
        } else if (!blocked.has(edge.target) && depth < maxDepth) {
          findCyclesFrom(start, edge.target, depth + 1, maxDepth);
          if (cycles.length >= maxCycles) return;
        }
      }

      stack.pop();
      blocked.delete(current);
    }

    for (const node of nodeList) {
      if (cycles.length >= maxCycles) break;
      blocked.clear();
      stack.length = 0;
      findCyclesFrom(node, node, 0, 5);
    }

    // Sort by length (shortest first) and deduplicate
    cycles.sort((a, b) => a.length - b.length);
    const seen = new Set<string>();
    const unique: Array<{ cycle: string[]; length: number }> = [];

    for (const c of cycles) {
      const normalized = this.normalizeCycle(c.cycle);
      const key = normalized.join('->');
      if (!seen.has(key)) {
        seen.add(key);
        unique.push({ cycle: normalized, length: normalized.length });
        if (unique.length >= maxCycles) break;
      }
    }

    return unique;
  }

  /**
   * Normalize a cycle by rotating to start from the lexicographically smallest element.
   */
  private normalizeCycle(cycle: string[]): string[] {
    if (cycle.length === 0) return cycle;
    const minIdx = cycle.reduce(
      (min, val, i, arr) => (val < arr[min] ? i : min),
      0
    );
    return cycle.slice(minIdx).concat(cycle.slice(0, minIdx));
  }

  // ===========================================================================
  // Reachability & Connectivity
  // ===========================================================================

  /**
   * Find all nodes reachable from a given source node using BFS.
   * Ported from graphify-8's BFS traversal in serve.py.
   */
  reachableFrom(source: string, maxDepth = 10, edgeTypes?: string[]): Set<string> {
    const adj = this.buildDirectedAdjacencyList(undefined, edgeTypes);
    const visited = new Set<string>();
    const queue: Array<{ node: string; depth: number }> = [{ node: source, depth: 0 }];

    visited.add(source);

    while (queue.length > 0) {
      const { node, depth } = queue.shift()!;
      if (depth >= maxDepth) continue;

      const edges = adj.get(node) || [];
      for (const edge of edges) {
        if (!visited.has(edge.target)) {
          visited.add(edge.target);
          queue.push({ node: edge.target, depth: depth + 1 });
        }
      }
    }

    return visited;
  }

  /**
   * Find all nodes that can reach a given target node (reverse reachability).
   */
  canReach(target: string, maxDepth = 10, edgeTypes?: string[]): Set<string> {
    // Build reverse adjacency list
    const adj = this.buildDirectedAdjacencyList(undefined, edgeTypes);
    const reverseAdj: AdjacencyList = new Map();

    for (const [node, _] of adj) {
      reverseAdj.set(node, []);
    }
    for (const [source, edges] of adj) {
      for (const edge of edges) {
        if (!reverseAdj.has(edge.target)) reverseAdj.set(edge.target, []);
        reverseAdj.get(edge.target)!.push({ target: source, weight: edge.weight, label: edge.label });
      }
    }

    // BFS from target on reverse graph
    const visited = new Set<string>();
    const queue: Array<{ node: string; depth: number }> = [{ node: target, depth: 0 }];
    visited.add(target);

    while (queue.length > 0) {
      const { node, depth } = queue.shift()!;
      if (depth >= maxDepth) continue;

      const edges = reverseAdj.get(node) || [];
      for (const edge of edges) {
        if (!visited.has(edge.target)) {
          visited.add(edge.target);
          queue.push({ node: edge.target, depth: depth + 1 });
        }
      }
    }

    return visited;
  }

  /**
   * Find strongly connected components using Tarjan's algorithm.
   */
  stronglyConnectedComponents(): Array<Set<string>> {
    const adj = this.buildDirectedAdjacencyList();
    const index = new Map<string, number>();
    const lowlink = new Map<string, number>();
    const onStack = new Set<string>();
    const stack: string[] = [];
    const components: Array<Set<string>> = [];

    let currentIndex = 0;

    function strongConnect(node: string): void {
      index.set(node, currentIndex);
      lowlink.set(node, currentIndex);
      currentIndex++;
      stack.push(node);
      onStack.add(node);

      const edges = adj.get(node) || [];
      for (const edge of edges) {
        if (!index.has(edge.target)) {
          strongConnect(edge.target);
          lowlink.set(node, Math.min(lowlink.get(node)!, lowlink.get(edge.target)!));
        } else if (onStack.has(edge.target)) {
          lowlink.set(node, Math.min(lowlink.get(node)!, index.get(edge.target)!));
        }
      }

      if (lowlink.get(node) === index.get(node)) {
        const component = new Set<string>();
        let w: string | undefined;
        while (stack.length > 0) {
          w = stack.pop()!;
          onStack.delete(w);
          component.add(w);
          if (w === node) break;
        }
        if (component.size > 0) {
          components.push(component);
        }
      }
    }

    for (const node of adj.keys()) {
      if (!index.has(node)) {
        strongConnect(node);
      }
    }

    return components;
  }

  // ===========================================================================
  // Path Reconstruction
  // ===========================================================================

  /**
   * Reconstruct a path from source to target using the predecessor map.
   */
  private reconstructPath(
    predecessors: Map<string, string | null>,
    target: string
  ): string[] {
    const path: string[] = [];
    let current: string | null = target;

    while (current !== null) {
      path.unshift(current);
      current = predecessors.get(current) || null;
    }

    return path;
  }

  // ===========================================================================
  // Analysis Utilities
  // ===========================================================================

  /**
   * Compute node centrality (degree-based). Returns nodes sorted by degree.
   * Ported from graphify-8's `god_nodes` in analyze.py.
   */
  nodeCentrality(topN = 10): Array<{ id: string; label: string; degree: number }> {
    const graph = this.builder.getGraph();
    const degrees = new Map<string, number>();

    for (const edge of graph.edges) {
      degrees.set(edge.source, (degrees.get(edge.source) || 0) + 1);
      degrees.set(edge.target, (degrees.get(edge.target) || 0) + 1);
    }

    const sorted = Array.from(degrees.entries())
      .map(([id, degree]) => ({
        id,
        label: graph.nodes.get(id)?.name || id,
        degree,
      }))
      .sort((a, b) => b.degree - a.degree);

    return sorted.slice(0, topN);
  }

  /**
   * Compute graph statistics.
   * Ported from graphify-8's `graph_stats` tool in serve.py.
   */
  getStats(): {
    nodeCount: number;
    edgeCount: number;
    avgDegree: number;
    density: number;
    componentCount: number;
  } {
    const graph = this.builder.getGraph();
    const nodeCount = graph.nodes.size;
    const edgeCount = graph.edges.length;
    const avgDegree = nodeCount > 0 ? (2 * edgeCount) / nodeCount : 0;
    const maxEdges = nodeCount * (nodeCount - 1);
    const density = maxEdges > 0 ? edgeCount / maxEdges : 0;
    const components = this.stronglyConnectedComponents();

    return {
      nodeCount,
      edgeCount,
      avgDegree,
      density,
      componentCount: components.length,
    };
  }

  /**
   * Compute the shortest dependency chain between two tasks/nodes.
   * Useful for understanding how one component depends on another.
   */
  dependencyChain(
    source: string,
    target: string,
    options?: ShortestPathOptions
  ): PathResult {
    return this.findShortestPath(source, target, {
      ...options,
      useAStar: options?.useAStar ?? false,
    });
  }
}

// ===========================================================================
// Factory
// ===========================================================================

export function createGraphEngine(builder: GraphBuilder): GraphEngine {
  return new GraphEngine(builder);
}
