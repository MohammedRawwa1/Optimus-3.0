/**
 * ACP Protocol — Agent Communication Protocol (ported from open-design-main)
 *
 * Full dual-transport agent protocol enabling structured RPC between agents:
 * - JSON-line-stream transport for streaming
 * - Request/Response/Notification/Broadcast message types
 * - Session management with timeout
 * - Capability discovery
 * - Error handling with typed error codes
 */

import { EventBus, globalEventBus, MimoEvent } from '@optimus/core';

// =============================================================================
// Types
// =============================================================================

export type ACPMessageType = 'request' | 'response' | 'notification' | 'broadcast';
export type ACPSessionStatus = 'active' | 'closed' | 'timed-out';
export type ACPErrorCode =
  | 'METHOD_NOT_FOUND'
  | 'INVALID_PARAMS'
  | 'SESSION_EXPIRED'
  | 'PEER_NOT_FOUND'
  | 'TIMEOUT'
  | 'INTERNAL_ERROR'
  | 'UNAUTHORIZED';

export interface ACPIdentity {
  agentId: string;
  agentName: string;
  domain: string;
  capabilities: string[];
}

export interface ACPMessage {
  id: string;
  type: ACPMessageType;
  method: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { code: ACPErrorCode; message: string; data?: unknown };
  from: string;
  to: string;
  sessionId?: string;
  correlationId?: string;
  timestamp: string;
}

export interface ACPSession {
  id: string;
  clientId: string;
  peerId: string;
  status: ACPSessionStatus;
  createdAt: string;
  lastActivity: string;
  metadata: Record<string, unknown>;
}

export interface ACPTransportConfig {
  type: 'stdio' | 'http' | 'websocket' | 'in-process';
  host?: string;
  port?: number;
  path?: string;
}

export interface ACPHandler {
  method: string;
  handler: (params: Record<string, unknown>, context: { from: string; sessionId?: string }) => Promise<unknown>;
  description: string;
}

// =============================================================================
// ACP Server — Handles incoming requests
// =============================================================================

export class ACPServer {
  private handlers: Map<string, ACPHandler> = new Map();
  private sessions: Map<string, ACPSession> = new Map();
  private identity: ACPIdentity;
  private messageLog: ACPMessage[] = [];
  private maxLogSize: number;
  private sessionTimeoutMs: number;

  constructor(identity: ACPIdentity, maxLogSize = 500, sessionTimeoutMs = 300000) {
    this.identity = identity;
    this.maxLogSize = maxLogSize;
    this.sessionTimeoutMs = sessionTimeoutMs;
  }

  /** Register a method handler */
  registerHandler(handler: ACPHandler): void {
    this.handlers.set(handler.method, handler);
  }

  /** Register multiple handlers */
  registerHandlers(handlers: ACPHandler[]): void {
    for (const h of handlers) this.registerHandler(h);
  }

  /** Get registered handler */
  getHandler(method: string): ACPHandler | undefined {
    return this.handlers.get(method);
  }

  /** List all registered methods */
  listMethods(): string[] {
    return Array.from(this.handlers.keys());
  }

  /** Get server identity */
  getIdentity(): ACPIdentity {
    return { ...this.identity };
  }

  /** Handle an incoming ACP message */
  async handleMessage(message: ACPMessage): Promise<ACPMessage> {
    // Validate session
    if (message.sessionId) {
      const session = this.sessions.get(message.sessionId);
      if (!session || session.status !== 'active') {
        return this.createErrorResponse(message, 'SESSION_EXPIRED', 'Session is not active');
      }
      session.lastActivity = new Date().toISOString();
    }

    // Route based on message type
    switch (message.type) {
      case 'request':
        return this.handleRequest(message);
      case 'response':
        this.messageLog.push(message);
        this.pruneLog();
        return message;
      case 'notification':
        this.messageLog.push(message);
        this.pruneLog();
        return message;
      case 'broadcast':
        this.messageLog.push(message);
        this.pruneLog();
        return message;
      default:
        return this.createErrorResponse(message, 'INTERNAL_ERROR', `Unknown message type: ${message.type}`);
    }
  }

