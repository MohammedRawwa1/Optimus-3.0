import { describe, it, expect } from 'vitest';
import { GraphMCPBridge, createGraphMCPBridge } from './graph-mcp-bridge.js';
import { GraphBuilder } from '@optimus/graph-reasoning';

describe('GraphMCPBridge', () => {
  it('should create with factory function', () => {
    const bridge = createGraphMCPBridge();
    expect(bridge).toBeDefined();
  });

  it('should create with graph builder', () => {
    const builder = new GraphBuilder('test', 'test-graph');
    const bridge = createGraphMCPBridge(builder);
    expect(bridge).toBeDefined();
  });

  it('should analyze empty graph', () => {
    const bridge = createGraphMCPBridge();
    const analysis = bridge.analyzeGraph();
    expect(analysis.nodeCount).toBe(0);
    expect(analysis.edgeCount).toBe(0);
    expect(analysis.hasCycles).toBe(false);
  });

  it('should get graph stats', () => {
    const bridge = createGraphMCPBridge();
    const stats = bridge.getGraphStats();
    expect(stats).toBeDefined();
    expect(typeof stats.nodeCount).toBe('number');
  });

  it('should get recommendations for empty graph', () => {
    const bridge = createGraphMCPBridge();
    const recs = bridge.getRecommendations('nonexistent-node');
    expect(Array.isArray(recs)).toBe(true);
    expect(recs.length).toBe(0);
  });

  it('should set graph and clear history', () => {
    const builder = new GraphBuilder('test', 'test-graph');
    const bridge = createGraphMCPBridge();
    bridge.setGraph(builder);
    bridge.clearQueryHistory();
    expect(bridge.getGraphBuilder()).toBe(builder);
  });
});
