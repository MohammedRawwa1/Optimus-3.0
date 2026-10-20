/**
 * WebSocket Transport — MIMO 3.0 Enhanced
 *
 * WebSocket transport for MCP communication with native WS support,
 * heartbeat/ping-pong, connection management, and real-time
 * agent swarm event streaming.
 *
 * MIMO 3.0 additions:
 * - Channel-based subscriptions (agents can subscribe to specific event types)
 * - Real-time agent event streaming (task progress, status changes, errors)
 * - Client type identification (dashboard, agent, external tool)
 * - Per-client event filters
 * - Connection health metrics for 300+ concurrent clients
 *
 * Adapted from:
 * - ruflo-main/v3/mcp/transport/websocket.ts (base)
 * - UPGRADE-PLAN-2026.md Section 3, Phase 0.5
 */

import { EventEmitter } from 'events';
import * as http from 'http';
import { WebSocketServer, WebSocket, RawData } from 'ws';

export interface WebSocketTransportConfig {
  host: string;
  port: number;
  path?: string;
  maxConnections?: number;
  heartbeatInterval?: number;
  /** Enable real-time agent event streaming channels */
  enableAgentStreaming?: boolean;
  /** Max event queue size per client before backpressure applies */
  maxEventQueuePerClient?: number;
}

export type ClientType = 'dashboard' | 'agent' | 'external-tool' | 'unknown';

interface ClientInfo {
  id: string;
  ws: WebSocket;
  isAlive: boolean;
  clientType: ClientType;
  /** Subscribed event channels for agent streaming */
  subscribedChannels: Set<string>;
  /** Event filters (only receive events matching these patterns) */
  eventFilters: Array<(event: AgentStreamEvent) => boolean>;
  /** Queued events for backpressure management */
  eventQueue: AgentStreamEvent[];
  connectedAt: number;
  lastActivity: number;
}

export interface AgentStreamEvent {
  type: 'agent:status' | 'agent:task' | 'agent:error' | 'swarm:progress' | 'swarm:phase' | 'task:progress' | 'system:metric';
  channel: string;
  timestamp: number;
  data: Record<string, unknown>;
}

export interface WebSocketTransportMetrics {
  totalConnections: number;
  activeConnections: number;
  totalMessagesReceived: number;
  totalMessagesSent: number;
  totalEventsStreamed: number;
  connectedClients: Array<{ id: string; type: ClientType; channels: string[]; connectedFor: number }>;
}

export class WebSocketTransport extends EventEmitter {
  public readonly type = 'websocket' as const;
  private httpServer?: http.Server;
  private wss?: WebSocketServer;
  private clients: Map<string, ClientInfo> = new Map();
  private running = false;
  private heartbeatTimer?: NodeJS.Timeout;
  private clientCounter = 0;
  private requestHandler?: (msg: Record<string, unknown>) => Promise<Record<string, unknown> | void>;
  private messagesReceived = 0;
  private messagesSent = 0;
  private eventsStreamed = 0;

  constructor(private config: WebSocketTransportConfig) {
    super();
  }

