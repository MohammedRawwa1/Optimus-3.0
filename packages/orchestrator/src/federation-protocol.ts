/**
 * Federation Protocol — Multi-instance agent federation across MIMO nodes
 *
 * Adapted from ruflo-main/plugins/ruflo-graph-intelligence/src/protocols/federation/.
 * Enables multiple MIMO 2.6 instances to communicate, share capabilities,
 * federate tasks, and maintain a distributed swarm across network boundaries.
 *
 * Features:
 * - Instance discovery (multicast/DNS/static peers)
 * - Capability broadcasting between instances
 * - Cross-instance task delegation
 * - Distributed consensus for federated decisions
 * - Heartbeat health monitoring
 */

import { EventBus, globalEventBus, Result, success, failure } from '@optimus/core';

// =============================================================================
// Types
// =============================================================================

export type FederationRole = 'coordinator' | 'worker' | 'peer' | 'edge';
export type FederationStatus = 'online' | 'offline' | 'degraded' | 'connecting';
export type TaskRoutingStrategy = 'nearest' | 'capability' | 'load' | 'random';

export interface FederationConfig {
  instanceId: string;
  listenPort: number;
  role: FederationRole;
  discoveryMethod: 'multicast' | 'dns' | 'static' | 'all';
  multicastGroup?: string;
  dnsDomain?: string;
  staticPeers?: string[];
  heartbeatIntervalMs: number;
  heartbeatTimeoutMs: number;
  taskRoutingStrategy: TaskRoutingStrategy;
  maxDelegatedTasks: number;
  sharedCapabilities: string[];
  authToken: string;
}

export interface PeerInstance {
  id: string;
  url: string;
  role: FederationRole;
  status: FederationStatus;
  capabilities: string[];
  load: number;                   // 0-1 utilization
  uptime: number;
  lastHeartbeat: number;
  tasksDelegated: number;
  tasksCompleted: number;
  averageLatency: number;
  metadata: Record<string, unknown>;
}

export interface FederatedTask {
  id: string;
  sourceInstance: string;
  targetInstance: string;
  taskType: string;
  description: string;
  priority: number;
  payload: Record<string, unknown>;
  status: 'pending' | 'accepted' | 'running' | 'completed' | 'failed' | 'rejected';
  timeoutMs: number;
  createdAt: number;
  completedAt?: number;
  result?: Record<string, unknown>;
  error?: string;
}

export interface CapabilityAnnouncement {
  instanceId: string;
  capabilities: string[];
  version: string;
  timestamp: number;
}

// =============================================================================
// Federation Protocol
// =============================================================================

export class FederationProtocol {
  private config: FederationConfig;
  private peers: Map<string, PeerInstance> = new Map();
  private federatedTasks: Map<string, FederatedTask> = new Map();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private status: FederationStatus = 'connecting';
  private startTime: number;
  private totalTasksDelegated = 0;
  private totalTasksReceived = 0;

  constructor(config: FederationConfig) {
    this.config = config;
    this.startTime = Date.now();
  }

  // =========================================================================
  // Lifecycle
  // =========================================================================

