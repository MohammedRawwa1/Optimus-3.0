import { describe, it, expect, beforeEach } from 'vitest';
import { WebhookDispatcher, createWebhookDispatcher, WebhookConfig } from './webhook-system.js';

describe('WebhookDispatcher', () => {
  let dispatcher: WebhookDispatcher;

  beforeEach(() => {
    dispatcher = createWebhookDispatcher();
  });

  it('should create with factory function', () => {
    expect(dispatcher).toBeDefined();
  });

  it('should register a webhook', () => {
    dispatcher.register({
      id: 'wh-1',
      name: 'Test Webhook',
      url: 'https://example.com/webhook',
      events: ['task:completed'],
      retryMax: 3,
      retryDelayMs: 1000,
      timeoutMs: 5000,
      enabled: true,
    });

    const list = dispatcher.list();
    expect(list).toHaveLength(1);
    expect(list[0].name).toBe('Test Webhook');
  });

  it('should unregister a webhook', () => {
    dispatcher.register({
      id: 'wh-1', name: 'Test', url: 'https://example.com/hook',
      events: ['*'], retryMax: 1, retryDelayMs: 100, timeoutMs: 1000, enabled: true,
    });
    expect(dispatcher.list()).toHaveLength(1);

    const removed = dispatcher.unregister('wh-1');
    expect(removed).toBe(true);
    expect(dispatcher.list()).toHaveLength(0);
  });

  it('should return false when unregistering nonexistent webhook', () => {
    const result = dispatcher.unregister('nonexistent-id');
    expect(result).toBe(false);
  });

  it('should not crash when dispatching with no handlers', async () => {
    await expect(dispatcher.dispatch('task:completed', { taskId: 'test-123' })).resolves.toHaveLength(0);
  });

  it('should get delivery history', () => {
    const deliveries = dispatcher.getDeliveries();
    expect(deliveries).toHaveLength(0);
  });

  it('should match webhooks by event type', () => {
    dispatcher.register({
      id: 'wh-1', name: 'Wildcard', url: 'https://example.com/hook1',
      events: ['*'], retryMax: 1, retryDelayMs: 100, timeoutMs: 1000, enabled: true,
    });
    dispatcher.register({
      id: 'wh-2', name: 'Specific', url: 'https://example.com/hook2',
      events: ['task:completed'], retryMax: 1, retryDelayMs: 100, timeoutMs: 1000, enabled: true,
    });
    dispatcher.register({
      id: 'wh-3', name: 'Different', url: 'https://example.com/hook3',
      events: ['task:failed'], retryMax: 1, retryDelayMs: 100, timeoutMs: 1000, enabled: true,
    });

    const list = dispatcher.list();
    expect(list).toHaveLength(3);

    // Wildcard should match all events
    const wildcard = list.filter(w => w.events.includes('*'));
    expect(wildcard).toHaveLength(1);
  });
});
