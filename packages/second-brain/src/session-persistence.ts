/**
 * Session Persistence — Adapted from claude-mem session management
 *
 * Persists memory sessions across agent runs, enabling long-term
 * context retention and session restoration.
 */

import { EventBus, globalEventBus, MemorySession } from '@optimus/core';

export interface SessionStore {
  save(session: MemorySession): Promise<void>;
  load(sessionId: string): Promise<MemorySession | undefined>;
  delete(sessionId: string): Promise<boolean>;
  list(agentId?: string): Promise<MemorySession[]>;
  updateActivity(sessionId: string): Promise<void>;
}

interface InMemorySessionRecord extends MemorySession {
  _expiresAt: number;
}

export class InMemorySessionStore implements SessionStore {
  private sessions: Map<string, InMemorySessionRecord> = new Map();
  private defaultTTL: number;

  constructor(ttlMs = 3600000) {
    this.defaultTTL = ttlMs;
  }

  async save(session: MemorySession): Promise<void> {
    const record: InMemorySessionRecord = {
      ...session,
      _expiresAt: Date.now() + this.defaultTTL,
    };
    this.sessions.set(session.id, record);

    globalEventBus.emit(
      EventBus.createEvent('memory:session-saved', 'session-persistence', {
        sessionId: session.id,
        agentId: session.agentId,
        memoryCount: session.memoryCount,
      })
    );
  }

  async load(sessionId: string): Promise<MemorySession | undefined> {
    const record = this.sessions.get(sessionId);
    if (!record) return undefined;

    if (Date.now() > record._expiresAt) {
      this.sessions.delete(sessionId);
      return undefined;
    }

    return this.stripInternal(record);
  }

  async delete(sessionId: string): Promise<boolean> {
    return this.sessions.delete(sessionId);
  }

  async list(agentId?: string): Promise<MemorySession[]> {
    const now = Date.now();
    const results: MemorySession[] = [];

    for (const [, record] of this.sessions) {
      if (now > record._expiresAt) {
        this.sessions.delete(record.id);
        continue;
      }
      if (!agentId || record.agentId === agentId) {
        results.push(this.stripInternal(record));
      }
    }

    return results.sort((a, b) =>
      new Date(b.lastActivity).getTime() - new Date(a.lastActivity).getTime()
    );
  }

  async updateActivity(sessionId: string): Promise<void> {
    const record = this.sessions.get(sessionId);
    if (record) {
      record.lastActivity = new Date().toISOString();
      record._expiresAt = Date.now() + this.defaultTTL;
    }
  }

  /**
   * Clean up expired sessions
   */
  async pruneExpired(): Promise<number> {
    const now = Date.now();
    let count = 0;

    for (const [id, record] of this.sessions) {
      if (now > record._expiresAt) {
        this.sessions.delete(id);
        count++;
      }
    }

    return count;
  }

  private stripInternal(record: InMemorySessionRecord): MemorySession {
    const { _expiresAt, ...session } = record;
    return session;
  }
}

export class MemorySessionManager {
  private store: SessionStore;
  private activeSessions: Map<string, MemorySession> = new Map();

  constructor(store?: SessionStore) {
    this.store = store ?? new InMemorySessionStore();
  }

  /**
   * Create a new session for an agent
   */
  async createSession(agentId: string, metadata: Record<string, unknown> = {}): Promise<MemorySession> {
    const session: MemorySession = {
      id: `session-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      agentId,
      startedAt: new Date().toISOString(),
      lastActivity: new Date().toISOString(),
      memoryCount: 0,
      compressedMemoryIds: [],
      metadata,
    };

    await this.store.save(session);
    this.activeSessions.set(session.id, session);

    return session;
  }

  /**
   * Restore a previous session
   */
  async restoreSession(sessionId: string): Promise<MemorySession | undefined> {
    const session = await this.store.load(sessionId);
    if (session) {
      this.activeSessions.set(session.id, session);

      globalEventBus.emit(
        EventBus.createEvent('memory:session-restored', 'session-manager', {
          sessionId: session.id,
          agentId: session.agentId,
          memoryCount: session.memoryCount,
        })
      );
    }
    return session;
  }

  /**
   * End a session
   */
  async endSession(sessionId: string): Promise<boolean> {
    const session = this.activeSessions.get(sessionId);
    if (session) {
      session.lastActivity = new Date().toISOString();
      await this.store.save(session);
    }
    return this.activeSessions.delete(sessionId);
  }

  /**
   * Get active session
   */
  getActiveSession(sessionId: string): MemorySession | undefined {
    return this.activeSessions.get(sessionId);
  }

  /**
   * List all active sessions
   */
  listActiveSessions(): MemorySession[] {
    return Array.from(this.activeSessions.values());
  }

  /**
   * Record memory stored in a session
   */
  async recordMemoryStored(sessionId: string): Promise<void> {
    const session = this.activeSessions.get(sessionId);
    if (session) {
      session.memoryCount++;
      session.lastActivity = new Date().toISOString();
      await this.store.updateActivity(sessionId);
    }
  }

  /**
   * Record memory compression in a session
   */
  async recordCompression(sessionId: string, compressedIds: string[]): Promise<void> {
    const session = this.activeSessions.get(sessionId);
    if (session) {
      session.compressedMemoryIds.push(...compressedIds);
      session.lastActivity = new Date().toISOString();
      await this.store.updateActivity(sessionId);
    }
  }
}

export function createSessionManager(store?: SessionStore): MemorySessionManager {
  return new MemorySessionManager(store);
}

export function createInMemorySessionStore(ttlMs?: number): InMemorySessionStore {
  return new InMemorySessionStore(ttlMs);
}