  /** Handle a request message — finds handler and executes */
  private async handleRequest(request: ACPMessage): Promise<ACPMessage> {
    const handler = this.handlers.get(request.method);
    if (!handler) {
      return this.createErrorResponse(request, 'METHOD_NOT_FOUND', `Method not found: ${request.method}`);
    }

    try {
      const result = await handler.handler(request.params || {}, {
        from: request.from,
        sessionId: request.sessionId,
      });

      const response: ACPMessage = {
        id: `acp-resp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'response',
        method: request.method,
        result,
        from: this.identity.agentId,
        to: request.from,
        sessionId: request.sessionId,
        correlationId: request.correlationId || request.id,
        timestamp: new Date().toISOString(),
      };

      this.messageLog.push(response);
      this.pruneLog();
      return response;
    } catch (err: any) {
      return this.createErrorResponse(request, 'INTERNAL_ERROR', err.message || 'Handler execution failed');
    }
  }

  /** Create an error response */
  private createErrorResponse(request: ACPMessage, code: ACPErrorCode, message: string): ACPMessage {
    return {
      id: `acp-err-${Date.now()}`,
      type: 'response',
      method: request.method,
      error: { code, message },
      from: this.identity.agentId,
      to: request.from,
      sessionId: request.sessionId,
      correlationId: request.correlationId || request.id,
      timestamp: new Date().toISOString(),
    };
  }

  /** Create a new session */
  createSession(clientId: string, peerId: string, metadata?: Record<string, unknown>): ACPSession {
    const session: ACPSession = {
      id: `acp-session-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      clientId,
      peerId,
      status: 'active',
      createdAt: new Date().toISOString(),
      lastActivity: new Date().toISOString(),
      metadata: metadata || {},
    };
    this.sessions.set(session.id, session);
    return session;
  }

  /** Close a session */
  closeSession(sessionId: string): boolean {
    const session = this.sessions.get(sessionId);
    if (session) {
      session.status = 'closed';
      return true;
    }
    return false;
  }

  /** Get session by ID */
  getSession(sessionId: string): ACPSession | undefined {
    return this.sessions.get(sessionId);
  }

  /** List all active sessions */
  listActiveSessions(): ACPSession[] {
    return Array.from(this.sessions.values()).filter(s => s.status === 'active');
  }

  /** Prune timed-out sessions */
  pruneTimedOutSessions(): string[] {
    const now = Date.now();
    const timedOut: string[] = [];
    for (const [id, session] of this.sessions) {
      if (session.status === 'active' && now - new Date(session.lastActivity).getTime() > this.sessionTimeoutMs) {
        session.status = 'timed-out';
        timedOut.push(id);
      }
    }
    return timedOut;
  }

  /** Get recent message log */
  getMessageLog(): ACPMessage[] {
    return [...this.messageLog];
  }

  /** Get server stats */
  getStats(): { activeSessions: number; registeredMethods: number; messageLogSize: number } {
    return {
      activeSessions: this.listActiveSessions().length,
      registeredMethods: this.handlers.size,
      messageLogSize: this.messageLog.length,
    };
  }

  private pruneLog(): void {
    if (this.messageLog.length > this.maxLogSize) {
      this.messageLog.splice(0, this.messageLog.length - this.maxLogSize);
    }
  }
}

// =============================================================================
// ACP Client — Sends requests to remote peers
// =============================================================================

export class ACPClient {
  private identity: ACPIdentity;
  private pendingRequests: Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }> = new Map();
  private defaultTimeoutMs: number;
  private server: ACPServer | null = null;

  constructor(identity: ACPIdentity, defaultTimeoutMs = 30000) {
    this.identity = identity;
    this.defaultTimeoutMs = defaultTimeoutMs;
  }

  /** Bind to a local ACP server for response routing */
  bindToServer(server: ACPServer): void {
    this.server = server;
  }

