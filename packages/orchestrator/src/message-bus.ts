/**
 * Message Bus — transport-agnostic event bus for distributed agent events.
 *
 * Four transports, selected from the environment and degrading cleanly to an
 * in-process bus when no broker is installed or reachable:
 *
 *  - `redis`    — pub/sub over the existing `RedisDriver` (real Redis or its
 *                 in-process shim), best for fan-out of agent/task events.
 *  - `kafka`    — append-only log via `kafkajs`, best for durable, replayable
 *                 event streams and multiple consumer groups.
 *  - `rabbitmq` — AMQP queues/exchanges via `amqplib`, best for work queues and
 *                 routing.
 *  - `memory`   — in-process `EventEmitter`, always available.
 *
 * The broker clients are optional peer dependencies loaded through
 * `createRequire`, so the bus never hard-fails when they are absent.
 */

import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { RedisDriver, createRedisDriver } from './drivers/redis-driver.js';

const _require = createRequire(import.meta.url);

export type MessageTransport = 'redis' | 'kafka' | 'rabbitmq' | 'memory';

export interface BusMessage<T = unknown> {
  id: string;
  topic: string;
  payload: T;
  timestamp: string;
  /** Origin node, useful for filtering self-published messages. */
  source: string;
}

export type MessageHandler<T = unknown> = (message: BusMessage<T>) => void | Promise<void>;

export interface MessageBusConfig {
  transport?: MessageTransport;
  /** Redis URL. Default `REDIS_URL` or redis://localhost:6379. */
  redisUrl?: string;
  /** Kafka brokers, comma-separated. Default `KAFKA_BROKERS`. */
  kafkaBrokers?: string[];
  kafkaClientId?: string;
  kafkaGroupId?: string;
  /** AMQP URL. Default `RABBITMQ_URL`. */
  rabbitUrl?: string;
  /** Node identity for message provenance. */
  source?: string;
}

export interface BusStats {
  transport: MessageTransport;
  connected: boolean;
  published: number;
  received: number;
  subscriptions: number;
  errors: number;
}

/** Resolve the transport from config or environment. */
export function resolveTransport(config: MessageBusConfig = {}): MessageTransport {
  if (config.transport) return config.transport;
  const env = (process.env.OPTIMUS_MESSAGE_TRANSPORT || '').toLowerCase();
  if (env === 'redis' || env === 'kafka' || env === 'rabbitmq' || env === 'memory') return env;
  return 'memory';
}

interface Transport {
  name: MessageTransport;
  connect(): Promise<boolean>;
  publish(topic: string, payload: unknown): Promise<void>;
  subscribe(topic: string, handler: MessageHandler): Promise<void>;
  close(): Promise<void>;
  connected: boolean;
}

// =============================================================================
// Redis transport
// =============================================================================

class RedisTransport implements Transport {
  readonly name: MessageTransport = 'redis';
  private driver: RedisDriver;
  private source: string;
  connected = false;
  private handlers = new Map<string, MessageHandler[]>();

  constructor(config: MessageBusConfig) {
    this.driver = createRedisDriver(config.redisUrl ? { url: config.redisUrl } : undefined);
    this.source = config.source ?? `node-${process.pid}`;
  }

  async connect(): Promise<boolean> {
    this.connected = await this.driver.connect();
    return this.connected;
  }

  async publish(topic: string, payload: unknown): Promise<void> {
    await this.driver.publish(topic, {
      id: randomUUID(), topic, payload, timestamp: new Date().toISOString(), source: this.source,
    } satisfies BusMessage);
  }

  async subscribe(topic: string, handler: MessageHandler): Promise<void> {
    const list = this.handlers.get(topic) ?? [];
    list.push(handler);
    this.handlers.set(topic, list);
    await this.driver.subscribe(topic, (message) => {
      void this.dispatch(topic, message);
    });
  }

  private async dispatch(topic: string, raw: unknown): Promise<void> {
    const message = coerceMessage(topic, raw, this.source);
    for (const handler of this.handlers.get(topic) ?? []) {
      await handler(message);
    }
  }

  async close(): Promise<void> {
    await this.driver.disconnect();
    this.connected = false;
  }
}

// =============================================================================
// Kafka transport
// =============================================================================

class KafkaTransport implements Transport {
  readonly name: MessageTransport = 'kafka';
  private producer: any = null;
  private consumer: any = null;
  private config: MessageBusConfig;
  private source: string;
  connected = false;
  private handlers = new Map<string, MessageHandler[]>();
  private subscribed = new Set<string>();
  /** KafkaJS allows `subscribe` many times but only one `run`. */
  private running = false;

  constructor(config: MessageBusConfig) {
    this.config = config;
    this.source = config.source ?? `node-${process.pid}`;
  }

