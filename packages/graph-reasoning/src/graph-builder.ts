/**
 * Graph Builder — Adapted from graphify-8
 */

export interface GraphNode {
  id: string;
  type: 'file' | 'function' | 'class' | 'module' | 'variable' | 'import';
  name: string;
  filePath: string;
  metadata: Record<string, unknown>;
}

export interface GraphEdge {
  source: string;
  target: string;
  type: 'imports' | 'calls' | 'extends' | 'implements' | 'contains' | 'references' | 'depends_on' | 'custom';
  metadata?: Record<string, unknown>;
}

export interface DependencyGraph {
  nodes: Map<string, GraphNode>;
  edges: GraphEdge[];
  metadata: {
    name: string;
    totalNodes: number;
    totalEdges: number;
    language: string;
    builtAt: string;
  };
}

export class GraphBuilder {
  private graph: DependencyGraph;
  constructor(name: string, language: string) {
    this.graph = { nodes: new Map(), edges: [], metadata: { name, totalNodes: 0, totalEdges: 0, language, builtAt: new Date().toISOString() } };
  }
  addNode(node: GraphNode): void { this.graph.nodes.set(node.id, node); this.graph.metadata.totalNodes = this.graph.nodes.size; }
  addEdge(edge: GraphEdge): void { this.graph.edges.push(edge); this.graph.metadata.totalEdges = this.graph.edges.length; }
  getNode(id: string): GraphNode | undefined { return this.graph.nodes.get(id); }
  getEdges(from?: string, type?: string): GraphEdge[] {
    let edges = this.graph.edges;
    if (from) edges = edges.filter((e) => e.source === from);
    if (type) edges = edges.filter((e) => e.type === type);
    return edges;
  }
  findDependents(nodeId: string): GraphNode[] { return this.getEdges(undefined, undefined).filter(e => e.target === nodeId).map(e => this.graph.nodes.get(e.source)).filter((n): n is GraphNode => n !== undefined); }
  findDependencies(nodeId: string): GraphNode[] { return this.getEdges(nodeId).map(e => this.graph.nodes.get(e.target)).filter((n): n is GraphNode => n !== undefined); }
  getGraph(): DependencyGraph { return this.graph; }
  toJSON(): string { return JSON.stringify({ nodes: Array.from(this.graph.nodes.values()), edges: this.graph.edges, metadata: this.graph.metadata }, null, 2); }
}
