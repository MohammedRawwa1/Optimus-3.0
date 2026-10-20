import { describe, it, expect } from 'vitest';
import { EventBus } from '@optimus/core';
import type { EventType } from '@optimus/core';
import { createEventBusBridge, topicForEventType } from './event-bus-bridge.js';
import { BUS_TOPICS, type BusMessage, type MessageBus } from './message-bus.js';

/** Minimal stand-in for MessageBus that lets the test drive remote deliveries. */
function fakeBus() {
  const handlers = new Map<string, Array<(m: BusMessage) => void | Promise<void>>>();
  const published: Array<{ topic: string; payload: unknown }> = [];

  const bus = {
    async publish(topic: string, payload: unknown) {
      published.push({ topic, payload });
    },
    async subscribe(topic: string, handler: (m: BusMessage) => void | Promise<void>) {
      const list = handlers.get(topic) ?? [];
      list.push(handler);
      handlers.set(topic, list);
    },
    /** Simulate a message arriving from another node. */
    async deliverRemote(topic: string, eventId: string, event: unknown) {
      const message: BusMessage = {
        id: `m-${eventId}`,
        topic,
        payload: { event },
        timestamp: new Date().toISOString(),
        source: 'other-node',
      };
      for (const h of handlers.get(topic) ?? []) await h(message);
    },
  };
  return { bus: bus as unknown as MessageBus, published };
}

function event(type: EventType, id = `e-${Math.random().toString(36).slice(2)}`) {
  return { id, type, timestamp: new Date().toISOString(), source: 'test', data: {} };
}

describe('topicForEventType', () => {
  it('routes agent/task/skill activity to the agent topic', () => {
    expect(topicForEventType('agent:spawned')).toBe(BUS_TOPICS.agentEvents);
    expect(topicForEventType('task:completed')).toBe(BUS_TOPICS.agentEvents);
    expect(topicForEventType('skill:executed')).toBe(BUS_TOPICS.agentEvents);
  });

  it('routes swarm events to the swarm topic and the rest to audit', () => {
    expect(topicForEventType('swarm:phase-changed')).toBe(BUS_TOPICS.swarmEvents);
    expect(topicForEventType('system:error')).toBe(BUS_TOPICS.auditLog);
  });
});

describe('createEventBusBridge', () => {
  it('forwards local events onto the bus once', async () => {
    const local = new EventBus();
    const { bus, published } = fakeBus();
    const bridge = createEventBusBridge(local, bus, { nodeId: 'node-A' });

    await local.emit(event('agent:spawned', 'evt-1') as never);

    expect(published).toHaveLength(1);
    expect(published[0].topic).toBe(BUS_TOPICS.agentEvents);
    expect(bridge.getStats().forwarded).toBe(1);
  });

  it('skips high-frequency system:info chatter by default', async () => {
    const local = new EventBus();
    const { bus, published } = fakeBus();
    createEventBusBridge(local, bus, { nodeId: 'node-A' });

    await local.emit(event('system:info') as never);
    expect(published).toHaveLength(0);
  });

  it('re-emits remote events locally and suppresses them from re-forwarding', async () => {
    const local = new EventBus();
    const { bus, published } = fakeBus();
    const bridge = createEventBusBridge(local, bus, { nodeId: 'node-A' });

    const seen: string[] = [];
    local.on('task:completed', (e) => { seen.push(e.id); });

    await bus.deliverRemote(BUS_TOPICS.agentEvents, 'remote-1', event('task:completed', 'remote-1'));

    expect(seen).toEqual(['remote-1']);
    expect(bridge.getStats().received).toBe(1);
    // The re-emitted event passed back through the forwarder but was dropped.
    expect(published).toHaveLength(0);
    expect(bridge.getStats().suppressed).toBe(1);
  });

  it('honours a custom filter', async () => {
    const local = new EventBus();
    const { bus, published } = fakeBus();
    createEventBusBridge(local, bus, { nodeId: 'node-A', filter: (e) => e.type === 'system:error' });

    await local.emit(event('agent:spawned') as never);
    await local.emit(event('system:error') as never);

    expect(published).toHaveLength(1);
    expect(published[0].topic).toBe(BUS_TOPICS.auditLog);
  });

  it('stops forwarding after stop()', async () => {
    const local = new EventBus();
    const { bus, published } = fakeBus();
    const bridge = createEventBusBridge(local, bus, { nodeId: 'node-A' });

    bridge.stop();
    await local.emit(event('agent:spawned') as never);
    expect(published).toHaveLength(0);
  });
});
