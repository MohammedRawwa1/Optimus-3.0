/**
 * Agent Communication Protocol (ACP) — Inter-agent RPC and messaging
 *
 * Adapted from open-design-main/apps/daemon/src/agent-protocol/acp/ patterns.
 * Provides a structured protocol for agents to communicate, discover,
 * and invoke capabilities on each other via typed RPC calls.
 */

import { AgentId, Result, success, failure, EventBus, globalEventBus } from '@optimus/core';

// =============================================================================
// Types
// =============================================================================

export type MessageRole = 'request' | 'response' | 'notification' | 'error';
export type MessagePriority = 'low' | 'normal' | 'high' | 'critical';
export type SessionState = 'pending' | 'active' | 'closed' | 'timed-out';

export interface ACPMessage {
  id: string;
  type: string;
  role: MessageRole;
  source: AgentId;
  target: AgentId | '*';
  payload: unknown;
  correlationId?: string;
  priority: MessagePriority;
  timestamp: string;
  ttl: number;
}

export interface ACPSession {
  id: string;
  initiator: AgentId;
  responder: AgentId;
  state: SessionState;
  capabilities: string[];
  messages: ACPMessage[];
  startedAt: string;
  lastActivity: string;
  metadata: Record<string, unknown>;
}

export interface ACPCapability {
  agentId: AgentId;
  name: string;
  description: string;
  parameters: Record<string, string>;
  returns: string;
}

// =============================================================================
// ACP Protocol
// =============================================================================

export class ACPProtocol {
  private sessions: Map<string, ACPSession> = new Map();
  private pendingMessages: ACPMessage[] = [];
  private registeredCapabilities: Map<string, ACPCapability> = new Map();
  private sessionTimeout: number;

  constructor(sessionTimeout = 60000) {
    this.sessionTimeout = sessionTimeout;
  }

  /**
   * Register an agent capability that others can discover and invoke
   */
  registerCapability(capability: ACPCapability): void {
    const key = `${capability.agentId}:${capability.name}`;
    this.registeredCapabilities.set(key, capability);
  }

  /**
   * Discover capabilities by name
   */
  discoverCapabilities(name?: string): ACPCapability[] {
    const all = Array.from(this.registeredCapabilities.values());
    if (name) return all.filter((c) => c.name.includes(name) || c.description.includes(name));
    return all;
  }

  /**
   * Discover capabilities on a specific agent
   */
  discoverAgentCapabilities(agentId: AgentId): ACPCapability[] {
    return Array.from(this.registeredCapabilities.values())
      .filter((c) => c.agentId === agentId);
  }

  /**
   * Create a new session between two agents
   */
  createSession(initiator: AgentId, responder: AgentId): ACPSession {
    const id = `acp-session-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
    const session: ACPSession = {
      id,
      initiator,
      responder,
      state: 'active',
      capabilities: [],
      messages: [],
      startedAt: new Date().toISOString(),
      lastActivity: new Date().toISOString(),
      metadata: {},
    };

    this.sessions.set(id, session);

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'acp-protocol', {
        sessionId: id,
        initiator,
        responder,
        action: 'session-created',
      })
    );

    return session;
  }

  /**
   * Send a message within a session
   */
  sendMessage(sessionId: string, message: Omit<ACPMessage, 'id' | 'timestamp'>): Result<ACPMessage> {
    const session = this.sessions.get(sessionId);
    if (!session) return failure(new Error(`Session not found: ${sessionId}`));
    if (session.state !== 'active') return failure(new Error(`Session ${sessionId} is ${session.state}`));

    const msg: ACPMessage = {
      ...message,
      id: `acp-msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      timestamp: new Date().toISOString(),
    };

    session.messages.push(msg);
    session.lastActivity = new Date().toISOString();

    // If target is broadcast or matches, add to pending
    if (msg.target === '*') {
      this.pendingMessages.push(msg);
    }

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'acp-protocol', {
        sessionId,
        messageId: msg.id,
        type: msg.type,
        role: msg.role,
        source: msg.source,
        target: msg.target,
      })
    );

    return success(msg);
  }

  /**
   * Receive pending messages for an agent
   */
  receiveMessages(agentId: AgentId): ACPMessage[] {
    const forAgent = this.pendingMessages.filter(
      (m) => m.target === '*' || m.target === agentId
    );
    this.pendingMessages = this.pendingMessages.filter(
      (m) => m.target !== '*' && m.target !== agentId
    );
    return forAgent;
  }

  /**
   * Make an RPC call to another agent
   */
  async callRPC(
    sessionId: string,
    source: AgentId,
    target: AgentId,
    method: string,
    params: unknown
  ): Promise<Result<unknown>> {
    // Send request
    const requestResult = this.sendMessage(sessionId, {
      type: method,
      role: 'request',
      source,
      target,
      payload: params,
      priority: 'normal',
      ttl: 30000,
      correlationId: undefined,
    });

    if (!requestResult.success) return failure(requestResult.error);

    // In a real ACP, this would wait for the response
    // For now, we simulate by returning immediately
    return success({ status: 'rpc-dispatched', method, sessionId });
  }

  /**
   * Close a session
   */
  closeSession(sessionId: string): boolean {
    const session = this.sessions.get(sessionId);
    if (!session) return false;
    session.state = 'closed';
    return true;
  }

  /**
   * Get session info
   */
  getSession(sessionId: string): ACPSession | undefined {
    return this.sessions.get(sessionId);
  }

  /**
   * List active sessions
   */
  listActiveSessions(): ACPSession[] {
    return Array.from(this.sessions.values()).filter((s) => s.state === 'active');
  }

  /**
   * Prune stale sessions (timed out)
   */
  pruneStaleSessions(): number {
    const now = Date.now();
    let count = 0;

    for (const [id, session] of this.sessions) {
      if (session.state === 'active') {
        const lastActivity = new Date(session.lastActivity).getTime();
        if (now - lastActivity > this.sessionTimeout) {
          session.state = 'timed-out';
          count++;
        }
      }
    }

    return count;
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createACPProtocol(sessionTimeout?: number): ACPProtocol {
  return new ACPProtocol(sessionTimeout);
}
