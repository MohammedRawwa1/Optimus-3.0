/**
 * MCP Broker — Adapted from claude-peers-mcp-main/broker.ts
 *
 * Peer discovery and messaging broker for MIMO 2.6 agents.
 * Enables inter-agent communication via peer-to-peer messaging.
 */

export interface PeerInfo {
  id: string;
  name: string;
  agentId: string;
  status: 'online' | 'offline' | 'busy';
  capabilities: string[];
  lastSeen: string;
  metadata: Record<string, unknown>;
}

export interface PeerMessage {
  id: string;
  from: string;
  to: string;
  type: 'request' | 'response' | 'notification' | 'broadcast';
  payload: Record<string, unknown>;
  timestamp: string;
  correlationId?: string;
}

export class MCPBroker {
  private peers: Map<string, PeerInfo> = new Map();
  private messages: PeerMessage[] = [];
  private maxMessages: number;
  private subscriptions: Map<string, Set<(msg: PeerMessage) => void>> = new Map();

  constructor(maxMessages = 1000) {
    this.maxMessages = maxMessages;
  }

  /**
   * Register a peer
   */
  registerPeer(info: Omit<PeerInfo, 'lastSeen'>): PeerInfo {
    const peer: PeerInfo = {
      ...info,
      lastSeen: new Date().toISOString(),
    };
    this.peers.set(peer.id, peer);
    return peer;
  }

  /**
   * Unregister a peer
   */
  unregisterPeer(peerId: string): boolean {
    return this.peers.delete(peerId);
  }

  /**
   * Update peer heartbeat
   */
  heartbeat(peerId: string): void {
    const peer = this.peers.get(peerId);
    if (peer) {
      peer.lastSeen = new Date().toISOString();
    }
  }

  /**
   * Get a peer by ID
   */
  getPeer(peerId: string): PeerInfo | undefined {
    return this.peers.get(peerId);
  }

  /**
   * List all peers, optionally filtered
   */
  listPeers(filter?: { status?: string; capability?: string }): PeerInfo[] {
    let result = Array.from(this.peers.values());

    if (filter?.status) {
      result = result.filter((p) => p.status === filter.status);
    }
    if (filter?.capability) {
      result = result.filter((p) => p.capabilities.includes(filter.capability!));
    }

    return result;
  }

  /**
   * Send a message to a peer
   */
  sendMessage(message: Omit<PeerMessage, 'id' | 'timestamp'>): PeerMessage {
    const msg: PeerMessage = {
      ...message,
      id: `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      timestamp: new Date().toISOString(),
    };

    this.messages.push(msg);
    if (this.messages.length > this.maxMessages) {
      this.messages.shift();
    }

    // Notify subscribers
    if (msg.type === 'broadcast') {
      this.notifySubscribers('*', msg);
    } else {
      this.notifySubscribers(msg.to, msg);
    }

    return msg;
  }

  /**
   * Poll for undelivered messages
   */
  pollMessages(peerId: string): PeerMessage[] {
    return this.messages.filter(
      (m) => m.to === peerId || (m.type === 'broadcast' && m.from !== peerId)
    );
  }

  /**
   * Subscribe to messages for a peer
   */
  subscribe(peerId: string, handler: (msg: PeerMessage) => void): () => void {
    if (!this.subscriptions.has(peerId)) {
      this.subscriptions.set(peerId, new Set());
    }
    this.subscriptions.get(peerId)!.add(handler);

    return () => {
      this.subscriptions.get(peerId)?.delete(handler);
    };
  }

  /**
   * Get broker statistics
   */
  getStats(): { totalPeers: number; totalMessages: number; activePeers: number } {
    const now = Date.now();
    return {
      totalPeers: this.peers.size,
      totalMessages: this.messages.length,
      activePeers: Array.from(this.peers.values()).filter(
        (p) => now - new Date(p.lastSeen).getTime() < 30000
      ).length,
    };
  }

  /**
   * Clean up stale peers (no heartbeat in 60s)
   */
  pruneStalePeers(): string[] {
    const now = Date.now();
    const stale: string[] = [];

    for (const [id, peer] of this.peers) {
      if (now - new Date(peer.lastSeen).getTime() > 60000) {
        stale.push(id);
      }
    }

    for (const id of stale) {
      this.peers.delete(id);
    }

    return stale;
  }

  private notifySubscribers(peerId: string, message: PeerMessage): void {
    const handlers = this.subscriptions.get(peerId);
    if (handlers) {
      for (const handler of handlers) {
        try {
          handler(message);
        } catch (err) {
          console.error(`[MCPBroker] Error in subscriber handler:`, err);
        }
      }
    }
  }
}

export function createMCPBroker(): MCPBroker {
  return new MCPBroker();
}
