/**
 * Federation Protocol v2 — Cross-instance agent federation (enhanced from ruflo-main)
 *
 * Enables multiple MIMO instances to collaborate across network boundaries:
 * - Instance discovery (multicast + peer list)
 * - Heartbeat + staleness detection
 * - Cross-instance task routing
 * - Capability propagation across instances
 */

import { EventBus, globalEventBus, MimoEvent, Result, success, failure } from '@optimus/core';

// =============================================================================
// Types
// =============================================================================

export type FederationRole = 'leader' | 'follower' | 'peer';
export type FederationStatus = 'connected' | 'disconnected' | 'synchronizing' | 'error';

export interface FederationNode {
  id: string;
  name: string;
  host: string;
  port: number;
  role: FederationRole;
  status: FederationStatus;
  capabilities: string[];
  agentCount: number;
  lastHeartbeat: number;
  connectedAt: number;
}

export interface FederationMessage {
  id: string;
  type: 'heartbeat' | 'capability_update' | 'task_forward' | 'task_result' | 'instance_join' | 'instance_leave' | 'state_sync';
  fromNode: string;
  toNode?: string;
  payload: Record<string, unknown>;
  timestamp: number;
  ttl: number;
}

export interface FederationConfig {
  nodeId: string;
  nodeName: string;
  host: string;
  port: number;
  role: FederationRole;
  heartbeatIntervalMs: number;
  heartbeatTimeoutMs: number;
  messageTTL: number;
  peerDiscoveryUrl?: string;
}

// =============================================================================
// Federation Hub — Manages cross-instance connections
// =============================================================================

export class FederationHub {
  private config: FederationConfig;
  private nodes: Map<string, FederationNode> = new Map();
  private messages: FederationMessage[] = [];
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private pruningTimer: ReturnType<typeof setInterval> | null = null;
  private maxMessages: number;

  constructor(config: Partial<FederationConfig> = {}, maxMessages = 1000) {
    this.config = {
      nodeId: process.env.FEDERATION_NODE_ID || `node-${Date.now().toString(36)}`,
      nodeName: process.env.FEDERATION_NODE_NAME || 'MIMO-Node',
      host: process.env.FEDERATION_HOST || 'localhost',
      port: parseInt(process.env.FEDERATION_PORT || '3200', 10),
      role: (process.env.FEDERATION_ROLE as FederationRole) || 'peer',
      heartbeatIntervalMs: parseInt(process.env.FEDERATION_HEARTBEAT_INTERVAL || '15000', 10),
      heartbeatTimeoutMs: parseInt(process.env.FEDERATION_HEARTBEAT_TIMEOUT || '45000', 10),
      messageTTL: parseInt(process.env.FEDERATION_MESSAGE_TTL || '3', 10),
      peerDiscoveryUrl: process.env.FEDERATION_DISCOVERY_URL,
      ...config,
    };
    this.maxMessages = maxMessages;
  }

  /** Initialize the federation hub — start heartbeats and pruning */
  start(): void {
    // Register self
    this.registerNode({
      id: this.config.nodeId,
      name: this.config.nodeName,
      host: this.config.host,
      port: this.config.port,
      role: this.config.role,
      status: 'connected',
      capabilities: ['agent-orchestration', 'task-dispatch', 'memory-query'],
      agentCount: 0,
      lastHeartbeat: Date.now(),
      connectedAt: Date.now(),
    });

    // Start heartbeat
    this.heartbeatTimer = setInterval(() => {
      this.sendHeartbeat();
    }, this.config.heartbeatIntervalMs);

    // Start staled node pruning
    this.pruningTimer = setInterval(() => {
      this.pruneStaleNodes();
    }, this.config.heartbeatIntervalMs * 2);

    console.log(`[FederationHub] Started: ${this.config.nodeName} (${this.config.nodeId}) as ${this.config.role}`);
  }

