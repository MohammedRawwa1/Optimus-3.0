/**
 * Graph MCP Bridge — Expose graph analysis as MCP tools
 *
 * Adapted from graphify-8/graphify/serve.py MCP tool bindings.
 * Bridges the @optimus/graph-reasoning package with the MCP server,
 * enabling agents to query the knowledge graph via natural language
 * and receive structured analysis results.
 *
 * Registered MCP Tools:
 * - graph_query: Query the graph with natural language
 * - graph_shortest_path: Find shortest path between nodes
 * - graph_analyze: Analyze graph structure (centrality, communities, cycles)
 * - graph_recommend: Get node recommendations based on content
 * - graph_stats: Get graph statistics
 */

import { GraphBuilder, GraphEngine, createGraphEngine, GraphNode, GraphEdge } from '@optimus/graph-reasoning';
import { EventBus, globalEventBus, Result, success, failure } from '@optimus/core';

// =============================================================================
// Types
// =============================================================================

export interface GraphMCPConfig {
  maxPathDepth: number;
  maxRecommendations: number;
  defaultTopK: number;
}

export interface GraphQueryRequest {
  query: string;
  seeds?: string[];
  maxDepth?: number;
  topK?: number;
}

export interface GraphQueryResponse {
  nodes: GraphNode[];
  edges: GraphEdge[];
  scores: Array<{ nodeId: string; score: number; reason: string }>;
  summary: string;
}

export interface GraphPathRequest {
  source: string;
  target: string;
  algorithm?: 'dijkstra' | 'astar';
  maxDepth?: number;
}

export interface GraphPathResponse {
  found: boolean;
  path: GraphNode[];
  edges: GraphEdge[];
  totalCost: number;
  hops: number;
}

export interface GraphAnalysisResponse {
  nodeCount: number;
  edgeCount: number;
  avgDegree: number;
  density: number;
  componentCount: number;
  hasCycles: boolean;
  criticalNodes: Array<{ nodeId: string; name: string; centrality: number }>;
}

export interface GraphRecommendation {
  nodeId: string;
  name: string;
  type: string;
  score: number;
  reason: string;
}

// =============================================================================
// Default Config
// =============================================================================

const DEFAULT_CONFIG: GraphMCPConfig = {
  maxPathDepth: 10,
  maxRecommendations: 10,
  defaultTopK: 5,
};

// =============================================================================
// Graph MCP Bridge
// =============================================================================

export class GraphMCPBridge {
  private config: GraphMCPConfig;
  private graphBuilder: GraphBuilder;
  private graphEngine: GraphEngine;
  private queryHistory: Array<{ query: string; resultCount: number }> = [];

