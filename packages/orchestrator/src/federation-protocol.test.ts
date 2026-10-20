import { describe, it, expect } from 'vitest';
import { FederationProtocol, createFederationProtocol, FederationConfig } from './federation-protocol.js';

const testConfig: FederationConfig = {
  instanceId: 'test-instance-1',
  listenPort: 0,
  role: 'coordinator',
  discoveryMethod: 'static',
  staticPeers: [],
  heartbeatIntervalMs: 5000,
  heartbeatTimeoutMs: 15000,
  taskRoutingStrategy: 'random',
  maxDelegatedTasks: 10,
  sharedCapabilities: ['task-execution', 'code-generation'],
  authToken: 'test-token',
};

describe('FederationProtocol', () => {
  it('should create with config', () => {
    const fed = new FederationProtocol(testConfig);
    expect(fed).toBeDefined();
    expect(fed.getStatus()).toBe('connecting');
  });

  it('should discover peers', async () => {
    const fed = new FederationProtocol(testConfig);
    const peers = await fed.discoverPeers();
    expect(Array.isArray(peers)).toBe(true);
  });

  it('should start and stop', async () => {
    const fed = new FederationProtocol(testConfig);
    await fed.start();
    expect(fed.getStatus()).toBe('online');
    await fed.stop();
    expect(fed.getStatus()).toBe('offline');
  });

  it('should track stats', async () => {
    const fed = new FederationProtocol(testConfig);
    await fed.start();
    const stats = fed.getStats();
    expect(stats.instanceId).toBe('test-instance-1');
    expect(stats.role).toBe('coordinator');
    await fed.stop();
  });

  it('should announce capabilities', () => {
    const fed = new FederationProtocol(testConfig);
    const announcement = fed.announceCapabilities();
    expect(announcement.instanceId).toBe('test-instance-1');
    expect(announcement.capabilities).toContain('task-execution');
  });

  it('should federate consensus', async () => {
    const fed = new FederationProtocol(testConfig);
    await fed.start();
    const result = await fed.federatedConsensus('test-topic');
    expect(typeof result.decision).toBe('boolean');
    expect(typeof result.votesFor).toBe('number');
    await fed.stop();
  });
});
