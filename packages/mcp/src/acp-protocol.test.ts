import { describe, it, expect, beforeEach } from 'vitest';
import { ACPServer, ACPClient, ACPTransport, createACPServer, createACPClient, createACPTransport } from './acp-protocol.js';

const TEST_IDENTITY = { agentId: 'test-agent', agentName: 'Test Agent', domain: 'test', capabilities: ['test'] };

describe('ACPServer', () => {
  let server: ACPServer;

  beforeEach(() => {
    server = createACPServer(TEST_IDENTITY);
  });

  it('should create with factory function', () => {
    expect(server).toBeDefined();
  });

  it('should register method handlers', () => {
    server.registerHandler({
      method: 'ping',
      handler: async () => ({ pong: true }),
      description: 'Ping test',
    });
    expect(server.listMethods()).toContain('ping');
  });

  it('should handle incoming requests', async () => {
    server.registerHandler({
      method: 'echo',
      handler: async (params) => params,
      description: 'Echo test',
    });

    const response = await server.handleMessage({
      id: 'req-1',
      type: 'request',
      method: 'echo',
      params: { message: 'hello' },
      from: 'client-1',
      to: 'test-agent',
      timestamp: new Date().toISOString(),
    });

    expect(response.type).toBe('response');
    expect(response.result).toEqual({ message: 'hello' });
  });

  it('should return METHOD_NOT_FOUND for unknown methods', async () => {
    const response = await server.handleMessage({
      id: 'req-2',
      type: 'request',
      method: 'nonexistent',
      from: 'client-1',
      to: 'test-agent',
      timestamp: new Date().toISOString(),
    });

    expect(response.error?.code).toBe('METHOD_NOT_FOUND');
  });

  it('should create and manage sessions', () => {
    const session = server.createSession('client-1', 'peer-1');
    expect(session.status).toBe('active');
    expect(session.clientId).toBe('client-1');

    expect(server.getSession(session.id)).toBeDefined();
    expect(server.listActiveSessions()).toHaveLength(1);

    server.closeSession(session.id);
    expect(server.getSession(session.id)?.status).toBe('closed');
  });

  it('should return identity', () => {
    const identity = server.getIdentity();
    expect(identity.agentId).toBe('test-agent');
  });

  it('should get stats', () => {
    const stats = server.getStats();
    expect(stats.registeredMethods).toBe(0);
    expect(stats.activeSessions).toBe(0);
  });
});

describe('ACPClient', () => {
  let server: ACPServer;
  let client: ACPClient;

  beforeEach(() => {
    server = createACPServer(TEST_IDENTITY);
    client = createACPClient(TEST_IDENTITY);
    client.bindToServer(server);
  });

  it('should create with factory function', () => {
    expect(client).toBeDefined();
  });

  it('should send notifications', () => {
    server.registerHandler({
      method: 'test',
      handler: async () => ({ ok: true }),
      description: 'Test',
    });
    expect(() => client.notify('test-agent', 'test', {})).not.toThrow();
  });

  it('should send broadcasts', () => {
    expect(() => client.broadcast('test', {})).not.toThrow();
  });
});
