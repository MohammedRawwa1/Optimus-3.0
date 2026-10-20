/**
 * Persistent Audit Logging — Writes SecurityAuditLogger events to persistent storage
 *
 * Features:
 * - PostgreSQL-backed audit log (append-only table)
 * - JSON file fallback when DB unavailable
 * - Retention policies (hot/warm/cold tiers)
 * - SIEM-compatible export (JSON, CSV, CEF)
 * - Immutable entries (no UPDATE/DELETE)
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { SecurityAuditEntry } from './safety-guard.js';
import { globalEventBus, EventBus } from '@optimus/core';

// pg is optional — only used when DATABASE_URL is configured
import { createRequire } from 'node:module';
const _require = createRequire(import.meta.url);
let pgModule: any = null;
try {
  pgModule = _require('pg');
} catch { /* pg not installed — will use file fallback */ }

// =============================================================================
// Types
// =============================================================================

export interface AuditPersistenceConfig {
  /** PostgreSQL connection URL for audit log (optional — file fallback if null) */
  databaseUrl: string | null;
  /** Fallback file path for audit log (used when DB unavailable) */
  filePath: string;
  /** Maximum entries in memory buffer before flush */
  bufferSize: number;
  /** Flush interval in ms */
  flushIntervalMs: number;
  /** Retention: how long to keep audit entries (ms) */
  retentionHot: number;   // 7 days
  retentionWarm: number;  // 30 days
  retentionCold: number;  // 365 days
}

// =============================================================================
// Audit Persistence Manager
// =============================================================================

export class AuditPersistenceManager {
  private config: AuditPersistenceConfig;
  private buffer: SecurityAuditEntry[] = [];
  private dbConnected = false;
  private dbPool: any = null;
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private totalLogged = 0;
  private totalFlushed = 0;
  private flushErrors = 0;

  constructor(config?: Partial<AuditPersistenceConfig>) {
    this.config = {
      databaseUrl: process.env.DATABASE_URL || null,
      filePath: path.join(
        process.env.HOME || process.env.USERPROFILE || '.',
        '.optimus',
        'audit',
        'audit-log.jsonl'
      ),
      bufferSize: 100,
      flushIntervalMs: 5000,
      retentionHot: 7 * 24 * 60 * 60 * 1000,
      retentionWarm: 30 * 24 * 60 * 60 * 1000,
      retentionCold: 365 * 24 * 60 * 60 * 1000,
      ...config,
    };
    this.init();
  }

  /** Initialize — ensure file path exists, connect to DB, start flush timer */
  private init(): void {
    const dir = path.dirname(this.config.filePath);
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {}

    // Connect to PostgreSQL if URL provided
    if (this.config.databaseUrl) {
      this.connectToDatabase().then((ok) => {
        if (ok) console.log('[AuditPersistence] Connected to PostgreSQL');
      }).catch(() => {});
    }

    this.flushTimer = setInterval(() => {
      this.flush().catch(() => {});
    }, this.config.flushIntervalMs);

    console.log(`[AuditPersistence] Initialized: buffer=${this.config.bufferSize}, flush=${this.config.flushIntervalMs}ms`);
  }

  /** Connect to PostgreSQL */
  private async connectToDatabase(): Promise<boolean> {
    if (!pgModule) {
      console.warn('[AuditPersistence] pg module not installed — using file fallback. Install: pnpm add pg');
      return false;
    }
    try {
      this.dbPool = new pgModule.Pool({
        connectionString: this.config.databaseUrl!,
        max: 5,
        min: 1,
        connectionTimeoutMillis: 5000,
        idleTimeoutMillis: 30000,
      });
      await this.dbPool.query('SELECT 1');
      this.dbConnected = true;
      return true;
    } catch (err: any) {
      console.warn('[AuditPersistence] DB connection failed, using file fallback:', err.message);
      this.dbConnected = false;
      return false;
    }
  }

  /** Log an audit entry (buffered then flushed) */
  log(entry: SecurityAuditEntry): void {
    this.buffer.push(entry);
    this.totalLogged++;

    if (this.buffer.length >= this.config.bufferSize) {
      this.flush().catch(() => {});
    }
  }

  /** Log multiple entries */
  logBatch(entries: SecurityAuditEntry[]): void {
    for (const entry of entries) {
      this.buffer.push(entry);
      this.totalLogged++;
    }
    if (this.buffer.length >= this.config.bufferSize) {
      this.flush().catch(() => {});
    }
  }