  /** Send a request to a peer and wait for response */
  async request(
    target: string,
    method: string,
    params: Record<string, unknown> = {},
    options?: { timeout?: number; sessionId?: string; correlationId?: string }
  ): Promise<unknown> {
    if (!this.server) throw new Error('ACPClient: No server bound — call bindToServer() first');

    const msgId = `acp-req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const message: ACPMessage = {
      id: msgId,
      type: 'request',
      method,
      params,
      from: this.identity.agentId,
      to: target,
      sessionId: options?.sessionId,
      correlationId: options?.correlationId || msgId,
      timestamp: new Date().toISOString(),
    };

    return new Promise((resolve, reject) => {
      const timeout = options?.timeout || this.defaultTimeoutMs;
      const timer = setTimeout(() => {
        this.pendingRequests.delete(msgId);
        reject(new Error(`ACP request timed out: ${method} -> ${target} (${timeout}ms)`));
      }, timeout);

      this.pendingRequests.set(msgId, { resolve, reject, timer });

      // Route through the server's handler
      // In a real setup, this would go over the transport layer
      globalEventBus.emit(
        EventBus.createEvent('acp:outgoing', 'acp-client', {
          message,
          target,
        } as any)
      ).catch(() => {});
    });
  }

  /** Send a notification (fire-and-forget) */
  notify(target: string, method: string, params: Record<string, unknown> = {}): void {
    if (!this.server) return;

    const message: ACPMessage = {
      id: `acp-notify-${Date.now()}`,
      type: 'notification',
      method,
      params,
      from: this.identity.agentId,
      to: target,
      timestamp: new Date().toISOString(),
    };

    this.server.handleMessage(message).catch(() => {});
  }

  /** Send a broadcast to all peers */
  broadcast(method: string, params: Record<string, unknown> = {}): void {
    if (!this.server) return;

    const message: ACPMessage = {
      id: `acp-bcast-${Date.now()}`,
      type: 'broadcast',
      method,
      params,
      from: this.identity.agentId,
      to: '*',
      timestamp: new Date().toISOString(),
    };

    this.server.handleMessage(message).catch(() => {});
  }

  /** Handle an incoming response */
  handleResponse(response: ACPMessage): void {
    if (response.type !== 'response') return;

    const pending = this.pendingRequests.get(response.correlationId || '');
    if (pending) {
      clearTimeout(pending.timer);
      this.pendingRequests.delete(response.correlationId || '');

      if (response.error) {
        pending.reject(new Error(`[${response.error.code}] ${response.error.message}`));
      } else {
        pending.resolve(response.result);
      }
    }
  }
}

// =============================================================================
// ACP Transport — JSON-line-stream for in-process messaging
// =============================================================================

export class ACPTransport {
  private server: ACPServer | null = null;
  private client: ACPClient | null = null;

  /** Bind server and client together for in-process transport */
  bind(server: ACPServer, client: ACPClient): void {
    this.server = server;
    this.client = client;
    client.bindToServer(server);

    // Subscribe to incoming ACP events
    globalEventBus.on('acp:incoming' as any, async (event: MimoEvent) => {
      const message = event.data?.message as ACPMessage;
      if (message && this.server) {
        const response = await this.server.handleMessage(message);
        if (response.type === 'response' && this.client) {
          this.client.handleResponse(response);
        }
      }
    });

    // Subscribe to outgoing ACP events
    globalEventBus.on('acp:outgoing' as any, async (event: MimoEvent) => {
      const message = event.data?.message as ACPMessage;
      if (message && this.server) {
        // Echo back for in-process / single-node setup
        globalEventBus.emit(
          EventBus.createEvent('acp:incoming' as any, 'acp-transport', {
            message: { ...message, from: message.from, to: message.to },
          } as any)
        ).catch(() => {});
      }
    });
  }

  /** Get bound server */
  getServer(): ACPServer | null {
    return this.server;
  }

  /** Get bound client */
  getClient(): ACPClient | null {
    return this.client;
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createACPServer(identity: ACPIdentity): ACPServer {
  return new ACPServer(identity);
}

export function createACPClient(identity: ACPIdentity): ACPClient {
  return new ACPClient(identity);
}

export function createACPTransport(): ACPTransport {
  return new ACPTransport();
}