  constructor(
    graphBuilder?: GraphBuilder,
    graphEngine?: GraphEngine,
    config?: Partial<GraphMCPConfig>
  ) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.graphBuilder = graphBuilder || new GraphBuilder('mcp-graph', 'default');
    this.graphEngine = graphEngine || createGraphEngine(this.graphBuilder);
  }

  // =========================================================================
  // MCP Tool: graph_query
  // =========================================================================

  /**
   * Query the knowledge graph with natural language or structured filters.
   * Returns relevant nodes, edges, and scored results.
   */
  async queryGraph(request: GraphQueryRequest): Promise<Result<GraphQueryResponse>> {
    try {
      const queryText = request.query.toLowerCase();
      const seeds = request.seeds || this.extractSeeds(queryText);
      const maxDepth = request.maxDepth || this.config.maxPathDepth;
      const topK = request.topK || this.config.defaultTopK;

      // BFS from seed nodes to find relevant context
      let reachableIds = new Set<string>();
      if (seeds.length > 0) {
        for (const seed of seeds) {
          const reached = this.graphEngine.reachableFrom(seed, maxDepth);
          for (const id of Array.from(reached)) {
            reachableIds.add(id);
          }
        }
      } else {
        const allNodes = this.getAllNodes();
        for (const n of allNodes) {
          reachableIds.add(n.id);
        }
      }

      const traversalNodes = this.getAllNodes().filter((n) => reachableIds.has(n.id));
      const traversalEdges = this.getAllEdges().filter(
        (e) => reachableIds.has(e.source) && reachableIds.has(e.target)
      );

      // Score nodes by relevance to the query
      const scores = this.scoreNodesByQuery(queryText, traversalNodes, topK);

      const sortedNodes = scores
        .sort((a, b) => b.score - a.score)
        .slice(0, topK)
        .map((s) => traversalNodes.find((n) => n.id === s.nodeId))
        .filter((n): n is GraphNode => n !== undefined);

      // Get relevant edges between scored nodes
      const relevantEdges = this.getEdgesBetween(
        sortedNodes.map((n) => n.id),
        traversalEdges
      );

      const summary = this.generateSummary(sortedNodes, traversalNodes.length);

      const response: GraphQueryResponse = {
        nodes: sortedNodes,
        edges: relevantEdges,
        scores: scores.slice(0, topK),
        summary,
      };

      this.queryHistory.push({ query: request.query, resultCount: sortedNodes.length });
      if (this.queryHistory.length > 100) this.queryHistory.shift();

      return success(response);
    } catch (err: any) {
      return failure(err);
    }
  }

  // =========================================================================
  // MCP Tool: graph_shortest_path
  // =========================================================================

  /**
   * Find the shortest path between two nodes in the graph.
   */
  async findPath(request: GraphPathRequest): Promise<Result<GraphPathResponse>> {
    try {
      const algorithm = request.algorithm || 'astar';
      const maxDepth = request.maxDepth || this.config.maxPathDepth;

      // Find all nodes matching source and target
      const allNodes = this.getAllNodes();
      const source = allNodes.find(
        (n) => n.id === request.source || n.name === request.source
      );
      const target = allNodes.find(
        (n) => n.id === request.target || n.name === request.target
      );

      if (!source) {
        return failure(new Error(`Source node not found: ${request.source}`));
      }
      if (!target) {
        return failure(new Error(`Target node not found: ${request.target}`));
      }

      const result = this.graphEngine.dependencyChain(source.id, target.id);

      const pathNodes = result.found
        ? result.path.map((id) => allNodes.find((n) => n.id === id)).filter((n): n is GraphNode => n !== undefined)
        : [];

      const pathEdges = this.getPathEdges(result.path);

      return success({
        found: result.found,
        path: pathNodes,
        edges: pathEdges,
        totalCost: result.found ? pathNodes.length : Infinity,
        hops: result.path.length,
      });
    } catch (err: any) {
      return failure(err);
    }
  }

  // =========================================================================
  // MCP Tool: graph_analyze
  // =========================================================================

  /**
   * Analyze the graph structure and return key metrics.
   */
  analyzeGraph(): GraphAnalysisResponse {
    const stats = this.graphEngine.getStats();
    const allNodes = this.getAllNodes();

    // Calculate centrality (simplified degree centrality)
    const degreeMap = new Map<string, number>();
    for (const node of allNodes) {
      degreeMap.set(node.id, 0);
    }
    const allEdges = this.getAllEdges();
    for (const edge of allEdges) {
      degreeMap.set(edge.source, (degreeMap.get(edge.source) || 0) + 1);
      degreeMap.set(edge.target, (degreeMap.get(edge.target) || 0) + 1);
    }

    const criticalNodes = Array.from(degreeMap.entries())
      .map(([nodeId, degree]) => {
        const node = allNodes.find((n) => n.id === nodeId);
        return {
          nodeId,
          name: node?.name || nodeId,
          centrality: stats.avgDegree > 0
            ? degree / (stats.avgDegree * stats.nodeCount)
            : 0,
        };
      })
      .sort((a, b) => b.centrality - a.centrality)
      .slice(0, 10);

    const hasCycles = this.graphEngine.topologicalSort().hasCycle;

    return {
      nodeCount: stats.nodeCount,
      edgeCount: stats.edgeCount,
      avgDegree: stats.avgDegree,
      density: stats.density,
      componentCount: stats.componentCount,
      hasCycles,
      criticalNodes,
    };
  }

  // =========================================================================
  // MCP Tool: graph_recommend
  // =========================================================================

  /**
   * Get node recommendations based on content similarity
   * or graph proximity to a given node.
   */
  getRecommendations(
    nodeId: string,
    topK?: number
  ): GraphRecommendation[] {
    const limit = topK || this.config.maxRecommendations;
    const allNodes = this.getAllNodes().filter((n) => n.id !== nodeId);

    // Score nodes by connectivity proximity to target node
    const scored = allNodes.map((node) => {
      const pathResult = this.graphEngine.dependencyChain(nodeId, node.id);
      const distance = pathResult.found ? pathResult.path.length : Infinity;
      const connectivityScore = distance < Infinity
        ? 1 / (distance + 1)
        : 0;

      return {
        nodeId: node.id,
        name: node.name,
        type: node.type,
        score: connectivityScore,
        reason: connectivityScore > 0
          ? `Connected via ${distance} hops`
          : 'No direct connection found',
      };
    });

    return scored
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  // =========================================================================
  // MCP Tool: graph_stats
  // =========================================================================

  /**
   * Get comprehensive graph statistics.
   */
  getGraphStats(): Record<string, unknown> {
    const analysis = this.analyzeGraph();
    const stats = this.graphEngine.getStats();

    return {
      ...analysis,
      totalPossibleEdges: (stats.nodeCount * (stats.nodeCount - 1)) / 2,
      queryHistorySize: this.queryHistory.length,
      mostQueried: this.getMostQueried(),
      topologyDensity: stats.edgeCount / Math.max(1, stats.nodeCount),
    };
  }

  // =========================================================================
  // Internal Graph Management
  // =========================================================================

  setGraph(graphBuilder: GraphBuilder): void {
    this.graphBuilder = graphBuilder;
    this.graphEngine = createGraphEngine(graphBuilder);
  }

  getGraphBuilder(): GraphBuilder {
    return this.graphBuilder;
  }

  getGraphEngine(): GraphEngine {
    return this.graphEngine;
  }

  clearQueryHistory(): void {
    this.queryHistory = [];
  }

  // =========================================================================
  // Private
  // =========================================================================

  private extractSeeds(query: string): string[] {
    // Extract potential node identifiers from query text
    const words = query.split(/\s+/).filter((w) => w.length > 3);

    // Find nodes whose name contains any query word
    const allNodes = this.getAllNodes();
    const candidates = new Set<string>();

    for (const node of allNodes) {
      const nodeName = node.name.toLowerCase();
      for (const word of words) {
        if (nodeName.includes(word) || word.includes(nodeName)) {
          candidates.add(node.id);
          break;
        }
      }
    }

    return Array.from(candidates).slice(0, 3);
  }

  private scoreNodesByQuery(
    query: string,
    nodes: GraphNode[],
    topK: number
  ): Array<{ nodeId: string; score: number; reason: string }> {
    const queryWords = new Set(
      query
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length > 2)
    );

    return nodes.map((node) => {
      let score = 0;
      const reasons: string[] = [];

      // Name match
      const nameWords = new Set(node.name.toLowerCase().split(/[\s\-_]+/));
      const nameOverlap = [...queryWords].filter((w) => nameWords.has(w)).length;
      if (nameOverlap > 0) {
        score += nameOverlap * 0.4;
        reasons.push(`Name matches ${nameOverlap} terms`);
      }

      // Type match
      if (queryWords.has(node.type.toLowerCase())) {
        score += 0.2;
        reasons.push('Type matches query');
      }

      // Metadata content match
      if (node.metadata) {
        const metaStr = JSON.stringify(node.metadata).toLowerCase();
        const metaMatches = [...queryWords].filter((w) => metaStr.includes(w)).length;
        if (metaMatches > 0) {
          score += metaMatches * 0.15;
          reasons.push(`Metadata matches ${metaMatches} terms`);
        }
      }

      return {
        nodeId: node.id,
        score: Math.min(1, score),
        reason: reasons.join('; ') || 'General relevance',
      };
    });
  }

  private getEdgesBetween(nodeIds: string[], allEdges: GraphEdge[]): GraphEdge[] {
    const nodeSet = new Set(nodeIds);
    return allEdges.filter(
      (e) => nodeSet.has(e.source) && nodeSet.has(e.target)
    );
  }

  private getPathEdges(nodeIds: string[]): GraphEdge[] {
    const allEdges = this.getAllEdges();
    const edges: GraphEdge[] = [];

    for (let i = 0; i < nodeIds.length - 1; i++) {
      const edge = allEdges.find(
        (e) => e.source === nodeIds[i] && e.target === nodeIds[i + 1]
      );
      if (edge) edges.push(edge);
    }

    return edges;
  }

  private getAllNodes(): GraphNode[] {
    try {
      const raw = this.graphBuilder.toJSON();
      const serialized = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (serialized && Array.isArray(serialized.nodes)) {
        return serialized.nodes as GraphNode[];
      }
    } catch {
      // GraphBuilder may not have nodes yet
    }
    return [];
  }

  private getAllEdges(): GraphEdge[] {
    try {
      const raw = this.graphBuilder.toJSON();
      const serialized = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (serialized && Array.isArray(serialized.edges)) {
        return serialized.edges as GraphEdge[];
      }
    } catch {
      // GraphBuilder may not have edges yet
    }
    return [];
  }

  private getAllNodesAndEdges(): { nodes: GraphNode[]; edges: GraphEdge[] } {
    return { nodes: this.getAllNodes(), edges: this.getAllEdges() };
  }

  private generateSummary(nodes: GraphNode[], totalNodes: number): string {
    const types = new Map<string, number>();
    for (const node of nodes) {
      types.set(node.type, (types.get(node.type) || 0) + 1);
    }

    const typeSummary = Array.from(types.entries())
      .map(([type, count]) => `${count} ${type}`)
      .join(', ');

    return `Found ${nodes.length} relevant nodes (scanned ${totalNodes} total). Types found: ${typeSummary || 'N/A'}.`;
  }

  private getMostQueried(): { query: string; count: number } {
    const freq = new Map<string, number>();
    for (const entry of this.queryHistory) {
      const key = entry.query.split(/\s+/).slice(0, 3).join(' ');
      freq.set(key, (freq.get(key) || 0) + 1);
    }

    return Array.from(freq.entries())
      .map(([query, count]) => ({ query, count }))
      .sort((a, b) => b.count - a.count)[0] || { query: '', count: 0 };
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createGraphMCPBridge(
  graphBuilder?: GraphBuilder,
  graphEngine?: GraphEngine,
  config?: Partial<GraphMCPConfig>
): GraphMCPBridge {
  return new GraphMCPBridge(graphBuilder, graphEngine, config);
}
