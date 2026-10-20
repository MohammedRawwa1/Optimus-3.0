// =============================================================================
// Graph Algorithm Types — Ported from graphify-8
// =============================================================================

/** Weighted graph edge for Dijkstra and A* */
export interface WeightedEdge {
  source: string;
  target: string;
  weight: number;
  label?: string;
}

/** Result of a shortest-path search */
export interface PathResult {
  path: string[];
  totalWeight: number;
  hops: number;
  found: boolean;
}

/** Result of topological sort */
export interface TopologicalSortResult {
  sorted: string[];
  hasCycle: boolean;
  cycle?: string[];
}

/** Options for shortest path search */
export interface ShortestPathOptions {
  /** Maximum number of hops */
  maxHops?: number;
  /** Whether to use A* (requires heuristic) */
  useAStar?: boolean;
  /** Heuristic function for A* (estimated cost from node to goal) */
  heuristic?: (node: string, goal: string) => number;
}

/** Options for Dijkstra */
export interface DijkstraOptions {
  /** Maximum number of hops */
  maxHops?: number;
  /** Target node — if provided, stops early when found */
  target?: string;
}

/** A node in the priority queue for Dijkstra/A* */
export interface PriorityNode {
  id: string;
  /** Cumulative distance from source */
  distance: number;
  /** Estimated total distance (distance + heuristic) — used for A* */
  estimated?: number;
}

/** Edge type for the adjacency list */
export interface AdjacencyEntry {
  target: string;
  weight: number;
  label?: string;
}

/** Graph adjacency list — maps node ID to its outgoing edges */
export type AdjacencyList = Map<string, AdjacencyEntry[]>;

/** Result of a single Dijkstra run — distances + predecessor map */
export interface DijkstraResult {
  distances: Map<string, number>;
  predecessors: Map<string, string | null>;
}