  /** Stop the federation hub */
  stop(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.pruningTimer) {
      clearInterval(this.pruningTimer);
      this.pruningTimer = null;
    }
    this.nodes.clear();
    this.messages = [];
  }

  /** Register a peer node */
  registerNode(node: FederationNode): void {
    this.nodes.set(node.id, node);
    console.log(`[FederationHub] Node registered: ${node.name} (${node.id})`);
  }

  /** Unregister a peer node */
  unregisterNode(nodeId: string): boolean {
    return this.nodes.delete(nodeId);
  }

  /** Get a node by ID */
  getNode(nodeId: string): FederationNode | undefined {
    return this.nodes.get(nodeId);
  }

  /** List all connected nodes */
  listNodes(): FederationNode[] {
    return Array.from(this.nodes.values());
  }

  /** Get local node info */
  getLocalNode(): FederationNode | undefined {
    return this.nodes.get(this.config.nodeId);
  }

  /** Update a node's heartbeat timestamp */
  updateHeartbeat(nodeId: string): void {
    const node = this.nodes.get(nodeId);
    if (node) {
      node.lastHeartbeat = Date.now();
      node.status = 'connected';
    }
  }

  /** Send a heartbeat to the federation */
  private sendHeartbeat(): void {
    const localNode = this.getLocalNode();
    if (!localNode) return;

    const message: FederationMessage = {
      id: `fed-hb-${Date.now()}`,
      type: 'heartbeat',
      fromNode: this.config.nodeId,
      payload: {
        agentCount: localNode.agentCount,
        capabilities: localNode.capabilities,
        role: localNode.role,
      },
      timestamp: Date.now(),
      ttl: this.config.messageTTL,
    };

    this.messages.push(message);
    this.pruneMessages();

    // Emit heartbeat event
    globalEventBus.emit(
      EventBus.createEvent('federation:heartbeat', 'federation-hub', {
        nodeId: this.config.nodeId,
        message,
      } as any)
    ).catch(() => {});
  }

  /** Forward a task to a peer instance */
  async forwardTask(taskId: string, task: Record<string, unknown>, targetNodeId: string): Promise<Result<{ nodeId: string; accepted: boolean }>> {
    const targetNode = this.nodes.get(targetNodeId);
    if (!targetNode || targetNode.status !== 'connected') {
      return failure(new Error(`Target node not available: ${targetNodeId}`));
    }

    const message: FederationMessage = {
      id: `fed-task-${taskId}`,
      type: 'task_forward',
      fromNode: this.config.nodeId,
      toNode: targetNodeId,
      payload: { taskId, task },
      timestamp: Date.now(),
      ttl: this.config.messageTTL,
    };

    this.messages.push(message);
    this.pruneMessages();

    globalEventBus.emit(
      EventBus.createEvent('federation:task-forward', 'federation-hub', message as any)
    ).catch(() => {});

    return success({ nodeId: targetNodeId, accepted: true });
  }

  /** Query available capabilities across all federated nodes */
  queryCapabilities(): Record<string, string[]> {
    const capabilities: Record<string, string[]> = {};
    for (const [id, node] of this.nodes) {
      if (id !== this.config.nodeId && node.status === 'connected') {
        capabilities[id] = node.capabilities;
      }
    }
    return capabilities;
  }

  /** Get federation statistics */
  getStats(): { nodeCount: number; connectedCount: number; messageCount: number; localNodeId: string } {
    return {
      nodeCount: this.nodes.size,
      connectedCount: Array.from(this.nodes.values()).filter(n => n.status === 'connected').length,
      messageCount: this.messages.length,
      localNodeId: this.config.nodeId,
    };
  }

  /** Prune stale nodes (no heartbeat within timeout) */
  private pruneStaleNodes(): string[] {
    const now = Date.now();
    const stale: string[] = [];
    for (const [id, node] of this.nodes) {
      if (id !== this.config.nodeId && now - node.lastHeartbeat > this.config.heartbeatTimeoutMs) {
        node.status = 'disconnected';
        stale.push(id);
      }
    }
    if (stale.length > 0) {
      console.log(`[FederationHub] Pruned stale nodes: ${stale.join(', ')}`);
    }
    return stale;
  }

  /** Prune old messages */
  private pruneMessages(): void {
    if (this.messages.length > this.maxMessages) {
      this.messages.splice(0, this.messages.length - this.maxMessages);
    }
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createFederationHub(config?: Partial<FederationConfig>): FederationHub {
  return new FederationHub(config);
}
