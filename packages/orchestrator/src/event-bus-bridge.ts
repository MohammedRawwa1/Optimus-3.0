/**
 * EventBusBridge — connects the in-process `@optimus/core` EventBus to the
 * distributed `MessageBus`.
 *
 * The core EventBus is how every module reports what it is doing (agents
 * spawning, tasks completing, swarms advancing). It is process-local. The
 * MessageBus fans those notifications out to Redis / Kafka / RabbitMQ so other
 * API nodes — and external consumers — observe the same activity.
 *
 * The bridge is bidirectional:
 *   - local events → published onto the matching bus topic
 *   - remote bus messages → re-emitted onto the local EventBus
 *
 * Loop protection: every re-emitted remote event's id is remembered, so when it
 * passes through the local EventBus (and therefore the forwarder) it is dropped
 * instead of being re-published.
 */

import type { EventBus, MimoEvent } from '@optimus/core';
import { BUS_TOPICS, type BusMessage, type MessageBus } from './message-bus.js';

/** Map an event type to its bus topic. */
export function topicForEventType(type: string): string {
  if (type.startsWith('agent:') || type.startsWith('skill:') || type.startsWith('task:')) return BUS_TOPICS.agentEvents;
  if (type.startsWith('swarm:')) return BUS_TOPICS.swarmEvents;
  if (type.startsWith('audit:') || type.startsWith('system:')) return BUS_TOPICS.auditLog;
  return BUS_TOPICS.auditLog;
}

export interface EventBusBridgeOptions {
  /** Node identity — used to skip our own messages coming back. */
  nodeId?: string;
  /**
   * Predicate for which local events to forward. Defaults to agent / task /
   * swarm / skill / system warn+error activity, skipping the high-frequency
   * `system:info` chatter.
   */
  filter?: (event: MimoEvent) => boolean;
}

export interface EventBusBridgeStats {
  /** Local events published to the bus. */
  forwarded: number;
  /** Remote events re-emitted locally. */
  received: number;
  /** Own events suppressed on the way back to avoid loops. */
  suppressed: number;
  /** Forwarding failures (broker down, etc.). */
  errors: number;
}

export interface EventBusBridge {
  stop(): void;
  getStats(): EventBusBridgeStats;
}

const DEFAULT_TOPICS = [
  BUS_TOPICS.agentEvents,
  BUS_TOPICS.taskEvents,
  BUS_TOPICS.swarmEvents,
  BUS_TOPICS.auditLog,
];

const DEFAULT_FILTER = (event: MimoEvent): boolean => {
  if (event.type === 'system:info') return false;
  return true;
};

export function createEventBusBridge(
  localBus: EventBus,
  messageBus: MessageBus,
  options: EventBusBridgeOptions = {},
): EventBusBridge {
  const nodeId = options.nodeId ?? `node-${process.pid}`;
  const filter = options.filter ?? DEFAULT_FILTER;
  const stats: EventBusBridgeStats = { forwarded: 0, received: 0, suppressed: 0, errors: 0 };
  /** Ids of events received from the bus — dropped when they loop back. */
  const remoteIds = new Set<string>();

  const unsubscribe = localBus.onAny(async (event: MimoEvent) => {
    if (remoteIds.has(event.id)) {
      remoteIds.delete(event.id);
      stats.suppressed += 1;
      return;
    }
    if (!filter(event)) return;
    try {
      await messageBus.publish(topicForEventType(event.type), { event });
      stats.forwarded += 1;
    } catch {
      // The bus is best-effort: a broker outage must never break the agent.
      stats.errors += 1;
    }
  });

  for (const topic of DEFAULT_TOPICS) {
    void messageBus.subscribe(topic, (message: BusMessage) => {
      if (message.source === nodeId) return; // our own message echoed back
      const event = (message.payload as { event?: MimoEvent } | undefined)?.event;
      if (!event || typeof event.id !== 'string') return;
      // Guard the suppression set against unbounded growth in long-lived nodes.
      if (remoteIds.size > 10_000) remoteIds.clear();
      remoteIds.add(event.id);
      stats.received += 1;
      void localBus.emit(event);
    });
  }

  return {
    stop(): void {
      unsubscribe();
    },
    getStats(): EventBusBridgeStats {
      return { ...stats };
    },
  };
}