  async start(): Promise<void> {
    if (this.running) throw new Error('WebSocket transport already running');

    this.httpServer = http.createServer();
    this.wss = new WebSocketServer({
      server: this.httpServer,
      path: this.config.path || '/ws',
      maxPayload: 1024 * 1024, // 1MB max message size
    });

    this.wss.on('connection', (ws, req) => {
      this.handleConnection(ws, req);
    });

    this.wss.on('error', (err) => {
      this.emit('error', err);
    });

    return new Promise((resolve) => {
      this.httpServer!.listen(this.config.port, this.config.host, () => {
        this.running = true;
        this.startHeartbeat();
        this.emit('started', `ws://${this.config.host}:${this.config.port}${this.config.path || '/ws'}`);
        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    if (!this.running) return;
    this.running = false;

    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);

    // Close all client connections gracefully
    for (const c of this.clients.values()) {
      c.ws.close(1000, 'Server shutting down');
    }
    this.clients.clear();

    this.wss?.close();
    return new Promise((resolve) => {
      this.httpServer?.close(() => resolve());
    });
  }

  onRequest(handler: (msg: Record<string, unknown>) => Promise<Record<string, unknown> | void>): void {
    this.requestHandler = handler;
  }

  async broadcast(message: Record<string, unknown>): Promise<void> {
    const json = JSON.stringify(message);
    for (const c of this.clients.values()) {
      if (c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(json);
        this.messagesSent++;
      }
    }
  }

  // =========================================================================
  // MIMO 3.0: Real-Time Agent Event Streaming
  // =========================================================================

  /**
   * Stream an agent event to all subscribed clients.
   * Clients filter which channels they receive via subscribeChannel().
   */
  streamAgentEvent(event: AgentStreamEvent): void {
    this.eventsStreamed++;

    for (const client of this.clients.values()) {
      if (client.ws.readyState !== WebSocket.OPEN) continue;

      // Check if client is subscribed to this channel
      if (!client.subscribedChannels.has(event.channel) &&
          !client.subscribedChannels.has('*')) {
        continue;
      }

      // Apply client-side event filters
      if (client.eventFilters.length > 0) {
        const passes = client.eventFilters.some(fn => fn(event));
        if (!passes) continue;
      }

      // Check backpressure: if event queue is full, drop oldest
      if (this.config.maxEventQueuePerClient &&
          client.eventQueue.length >= this.config.maxEventQueuePerClient) {
        client.eventQueue.shift();
      }

      // Send directly if possible, otherwise queue
      try {
        const json = JSON.stringify({
          type: 'event',
          channel: event.channel,
          payload: event,
        });
        client.ws.send(json);
        this.messagesSent++;
      } catch {
        // Client might be closing — queue for retry
        client.eventQueue.push(event);
      }
    }
  }

  /**
   * Stream a swarm progress update to all dashboard clients.
   */
  streamSwarmProgress(data: {
    swarmId: string;
    phase: string;
    agentsActive: number;
    agentsTotal: number;
    tasksCompleted: number;
    tasksTotal: number;
    progress: number; // 0–1
  }): void {
    this.streamAgentEvent({
      type: 'swarm:progress',
      channel: `swarm:${data.swarmId}`,
      timestamp: Date.now(),
      data: data as unknown as Record<string, unknown>,
    });
  }

  /**
   * Stream an agent status change to subscribed clients.
   */
  streamAgentStatus(data: {
    agentId: string;
    status: string;
    currentTask?: string;
    swarmId: string;
  }): void {
    this.streamAgentEvent({
      type: 'agent:status',
      channel: `agent:${data.agentId}`,
      timestamp: Date.now(),
      data: data as unknown as Record<string, unknown>,
    });

    // Also broadcast to swarm channel
    this.streamAgentEvent({
      type: 'agent:status',
      channel: `swarm:${data.swarmId}`,
      timestamp: Date.now(),
      data: data as unknown as Record<string, unknown>,
    });
  }

  /**
   * Stream a system metric to all monitoring clients.
   */
  streamMetric(data: {
    name: string;
    value: number;
    unit: string;
    timestamp: number;
  }): void {
    this.streamAgentEvent({
      type: 'system:metric',
      channel: 'metrics',
      timestamp: data.timestamp,
      data: data as unknown as Record<string, unknown>,
    });
  }

  // =========================================================================
  // Client Management
  // =========================================================================

  /**
   * Send a message to a specific client
   */
  async sendToClient(clientId: string, message: Record<string, unknown>): Promise<boolean> {
    const client = this.clients.get(clientId);
    if (!client || client.ws.readyState !== WebSocket.OPEN) return false;

    try {
      client.ws.send(JSON.stringify(message));
      this.messagesSent++;
      client.lastActivity = Date.now();
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Get client IDs by type
   */
  getClientsByType(type: ClientType): string[] {
    const ids: string[] = [];
    for (const [id, client] of this.clients) {
      if (client.clientType === type) {
        ids.push(id);
      }
    }
    return ids;
  }

  /**
   * Get transport metrics
   */
  getMetrics(): WebSocketTransportMetrics {
    const now = Date.now();
    return {
      totalConnections: this.clientCounter,
      activeConnections: this.clients.size,
      totalMessagesReceived: this.messagesReceived,
      totalMessagesSent: this.messagesSent,
      totalEventsStreamed: this.eventsStreamed,
      connectedClients: Array.from(this.clients.entries()).map(([id, c]) => ({
        id,
        type: c.clientType,
        channels: Array.from(c.subscribedChannels),
        connectedFor: now - c.connectedAt,
      })),
    };
  }

  // =========================================================================
  // Private Helpers
  // =========================================================================

  private handleConnection(ws: WebSocket, req: http.IncomingMessage): void {
    const clientId = `ws-client-${++this.clientCounter}`;

    // Check connection limit
    if (this.config.maxConnections && this.clients.size >= this.config.maxConnections) {
      ws.close(1013, 'Server at capacity');
      return;
    }

    // Determine client type from URL query or headers
    const url = new URL(req.url || '/', `http://${req.headers.host}`);
    const clientType = (url.searchParams.get('type') as ClientType) || 'unknown';

    const client: ClientInfo = {
      id: clientId,
      ws,
      isAlive: true,
      clientType,
      subscribedChannels: new Set(),
      eventFilters: [],
      eventQueue: [],
      connectedAt: Date.now(),
      lastActivity: Date.now(),
    };

    this.clients.set(clientId, client);

    ws.on('message', async (data: RawData) => {
      this.messagesReceived++;
      client.lastActivity = Date.now();
      await this.handleMessage(ws, data, client);
    });

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('close', (code: number, reason: Buffer) => {
      this.clients.delete(clientId);
      this.emit('disconnected', { clientId, clientType, code, reason: reason?.toString() });
    });

    ws.on('error', (err: Error) => {
      this.clients.delete(clientId);
      this.emit('error', { clientId, error: err.message });
    });

    // Send welcome message with client ID
    ws.send(JSON.stringify({
      type: 'connected',
      clientId,
      serverTime: Date.now(),
      channels: Array.from(client.subscribedChannels),
    }));
    this.messagesSent++;

    this.emit('connected', { clientId, clientType });
  }

  private async handleMessage(ws: WebSocket, data: RawData, client: ClientInfo): Promise<void> {
    try {
      const message = JSON.parse(data.toString());

      // Handle MIMO 3.0 subscription messages
      if (message.type === 'subscribe') {
        const channels: string[] = message.channels || [message.channel].filter(Boolean);
        for (const ch of channels) {
          client.subscribedChannels.add(ch);
        }
        ws.send(JSON.stringify({
          type: 'subscribed',
          channels: Array.from(client.subscribedChannels),
        }));
        this.messagesSent++;
        return;
      }

      if (message.type === 'unsubscribe') {
        const channels: string[] = message.channels || [message.channel].filter(Boolean);
        for (const ch of channels) {
          client.subscribedChannels.delete(ch);
        }
        ws.send(JSON.stringify({
          type: 'unsubscribed',
          channels: Array.from(client.subscribedChannels),
        }));
        this.messagesSent++;
        return;
      }

      // Standard MCP message handling
      if (this.requestHandler) {
        const response = await this.requestHandler(message);
        if (response) {
          ws.send(JSON.stringify(response));
          this.messagesSent++;
        }
      }
    } catch {
      // Ignore malformed messages
    }
  }

  private startHeartbeat(): void {
    const interval = this.config.heartbeatInterval || 30000;
    this.heartbeatTimer = setInterval(() => {
      for (const [id, client] of this.clients) {
        if (!client.isAlive) {
          client.ws.terminate();
          this.clients.delete(id);
          this.emit('disconnected', { clientId: id, reason: 'heartbeat-timeout' });
          continue;
        }
        client.isAlive = false;
        client.ws.ping();
      }
    }, interval);
  }
}

export function createWebSocketTransport(config: WebSocketTransportConfig): WebSocketTransport {
  return new WebSocketTransport(config);
}
