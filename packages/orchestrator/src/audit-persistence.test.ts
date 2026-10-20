import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { AuditPersistenceManager, createAuditPersistenceManager } from './audit-persistence.js';

describe('AuditPersistenceManager', () => {
  let manager: AuditPersistenceManager;
  const testLogPath = path.join(
    process.env.HOME || process.env.USERPROFILE || '.',
    '.optimus',
    'audit',
    'test-audit-log.jsonl'
  );

  beforeEach(() => {
    // Clean up any previous test file
    try { fs.unlinkSync(testLogPath); } catch {}
  });

  afterEach(() => {
    manager.stop();
    try { fs.unlinkSync(testLogPath); } catch {}
  });

  it('should create with factory function', () => {
    manager = createAuditPersistenceManager({ filePath: testLogPath });
    expect(manager).toBeDefined();
  });

  it('should log entries to buffer', () => {
    manager = createAuditPersistenceManager({ filePath: testLogPath, bufferSize: 100, flushIntervalMs: 60000 });
    manager.log({
      id: 'audit-1',
      timestamp: new Date().toISOString(),
      eventType: 'user:login',
      userId: 'user-123',
      action: 'LOGIN',
      status: 'success',
      severity: 'info',
    });

    const stats = manager.getStats();
    expect(stats.totalLogged).toBe(1);
    expect(stats.bufferSize).toBe(1);
  });

  it('should log batch entries', () => {
    manager = createAuditPersistenceManager({ filePath: testLogPath, bufferSize: 100, flushIntervalMs: 60000 });
    manager.logBatch([
      {
        id: 'batch-1', timestamp: new Date().toISOString(),
        eventType: 'api:call', userId: 'user-1', action: 'API_CALL', status: 'success', severity: 'info',
      },
      {
        id: 'batch-2', timestamp: new Date().toISOString(),
        eventType: 'api:call', userId: 'user-2', action: 'API_CALL', status: 'success', severity: 'info',
      },
    ]);

    const stats = manager.getStats();
    expect(stats.totalLogged).toBe(2);
  });

  it('should flush to file on buffer threshold', () => {
    manager = createAuditPersistenceManager({ filePath: testLogPath, bufferSize: 5, flushIntervalMs: 60000 });

    for (let i = 0; i < 5; i++) {
      manager.log({
        id: `auto-flush-${i}`, timestamp: new Date().toISOString(),
        eventType: 'test:event', action: 'TEST', status: 'success', severity: 'info',
      });
    }

    // File should have been created after flush
    expect(fs.existsSync(testLogPath)).toBe(true);
  });

  it('should export logs from file and buffer', async () => {
    manager = createAuditPersistenceManager({ filePath: testLogPath, bufferSize: 100, flushIntervalMs: 60000 });

    // Log some entries
    manager.log({
      id: 'export-1', timestamp: new Date().toISOString(),
      eventType: 'test:export', action: 'EXPORT', status: 'success', severity: 'info',
    });

    // Force flush to file and wait for completion
    await manager.flush();

    // Create a new manager reading from the same file
    const newManager = createAuditPersistenceManager({ filePath: testLogPath, bufferSize: 100, flushIntervalMs: 60000 });

    const logs = await newManager.exportLogs();
    expect(logs.length).toBeGreaterThanOrEqual(1);
    expect(logs[0].id).toBe('export-1');
    newManager.stop();
  });

  it('should track statistics', () => {
    manager = createAuditPersistenceManager({ filePath: testLogPath, bufferSize: 100, flushIntervalMs: 60000 });
    manager.log({
      id: 'stats-1', timestamp: new Date().toISOString(),
      eventType: 'test:stats', action: 'TEST', status: 'success', severity: 'info',
    });

    const stats = manager.getStats();
    expect(stats).toHaveProperty('totalLogged');
    expect(stats).toHaveProperty('totalFlushed');
    expect(stats).toHaveProperty('flushErrors');
    expect(stats).toHaveProperty('bufferSize');
    expect(stats).toHaveProperty('dbConnected');
    expect(stats.bufferSize).toBe(1);
  });

  it('should handle stop with final flush', () => {
    manager = createAuditPersistenceManager({ filePath: testLogPath, bufferSize: 100, flushIntervalMs: 60000 });
    manager.log({
      id: 'stop-1', timestamp: new Date().toISOString(),
      eventType: 'test:stop', action: 'STOP', status: 'success', severity: 'info',
    });

    manager.stop();
    // After stop, buffer should be flushed
    expect(fs.existsSync(testLogPath)).toBe(true);
  });

  it('should persist data to file correctly', () => {
    manager = createAuditPersistenceManager({ filePath: testLogPath, bufferSize: 100, flushIntervalMs: 60000 });
    const entry = {
      id: 'persist-1',
      timestamp: new Date().toISOString(),
      eventType: 'test:persist',
      action: 'PERSIST',
      status: 'success',
      severity: 'info',
    };

    manager.log(entry);
    manager.stop();

    // Read file and verify content
    const content = fs.readFileSync(testLogPath, 'utf-8');
    const lines = content.trim().split('\n').filter(l => l);
    expect(lines.length).toBe(1);

    const parsed = JSON.parse(lines[0]);
    expect(parsed.id).toBe('persist-1');
    expect(parsed.eventType).toBe('test:persist');
  });

  it('should handle database connection status', () => {
    manager = createAuditPersistenceManager({ filePath: testLogPath, bufferSize: 100, flushIntervalMs: 60000 });
    expect(manager.getStats().dbConnected).toBe(false);
    manager.setDbConnected(true);
    expect(manager.getStats().dbConnected).toBe(true);
  });

  it('should create with factory function', () => {
    const m = createAuditPersistenceManager({ filePath: testLogPath });
    expect(m).toBeDefined();
    m.stop();
  });
});
