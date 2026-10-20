/**
 * Graph Query Engine — Adapted from graphify-8/serve.py
 *
 * Natural language querying over dependency graphs using
 * BFS/DFS traversal with term scoring and context filtering.
 */

import { GraphBuilder, GraphNode, GraphEdge, DependencyGraph } from './graph-builder.js';

const STOPWORDS = new Set([
  'how', 'what', 'why', 'when', 'where', 'which', 'who',
  'does', 'did', 'is', 'are', 'was', 'were', 'be',
  'can', 'could', 'should', 'would', 'will', 'shall',
  'has', 'have', 'had', 'the', 'and', 'but', 'not', 'for',
  'that', 'this', 'these', 'those', 'there', 'here',
  'its', 'their', 'them', 'they', 'about', 'any', 'all', 'some',
  'work', 'works', 'working',
]);

const EXACT_MATCH_BONUS = 1000;
const PREFIX_MATCH_BONUS = 100;
const SUBSTRING_MATCH_BONUS = 1;
const SOURCE_MATCH_BONUS = 0.5;

export interface QueryOptions {
  mode?: 'bfs' | 'dfs';
  depth?: number;
  tokenBudget?: number;
  contextFilters?: string[];
}

export interface QueryResult {
  header: string;
  nodes: Array<{ id: string; label: string; score: number; filePath: string }>;
  edges: string[];
  totalNodes: number;
}

export class GraphQueryEngine {
  private builder: GraphBuilder;

  constructor(builder: GraphBuilder) {
    this.builder = builder;
  }

  /**
   * Query the graph with natural language
   */
  query(question: string, options: QueryOptions = {}): QueryResult {
    const mode = options.mode || 'bfs';
    const depth = options.depth || 3;
    const maxBudget = options.tokenBudget || 2000;
    const graph = this.builder.getGraph();

    const terms = this.tokenize(question);
    const scored = this.scoreNodes(graph, terms);
    const seeds = this.pickSeeds(scored);

    if (seeds.length === 0) {
      return { header: 'No matching nodes found.', nodes: [], edges: [], totalNodes: 0 };
    }

    const { visited, edges } = mode === 'dfs'
      ? this.dfs(graph, seeds, depth)
      : this.bfs(graph, seeds, depth);

    let nodeList = this.renderNodes(graph, visited, seeds, scored);
    let edgeList = this.renderEdges(graph, edges);

    // Enforce token budget: rough estimate of 1 node = ~50 chars
    const nodeCharsUsed = nodeList.reduce((acc, n) => acc + n.id.length + n.label.length + n.filePath.length, 0);
    const edgeCharsUsed = edgeList.reduce((acc, e) => acc + e.length, 0);
    if (nodeCharsUsed + edgeCharsUsed > maxBudget) {
      // Project proportionally
      const budgetForNodes = Math.floor(maxBudget * 0.7);
      const budgetForEdges = maxBudget - budgetForNodes;

      let nodeChars = 0;
      const truncatedNodes: typeof nodeList = [];
      for (const n of nodeList) {
        const charCount = n.id.length + n.label.length + n.filePath.length;
        if (nodeChars + charCount <= budgetForNodes) {
          truncatedNodes.push(n);
          nodeChars += charCount;
        } else break;
      }

      let edgeChars = 0;
      const truncatedEdges: string[] = [];
      for (const e of edgeList) {
        if (edgeChars + e.length <= budgetForEdges) {
          truncatedEdges.push(e);
          edgeChars += e.length;
        } else break;
      }

      nodeList = truncatedNodes;
      edgeList = truncatedEdges;
    }

    return {
      header: `Traversal: ${mode.toUpperCase()} depth=${depth} | Seeds: ${seeds.join(', ')} | ${visited.size} nodes found | Budget: ${maxBudget} chars`,
      nodes: nodeList,
      edges: edgeList,
      totalNodes: visited.size,
    };
  }

  /**
   * Find a node by label
   */
  findNode(label: string): GraphNode | undefined {
    const graph = this.builder.getGraph();
    const term = label.toLowerCase().trim();
    for (const [id, node] of graph.nodes) {
      if (node.name.toLowerCase() === term || id.toLowerCase() === term) return node;
    }
    for (const [id, node] of graph.nodes) {
      if (node.name.toLowerCase().includes(term) || id.toLowerCase().includes(term)) return node;
    }
    return undefined;
  }