  async connect(): Promise<boolean> {
    let Kafka: any;
    try {
      ({ Kafka } = _require('kafkajs'));
    } catch {
      console.warn('[MessageBus] kafkajs not installed — cannot use the kafka transport. Install with: pnpm add kafkajs');
      return false;
    }
    try {
      const brokers = this.config.kafkaBrokers
        ?? (process.env.KAFKA_BROKERS ? process.env.KAFKA_BROKERS.split(',') : ['localhost:9092']);
      const kafka = new Kafka({
        clientId: this.config.kafkaClientId ?? process.env.KAFKA_CLIENT_ID ?? 'optimus',
        brokers,
      });
      this.producer = kafka.producer();
      await this.producer.connect();
      this.consumer = kafka.consumer({
        groupId: this.config.kafkaGroupId ?? process.env.KAFKA_GROUP_ID ?? `optimus-${process.pid}`,
      });
      await this.consumer.connect();
      this.connected = true;
      return true;
    } catch (err) {
      console.warn('[MessageBus] Kafka connection failed:', err instanceof Error ? err.message : String(err));
      return false;
    }
  }

  async publish(topic: string, payload: unknown): Promise<void> {
    if (!this.producer) throw new Error('Kafka producer not connected');
    await this.producer.send({
      topic,
      messages: [{
        value: JSON.stringify({
          id: randomUUID(), topic, payload, timestamp: new Date().toISOString(), source: this.source,
        } satisfies BusMessage),
      }],
    });
  }

  async subscribe(topic: string, handler: MessageHandler): Promise<void> {
    const list = this.handlers.get(topic) ?? [];
    list.push(handler);
    this.handlers.set(topic, list);
    if (this.subscribed.has(topic)) return;
    this.subscribed.add(topic);
    if (!this.consumer) return;
    await this.consumer.subscribe({ topic, fromBeginning: false });
    // `run()` may only be called once per consumer; it logs "consumer#run was
    // called, but the consumer is already running" and ignores the second call.
    // Extra topics are already registered above, and the single handler below
    // dispatches by the message's own topic, so one run covers them all.
    if (this.running) return;
    this.running = true;
    await this.consumer.run({
      eachMessage: async ({ topic: incoming, message }: { topic: string; message: { value: Buffer | null } }) => {
        if (!message.value) return;
        const parsed = JSON.parse(message.value.toString()) as BusMessage;
        for (const h of this.handlers.get(incoming) ?? []) await h(parsed);
      },
    });
  }

  async close(): Promise<void> {
    if (this.producer) await this.producer.disconnect().catch(() => { /* ignore */ });
    if (this.consumer) await this.consumer.disconnect().catch(() => { /* ignore */ });
    this.running = false;
    this.connected = false;
  }
}

// =============================================================================
// RabbitMQ transport
// =============================================================================

class RabbitTransport implements Transport {
  readonly name: MessageTransport = 'rabbitmq';
  private connection: any = null;
  private channel: any = null;
  private config: MessageBusConfig;
  private source: string;
  connected = false;
  private handlers = new Map<string, MessageHandler[]>();

  constructor(config: MessageBusConfig) {
    this.config = config;
    this.source = config.source ?? `node-${process.pid}`;
  }

  async connect(): Promise<boolean> {
    let amqp: any;
    try {
      amqp = _require('amqplib');
    } catch {
      console.warn('[MessageBus] amqplib not installed — cannot use the rabbitmq transport. Install with: pnpm add amqplib');
      return false;
    }
    try {
      const url = this.config.rabbitUrl ?? process.env.RABBITMQ_URL ?? 'amqp://localhost';
      this.connection = await amqp.connect(url);
      this.channel = await this.connection.createChannel();
      this.connected = true;
      return true;
    } catch (err) {
      console.warn('[MessageBus] RabbitMQ connection failed:', err instanceof Error ? err.message : String(err));
      return false;
    }
  }

  async publish(topic: string, payload: unknown): Promise<void> {
    if (!this.channel) throw new Error('RabbitMQ channel not connected');
    await this.channel.assertExchange(topic, 'fanout', { durable: false });
    const message = {
      id: randomUUID(), topic, payload, timestamp: new Date().toISOString(), source: this.source,
    } satisfies BusMessage;
    this.channel.publish(topic, '', Buffer.from(JSON.stringify(message)));
  }

  async subscribe(topic: string, handler: MessageHandler): Promise<void> {
    const list = this.handlers.get(topic) ?? [];
    list.push(handler);
    this.handlers.set(topic, list);
    if (!this.channel) return;
    await this.channel.assertExchange(topic, 'fanout', { durable: false });
    const q = await this.channel.assertQueue('', { exclusive: true });
    await this.channel.bindQueue(q.queue, topic, '');
    await this.channel.consume(q.queue, (msg: { content: Buffer } | null) => {
      if (!msg) return;
      void (async () => {
        const parsed = JSON.parse(msg.content.toString()) as BusMessage;
        for (const h of this.handlers.get(topic) ?? []) await h(parsed);
      })();
    }, { noAck: true });
  }

