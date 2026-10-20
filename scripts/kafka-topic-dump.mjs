/**
 * Dump what is actually in a Kafka topic, from the beginning.
 *
 *   node scripts/kafka-topic-dump.mjs [topic] [maxMessages]
 *
 * The in-container `kafka-console-consumer.sh` reaches the broker through its
 * INTERNAL listener (advertised as `kafka:9092`), which is resolvable from other
 * containers but reports a leader the container itself often cannot dial — so it
 * times out and reports an empty topic even when the log has records. Running a
 * host client against the published listener (29092) avoids that.
 *
 * Uses the kafkajs already installed for the orchestrator package.
 */

import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(resolve(here, '../packages/orchestrator/package.json'));
const { Kafka } = require('kafkajs');

const topic = process.argv[2] || 'optimus.audit.log';
const max = Number(process.argv[3] || 5);
const brokers = (process.env.KAFKA_BROKERS || 'localhost:29092').split(',');

const kafka = new Kafka({ clientId: 'topic-dump', brokers });
const consumer = kafka.consumer({ groupId: `topic-dump-${Date.now()}` });

await consumer.connect();
await consumer.subscribe({ topic, fromBeginning: true });

const seen = [];
await consumer.run({
  eachMessage: async ({ message }) => {
    const value = message.value?.toString() ?? '';
    seen.push({ offset: message.offset, value: value.slice(0, 200) });
    if (seen.length >= max) {
      console.log(JSON.stringify(seen, null, 2));
      console.log(`\nMESSAGES_FOUND=${seen.length}`);
      process.exit(0);
    }
  },
});

setTimeout(async () => {
  console.log(`MESSAGES_FOUND=${seen.length}`);
  if (seen.length === 0) console.log('(topic is empty from offset 0)');
  await consumer.disconnect().catch(() => {});
  process.exit(seen.length > 0 ? 0 : 1);
}, 20_000);