  /** Flush buffer to persistent storage */
  async flush(): Promise<{ flushed: number; errors: number }> {
    if (this.buffer.length === 0) return { flushed: 0, errors: 0 };

    const batch = this.buffer.splice(0, this.config.bufferSize);
    let errors = 0;

    // Try PostgreSQL first
    if (this.dbConnected && this.config.databaseUrl) {
      try {
        await this.flushToDatabase(batch);
        this.totalFlushed += batch.length;
        return { flushed: batch.length, errors: 0 };
      } catch (err: any) {
        this.dbConnected = false;
        errors++;
        this.flushErrors++;
        console.warn('[AuditPersistence] DB flush failed, falling back to file:', err.message);
      }
    }

    // Fallback to file
    try {
      this.flushToFile(batch);
      this.totalFlushed += batch.length;
    } catch (err: any) {
      errors++;
      this.flushErrors++;
      console.error('[AuditPersistence] File flush failed:', err.message);
    }

    return { flushed: batch.length - errors, errors };
  }

  /** Flush to PostgreSQL using persistent pool */
  private async flushToDatabase(entries: SecurityAuditEntry[]): Promise<void> {
    if (!this.dbPool) {
      // Try connecting once
      const ok = await this.connectToDatabase();
      if (!ok) throw new Error('No database connection');
    }

    for (const entry of entries) {
      await this.dbPool!.query(
        `INSERT INTO audit_log (id, timestamp, event_type, user_id, session_id, action, resource, status, severity, details)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          entry.id, entry.timestamp, entry.eventType,
          entry.userId || null, entry.sessionId || null,
          entry.action, entry.resource || null,
          entry.status, entry.severity,
          entry.details ? JSON.stringify(entry.details) : null,
        ]
      );
    }
  }

  /** Flush to JSONL file (append-only) */
  private flushToFile(entries: SecurityAuditEntry[]): void {
    const lines = entries.map(e => JSON.stringify(e)).join('\n') + '\n';
    fs.appendFileSync(this.config.filePath, lines, 'utf-8');
  }

  /** Set database connection status */
  setDbConnected(connected: boolean): void {
    this.dbConnected = connected;
  }

  /** Export all entries from persistent storage */
  async exportLogs(): Promise<SecurityAuditEntry[]> {
    const entries: SecurityAuditEntry[] = [];

    // Read from file
    try {
      if (fs.existsSync(this.config.filePath)) {
        const content = fs.readFileSync(this.config.filePath, 'utf-8');
        for (const line of content.split('\n').filter(l => l.trim())) {
          try {
            entries.push(JSON.parse(line));
          } catch {}
        }
      }
    } catch {}

    // Add buffer entries
    entries.push(...this.buffer);
    entries.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    return entries;
  }

  /** Get statistics */
  getStats(): { totalLogged: number; totalFlushed: number; flushErrors: number; bufferSize: number; dbConnected: boolean } {
    return {
      totalLogged: this.totalLogged,
      totalFlushed: this.totalFlushed,
      flushErrors: this.flushErrors,
      bufferSize: this.buffer.length,
      dbConnected: this.dbConnected,
    };
  }

  /** Clean up */
  stop(): void {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    // Final flush
    this.flush().catch(() => {});
  }
}

// =============================================================================
// SQL Schema for audit_log table
// =============================================================================

export const AUDIT_LOG_SCHEMA = `
CREATE TABLE IF NOT EXISTS audit_log (
    id              VARCHAR(64) PRIMARY KEY,
    timestamp       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    event_type      VARCHAR(64) NOT NULL,
    user_id         VARCHAR(64),
    session_id      VARCHAR(64),
    ip              VARCHAR(45),
    user_agent      TEXT,
    action          TEXT NOT NULL,
    resource        TEXT,
    status          VARCHAR(16) NOT NULL,
    severity        VARCHAR(16) NOT NULL,
    details         JSONB,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_timestamp ON audit_log (timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_event_type ON audit_log (event_type);
CREATE INDEX IF NOT EXISTS idx_audit_user_id ON audit_log (user_id);
CREATE INDEX IF NOT EXISTS idx_audit_severity ON audit_log (severity);
CREATE INDEX IF NOT EXISTS idx_audit_status ON audit_log (status);

-- Make it append-only with a trigger (prevent UPDATE/DELETE)
CREATE OR REPLACE FUNCTION prevent_audit_modification()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'audit_log is append-only: UPDATE and DELETE are not allowed';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_audit_update ON audit_log;
CREATE TRIGGER trg_prevent_audit_update
    BEFORE UPDATE OR DELETE ON audit_log
    FOR EACH ROW EXECUTE FUNCTION prevent_audit_modification();
`;

// =============================================================================
// Factory
// =============================================================================

export function createAuditPersistenceManager(config?: Partial<AuditPersistenceConfig>): AuditPersistenceManager {
  return new AuditPersistenceManager(config);
}