  async close(): Promise<void> {
    if (this.channel) await this.channel.close().catch(() => { /* ignore */ });
    if (this.connection) await this.connection.close().catch(() => { /* ignore */ });
    this.connected = false;
  }
}

// =============================================================================
// In-process transport
// =============================================================================

class MemoryTransport implements Transport {
  readonly name: MessageTransport = 'memory';
  private emitter = new EventEmitter();
  private source: string;
  connected = true;

  constructor(config: MessageBusConfig) {
    this.emitter.setMaxListeners(0);
    this.source = config.source ?? `node-${process.pid}`;
  }

  async connect(): Promise<boolean> {
    return true;
  }

  async publish(topic: string, payload: unknown): Promise<void> {
    this.emitter.emit(topic, {
      id: randomUUID(), topic, payload, timestamp: new Date().toISOString(), source: this.source,
    } satisfies BusMessage);
  }

  async subscribe(topic: string, handler: MessageHandler): Promise<void> {
    this.emitter.on(topic, (message: BusMessage) => { void handler(message); });
  }

  async close(): Promise<void> {
    this.emitter.removeAllListeners();
  }
}

// =============================================================================
// MessageBus
// =============================================================================

export class MessageBus {
  private transport: Transport;
  private config: MessageBusConfig;
  private stats: BusStats;
  private handlerCount = 0;

  constructor(config: MessageBusConfig = {}) {
    this.config = config;
    this.transport = this.buildTransport(resolveTransport(config));
    this.stats = {
      transport: this.transport.name,
      connected: false,
      published: 0,
      received: 0,
      subscriptions: 0,
      errors: 0,
    };
  }

  private buildTransport(name: MessageTransport): Transport {
    switch (name) {
      case 'redis': return new RedisTransport(this.config);
      case 'kafka': return new KafkaTransport(this.config);
      case 'rabbitmq': return new RabbitTransport(this.config);
      default: return new MemoryTransport(this.config);
    }
  }

  /** Connect, degrading to the in-process transport when the broker is absent. */
  async connect(): Promise<boolean> {
    const timeoutMs = parseInt(process.env.OPTIMUS_BUS_CONNECT_TIMEOUT || '5000', 10);
    let ok = await this.connectWithTimeout(this.transport, timeoutMs);
    if (!ok && this.transport.name !== 'memory') {
      console.warn(`[MessageBus] ${this.transport.name} unavailable — degrading to the in-process bus`);
      // Best-effort close of the half-open broker client before falling back.
      await this.transport.close().catch(() => { /* ignore */ });
      this.transport = new MemoryTransport(this.config);
      ok = await this.transport.connect();
    }
    this.stats.transport = this.transport.name;
    this.stats.connected = ok;
    return ok;
  }

  /**
   * A broker that is unreachable must never hang process startup, so bound the
   * connection attempt and treat a timeout as a failed connection.
   */
  private async connectWithTimeout(transport: Transport, timeoutMs: number): Promise<boolean> {
    if (transport.name === 'memory') return transport.connect();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        transport.connect(),
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  get transportName(): MessageTransport {
    return this.transport.name;
  }

  get isConnected(): boolean {
    return this.transport.connected;
  }

  getStats(): BusStats {
    return { ...this.stats, subscriptions: this.handlerCount };
  }

  async publish<T>(topic: string, payload: T): Promise<void> {
    try {
      await this.transport.publish(topic, payload);
      this.stats.published += 1;
    } catch (err) {
      this.stats.errors += 1;
      throw err;
    }
  }

  async subscribe<T>(topic: string, handler: MessageHandler<T>): Promise<void> {
    const wrapped: MessageHandler = async (message) => {
      this.stats.received += 1;
      try {
        await handler(message as BusMessage<T>);
      } catch (err) {
        this.stats.errors += 1;
        console.error(`[MessageBus] Handler error on ${topic}:`, err instanceof Error ? err.message : String(err));
      }
    };
    await this.transport.subscribe(topic, wrapped);
    this.handlerCount += 1;
  }

  async close(): Promise<void> {
    await this.transport.close();
    this.stats.connected = false;
  }
}

/** Standard topics used across the platform. */
export const BUS_TOPICS = {
  agentEvents: 'optimus.agent.events',
  taskEvents: 'optimus.task.events',
  swarmEvents: 'optimus.swarm.events',
  auditLog: 'optimus.audit.log',
} as const;

function coerceMessage(topic: string, raw: unknown, source: string): BusMessage {
  if (raw && typeof raw === 'object' && 'topic' in raw && 'payload' in raw) {
    return raw as BusMessage;
  }
  return { id: randomUUID(), topic, payload: raw, timestamp: new Date().toISOString(), source };
}

export function createMessageBus(config?: MessageBusConfig): MessageBus {
  return new MessageBus(config);
}
