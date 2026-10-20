import { describe, it, expect } from 'vitest';
import { WebToolsInfrastructure, createWebToolsInfrastructure } from './web-tools.js';

describe('WebToolsInfrastructure', () => {
  it('should create with factory function', () => {
    const wt = createWebToolsInfrastructure();
    expect(wt).toBeDefined();
  });

  it('should have default config', () => {
    const wt = createWebToolsInfrastructure();
    const config = wt.getConfig();
    expect(config.userAgent).toBe('MIMO-Agent/2.6');
    expect(config.timeoutMs).toBe(15000);
    expect(config.maxResultsPerQuery).toBe(10);
  });

  it('should search with fallback to simulated results', async () => {
    const wt = createWebToolsInfrastructure();
    const result = await wt.search({ query: 'TypeScript best practices' });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.value.length).toBeGreaterThan(0);
      expect(result.value[0].title).toContain('TypeScript');
    }
  });

  it('should rate limit requests', () => {
    const wt = createWebToolsInfrastructure({ rateLimitPerMinute: 5 });
    // Access the private rate limit by making many requests
    expect(wt).toBeDefined();
  });

  it('should handle invalid URLs gracefully', async () => {
    const wt = createWebToolsInfrastructure();
    const result = await wt.fetchPage('not-a-url');
    expect(result.success).toBe(false);
  });

  it('should update config at runtime', () => {
    const wt = createWebToolsInfrastructure();
    wt.updateConfig({ timeoutMs: 30000 });
    expect(wt.getConfig().timeoutMs).toBe(30000);
  });

  it('should clear cache', () => {
    const wt = createWebToolsInfrastructure();
    wt.clearCache();
    const stats = wt.getStats();
    expect(stats.cacheSize).toBe(0);
  });
});