  /**
   * Tokenize a question into searchable terms
   */
  private tokenize(question: string): string[] {
    const terms = question.toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter(t => t.length > 2 && !STOPWORDS.has(t));
    return [...new Set(terms)];
  }

  /**
   * Score all nodes against query terms
   */
  private scoreNodes(graph: DependencyGraph, terms: string[]): Array<[number, string, string]> {
    const scored: Array<[number, string, string]> = [];
    const joined = terms.join(' ');

    for (const [id, node] of graph.nodes) {
      const label = node.name.toLowerCase();
      const source = node.filePath.toLowerCase();
      let score = 0;

      // Full-query match
      if (joined === label || joined === id.toLowerCase()) {
        score += EXACT_MATCH_BONUS * 10;
      } else if (label.startsWith(joined)) {
        score += PREFIX_MATCH_BONUS * 10;
      }

      // Per-term matching
      for (const term of terms) {
        if (term === label) score += EXACT_MATCH_BONUS;
        else if (label.startsWith(term)) score += PREFIX_MATCH_BONUS;
        else if (label.includes(term)) score += SUBSTRING_MATCH_BONUS;
        if (source.includes(term)) score += SOURCE_MATCH_BONUS;
      }

      if (score > 0) scored.push([score, id, node.name]);
    }

    scored.sort((a, b) => b[0] - a[0]);
    return scored;
  }

  /**
   * Pick seed nodes from scored results
   */
  private pickSeeds(scored: Array<[number, string, string]>, maxK = 3): string[] {
    if (scored.length === 0) return [];
    const topScore = scored[0][0];
    const seeds: string[] = [];
    for (const [score, id] of scored) {
      if (seeds.length >= maxK) break;
      if (seeds.length > 0 && score < topScore * 0.2) break;
      seeds.push(id);
    }
    return seeds;
  }

  /**
   * BFS traversal from seed nodes
   */
  private bfs(graph: DependencyGraph, seeds: string[], depth: number): { visited: Set<string>; edges: string[] } {
    const visited = new Set<string>(seeds);
    const edges: string[] = [];
    let frontier = new Set(seeds);

    for (let d = 0; d < depth; d++) {
      const next: Set<string> = new Set();
      for (const nodeId of frontier) {
        const deps = this.builder.findDependencies(nodeId);
        const depBy = this.builder.findDependents(nodeId);
        for (const dep of [...deps, ...depBy]) {
          if (!visited.has(dep.id)) {
            next.add(dep.id);
            edges.push(`${nodeId} -> ${dep.id}`);
          }
        }
      }
      for (const n of next) visited.add(n);
      frontier = next;
    }

    return { visited, edges };
  }

  /**
   * DFS traversal from seed nodes
   */
  private dfs(graph: DependencyGraph, seeds: string[], depth: number): { visited: Set<string>; edges: string[] } {
    const visited = new Set<string>();
    const edges: string[] = [];
    const stack: Array<[string, number]> = seeds.map(s => [s, 0]);

    while (stack.length > 0) {
      const [nodeId, d] = stack.pop()!;
      if (visited.has(nodeId) || d > depth) continue;
      visited.add(nodeId);

      const deps = this.builder.findDependencies(nodeId);
      const depBy = this.builder.findDependents(nodeId);
      for (const dep of [...deps, ...depBy]) {
        if (!visited.has(dep.id)) {
          stack.push([dep.id, d + 1]);
          edges.push(`${nodeId} -> ${dep.id}`);
        }
      }
    }

    return { visited, edges };
  }

  private renderNodes(graph: DependencyGraph, visited: Set<string>, seeds: string[], scored: Array<[number, string, string]>): Array<{ id: string; label: string; score: number; filePath: string }> {
    const scoreMap = new Map(scored.map(([s, id]) => [id, s]));
    const seedSet = new Set(seeds);
    const ordered = [...visited].sort((a, b) => {
      if (seedSet.has(a) && !seedSet.has(b)) return -1;
      if (!seedSet.has(a) && seedSet.has(b)) return 1;
      return (scoreMap.get(b) || 0) - (scoreMap.get(a) || 0);
    });

    return ordered.map(id => {
      const node = graph.nodes.get(id);
      return {
        id,
        label: node?.name || id,
        score: scoreMap.get(id) || 0,
        filePath: node?.filePath || '',
      };
    });
  }

  private renderEdges(graph: DependencyGraph, edges: string[]): string[] {
    return [...new Set(edges)];
  }
}

export function createGraphQueryEngine(builder: GraphBuilder): GraphQueryEngine {
  return new GraphQueryEngine(builder);
}
