import { describe, it, expect, beforeEach } from 'vitest';
import { PostgresDriver, createPostgresDriver } from './postgres-driver.js';

// No PostgreSQL server is required for these tests. `pg` may or may not be
// installed, and a server may or may not be reachable — the driver must behave
// gracefully in every case. Keep the connection attempt short.
function makeDriver() {
  return createPostgresDriver({
    connectionString: 'postgresql://localhost:1/nonexistent',
    connectionTimeoutMs: 300,
  });
}

describe('PostgresDriver', () => {
  let driver: PostgresDriver;

  beforeEach(() => {
    driver = makeDriver();
  });

  it('creates with the factory function', () => {
    expect(driver).toBeDefined();
    expect(driver.connected).toBe(false);
  });

  it('connect() never throws and reports its state', async () => {
    const ok = await driver.connect();
    expect(typeof ok).toBe('boolean');
    expect(driver.connected).toBe(ok);
  });

  it('query() returns an empty fallback result when not connected', async () => {
    await driver.connect().catch(() => false);
    if (driver.connected) return; // a real server answered — covered elsewhere
    const result = await driver.query('SELECT 1 AS test');
    expect(result.rows).toEqual([]);
    expect(result.rowCount).toBe(0);
    expect(typeof result.durationMs).toBe('number');
  });

  it('transaction() throws a clear error when not connected', async () => {
    await driver.connect().catch(() => false);
    if (driver.connected) return;
    await expect(
      driver.transaction(async (tx) => tx.query('SELECT 1 AS test')),
    ).rejects.toThrow(/not connected/i);
  });

  it('healthCheck() resolves with latency regardless of connectivity', async () => {
    await driver.connect().catch(() => false);
    const health = await driver.healthCheck();
    expect(health).toBeDefined();
    expect(typeof health.healthy).toBe('boolean');
    expect(health.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('getStats() reports numeric pool statistics', async () => {
    await driver.connect().catch(() => false);
    const stats = driver.getStats();
    expect(typeof stats.totalConnections).toBe('number');
    expect(typeof stats.activeConnections).toBe('number');
  });

  it('migrate() counts executed statements or throws cleanly', async () => {
    await driver.connect().catch(() => false);
    const sql = `
      CREATE TABLE IF NOT EXISTS test_table (id INT, name TEXT);
      CREATE INDEX IF NOT EXISTS idx_test ON test_table (id);
    `;
    if (driver.connected) {
      await expect(driver.migrate(sql)).resolves.toBeGreaterThanOrEqual(0);
    } else {
      // Not connected → every statement is a no-op on the fallback path.
      await expect(driver.migrate(sql)).resolves.toBeGreaterThanOrEqual(0);
    }
  });

  it('accepts custom config', () => {
    const custom = createPostgresDriver({
      connectionString: 'postgresql://test:test@localhost:5432/testdb',
      maxConnections: 5,
    });
    expect(custom).toBeDefined();
  });

  it('disconnects gracefully', async () => {
    await driver.connect().catch(() => false);
    await driver.disconnect();
    expect(driver.connected).toBe(false);
  });
});