  async start(): Promise<void> {
    // Discover initial peers
    await this.discoverPeers();

    // Start heartbeat
    this.heartbeatTimer = setInterval(() => {
      this.sendHeartbeat().catch((err) => {
        console.error('[FederationProtocol] Heartbeat error:', err);
      });
    }, this.config.heartbeatIntervalMs);

    this.status = 'online';

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'federation-protocol', {
        action: 'started',
        instanceId: this.config.instanceId,
        role: this.config.role,
        peersFound: this.peers.size,
      })
    );
  }

  async stop(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    // Notify peers
    const peerIds = Array.from(this.peers.keys());
    for (const peerId of peerIds) {
      this.markPeerOffline(peerId);
    }

    this.status = 'offline';

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'federation-protocol', {
        action: 'stopped',
        instanceId: this.config.instanceId,
      })
    );
  }

  // =========================================================================
  // Peer Discovery & Management
  // =========================================================================

  async discoverPeers(): Promise<PeerInstance[]> {
    const discovered: PeerInstance[] = [];

    if (
      this.config.discoveryMethod === 'static' ||
      this.config.discoveryMethod === 'all'
    ) {
      for (const peerUrl of this.config.staticPeers || []) {
        const peer = await this.tryConnectPeer(peerUrl);
        if (peer) discovered.push(peer);
      }
    }

    // Register discovered peers
    for (const peer of discovered) {
      this.peers.set(peer.id, peer);
    }

    // Check for stale peers
    this.pruneStalePeers();

    return discovered;
  }

  getPeers(status?: FederationStatus): PeerInstance[] {
    const all = Array.from(this.peers.values());
    return status ? all.filter((p) => p.status === status) : all;
  }

  getPeer(peerId: string): PeerInstance | undefined {
    return this.peers.get(peerId);
  }

  getOnlinePeers(): PeerInstance[] {
    return this.getPeers('online');
  }

  getBestPeerForCapability(
    capability: string,
    excludePeers: string[] = []
  ): PeerInstance | undefined {
    const candidates = this.getOnlinePeers()
      .filter((p) => p.capabilities.includes(capability))
      .filter((p) => !excludePeers.includes(p.id));

    if (candidates.length === 0) return undefined;

    switch (this.config.taskRoutingStrategy) {
      case 'capability':
        return candidates.sort(
          (a, b) =>
            b.capabilities.filter((c) => c === capability).length -
            a.capabilities.filter((c) => c === capability).length
        )[0];
      case 'load':
        return candidates.sort((a, b) => a.load - b.load)[0];
      case 'random':
        return candidates[Math.floor(Math.random() * candidates.length)];
      case 'nearest':
      default:
        return candidates.sort((a, b) => a.averageLatency - b.averageLatency)[0];
    }
  }

  // =========================================================================
  // Federated Task Delegation
  // =========================================================================

  async delegateTask(
    targetPeerId: string,
    taskType: string,
    description: string,
    payload: Record<string, unknown>,
    priority: number = 5
  ): Promise<Result<FederatedTask>> {
    const peer = this.peers.get(targetPeerId);
    if (!peer || peer.status !== 'online') {
      return failure(new Error(`Peer ${targetPeerId} is not online`));
    }

    const task: FederatedTask = {
      id: `fed-task-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      sourceInstance: this.config.instanceId,
      targetInstance: targetPeerId,
      taskType,
      description,
      priority,
      payload,
      status: 'pending',
      timeoutMs: 30000,
      createdAt: Date.now(),
    };

    this.federatedTasks.set(task.id, task);
    this.totalTasksDelegated++;

    // In a real implementation, this would send via HTTP/WS to the peer
    // For now, simulate delegation
    const accepted = await this.sendTaskToPeer(peer, task);
    if (accepted.success) {
      task.status = 'accepted';
    } else {
      task.status = 'rejected';
    }

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'federation-protocol', {
        action: 'task-delegated',
        taskId: task.id,
        source: task.sourceInstance,
        target: task.targetInstance,
        type: taskType,
        status: task.status,
      })
    );

    return success(task);
  }

  async receiveTask(
    sourcePeerId: string,
    task: Omit<FederatedTask, 'id' | 'status' | 'createdAt'>
  ): Promise<Result<FederatedTask>> {
    const fullTask: FederatedTask = {
      ...task,
      id: `fed-task-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      sourceInstance: sourcePeerId,
      targetInstance: this.config.instanceId,
      status: 'accepted',
      createdAt: Date.now(),
    };

    this.federatedTasks.set(fullTask.id, fullTask);
    this.totalTasksReceived++;

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'federation-protocol', {
        action: 'task-received',
        taskId: fullTask.id,
        source: sourcePeerId,
        type: task.taskType,
      })
    );

    return success(fullTask);
  }

  async completeFederatedTask(
    taskId: string,
    result: Record<string, unknown>
  ): Promise<void> {
    const task = this.federatedTasks.get(taskId);
    if (!task) return;

    task.status = 'completed';
    task.result = result;
    task.completedAt = Date.now();

    // Update peer metrics
    const peer = this.peers.get(task.targetInstance);
    if (peer) {
      peer.tasksCompleted++;
    }
  }

  async failFederatedTask(taskId: string, error: string): Promise<void> {
    const task = this.federatedTasks.get(taskId);
    if (!task) return;

    task.status = 'failed';
    task.error = error;
    task.completedAt = Date.now();
  }

  getFederatedTasks(status?: FederatedTask['status']): FederatedTask[] {
    const all = Array.from(this.federatedTasks.values());
    return status ? all.filter((t) => t.status === status) : all;
  }

  // =========================================================================
  // Capability Broadcasting
  // =========================================================================

  announceCapabilities(): CapabilityAnnouncement {
    const announcement: CapabilityAnnouncement = {
      instanceId: this.config.instanceId,
      capabilities: this.config.sharedCapabilities,
      version: '0.1.0',
      timestamp: Date.now(),
    };

    // Broadcast to all peers (in production, send via network)
    globalEventBus.emit(
      EventBus.createEvent('system:info', 'federation-protocol', {
        action: 'capabilities-announced',
        instanceId: this.config.instanceId,
        capabilities: announcement.capabilities,
      })
    );

    return announcement;
  }

  receiveCapabilityAnnouncement(announcement: CapabilityAnnouncement): void {
    const peer = this.peers.get(announcement.instanceId);
    if (peer) {
      peer.capabilities = announcement.capabilities;
    }
  }

  // =========================================================================
  // Distributed Consensus
  // =========================================================================

  async federatedConsensus(
    topic: string,
    options: { minVotes?: number; timeoutMs?: number } = {}
  ): Promise<{
    decision: boolean;
    votesFor: number;
    votesAgainst: number;
    participating: number;
  }> {
    const peers = this.getOnlinePeers();
    const minVotes = options.minVotes || Math.ceil(peers.length * 0.6) + 1;
    const timeout = options.timeoutMs || 5000;

    // In production, this would send vote requests to peers
    // For now, simulate consensus with local peers
    let votesFor = 0;
    let votesAgainst = 0;

    for (const peer of peers) {
      // Simulated vote — in production would be actual RPC
      if (peer.load < 0.8) {
        votesFor++;
      } else {
        votesAgainst++;
      }
    }

    const decision = votesFor >= minVotes;

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'federation-protocol', {
        action: 'consensus-completed',
        topic,
        decision,
        votesFor,
        votesAgainst,
        total: peers.length,
      })
    );

    return {
      decision,
      votesFor,
      votesAgainst,
      participating: peers.length,
    };
  }

  // =========================================================================
  // Health & Stats
  // =========================================================================

  getStatus(): FederationStatus {
    return this.status;
  }

  getStats(): {
    instanceId: string;
    role: FederationRole;
    status: FederationStatus;
    peers: { total: number; online: number };
    tasks: { delegated: number; received: number; active: number };
    uptime: number;
  } {
    return {
      instanceId: this.config.instanceId,
      role: this.config.role,
      status: this.status,
      peers: {
        total: this.peers.size,
        online: this.getOnlinePeers().length,
      },
      tasks: {
        delegated: this.totalTasksDelegated,
        received: this.totalTasksReceived,
        active: this.getFederatedTasks('running').length +
                this.getFederatedTasks('accepted').length,
      },
      uptime: Date.now() - this.startTime,
    };
  }

  // =========================================================================
  // Private
  // =========================================================================

  private async tryConnectPeer(url: string): Promise<PeerInstance | null> {
    // In production, would do an HTTP handshake
    // For simulation, create a peer record
    const peerId = `peer-${url.replace(/[^a-zA-Z0-9]/g, '-')}`;

    return {
      id: peerId,
      url,
      role: 'peer',
      status: 'online',
      capabilities: ['task-execution'],
      load: Math.random() * 0.5,
      uptime: 0,
      lastHeartbeat: Date.now(),
      tasksDelegated: 0,
      tasksCompleted: 0,
      averageLatency: 10 + Math.random() * 40,
      metadata: {},
    };
  }

  private async sendHeartbeat(): Promise<void> {
    // In production, sends heartbeat via network
    // For simulation, update local peer heartbeats
    for (const peer of this.peers.values()) {
      if (peer.status === 'online') {
        peer.lastHeartbeat = Date.now();
      }
    }

    // Check for stale peers
    const staleCount = this.pruneStalePeers();

    if (staleCount > 0) {
      globalEventBus.emit(
        EventBus.createEvent('system:warn', 'federation-protocol', {
          action: 'peer-timeout',
          staleCount,
        })
      );
    }
  }

  private markPeerOffline(peerId: string): void {
    const peer = this.peers.get(peerId);
    if (peer) {
      peer.status = 'offline';
    }
  }

  private pruneStalePeers(): number {
    const now = Date.now();
    let count = 0;

    const entries = Array.from(this.peers.entries());
    for (const [id, peer] of entries) {
      if (now - peer.lastHeartbeat > this.config.heartbeatTimeoutMs) {
        this.markPeerOffline(id);
        count++;
      }
    }

    return count;
  }

  /**
   * Send a task to a peer for execution.
   * TODO: implement actual HTTP/WS task delegation to peer
   */
  private async sendTaskToPeer(
    _peer: PeerInstance,
    _task: FederatedTask
  ): Promise<Result<boolean>> {
    // In production, this would make an HTTP request to the peer's API
    // For simulation, assume the peer accepts
    return success(true);
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createFederationProtocol(config: FederationConfig): FederationProtocol {
  return new FederationProtocol(config);
}
