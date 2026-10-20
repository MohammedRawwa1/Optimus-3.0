/**
 * Kafka message-bus round-trip probe.
 *
 *   node scripts/kafka-bus-roundtrip.mjs
 *
 * Runs TWO independent processes that share nothing but the broker:
 *   - a subscriber that waits for one message on the audit topic
 *   - a publisher that re-sends the message until it is observed
 *
 * Because the processes do not share memory, a received message can only have
 * travelled through Kafka. Run against the Compose broker with:
 *
 *   KAFKA_BROKERS=localhost:29092 node scripts/kafka-bus-roundtrip.mjs
 *
 * The publisher repeats itself on purpose: a consumer group only starts reading
 * at the end of the log once its partitions are assigned, so a single early
 * publish would land before the subscriber was listening. Exits non-zero if no
 * message arrives within the timeout.
 */

import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const BROKERS = process.env.KAFKA_BROKERS || 'localhost:29092';
const TOPIC = 'optimus.audit.log';
const PUBLISH_ATTEMPTS = 8;
const PUBLISH_INTERVAL_MS = 3000;
const SUBSCRIBE_TIMEOUT_MS =
  PUBLISH_ATTEMPTS * PUBLISH_INTERVAL_MS + 20_000;

// The child runs from a string, so the specifier must be a file:// URL — a bare
// Windows path (C:\...) is rejected by the ESM loader.
const orchestratorEntry = pathToFileURL(
  resolve(here, '../packages/orchestrator/dist/index.js'),
).href;

const childSource = `
import { createMessageBus, BUS_TOPICS } from '${orchestratorEntry}';

const role = process.argv[1]; // with -e, argv is [execPath, ...extraArgs]
// The transport must be explicit: otherwise resolveTransport() falls back to
// the in-process bus when OPTIMUS_MESSAGE_TRANSPORT is unset, and the probe
// would "pass" without a broker ever being involved.
const bus = createMessageBus({
  source: 'probe-' + role,
  transport: 'kafka',
  kafkaBrokers: ['${BROKERS}'],
  kafkaGroupId: 'kafka-bus-probe-' + role + '-' + process.pid,
});

if (!(await bus.connect())) {
  console.error('CONNECT_FAILED');
  process.exit(2);
}

if (role === 'sub') {
  const received = new Promise((res) => {
    bus.subscribe(BUS_TOPICS.auditLog, async (msg) => {
      if (String(msg.payload?.marker ?? '') === 'roundtrip') res(msg);
    });
  });
  console.log('SUB_READY');
  const msg = await Promise.race([
    received,
    new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ${SUBSCRIBE_TIMEOUT_MS})),
  ]);
  console.log('SUB_RECEIVED ' + JSON.stringify({ from: msg.source, marker: msg.payload.marker }));
  await bus.close();
  process.exit(0);
}

// Publisher: give the subscriber time to join and be assigned, then retry.
await new Promise((r) => setTimeout(r, 5000));
for (let i = 0; i < ${PUBLISH_ATTEMPTS}; i++) {
  await bus.publish('${TOPIC}', { marker: 'roundtrip', attempt: i, at: new Date().toISOString() });
  console.log('PUB_SENT attempt=' + i);
  await new Promise((r) => setTimeout(r, ${PUBLISH_INTERVAL_MS}));
}
await bus.close();
process.exit(0);
`;

function run(role) {
  return new Promise((res) => {
    const p = spawn(process.execPath, ['--input-type=module', '-e', childSource, role], {
      // A dummy secret keeps the JWT module from warning about the probe's env.
      env: { ...process.env, KAFKA_BROKERS: BROKERS, JWT_SECRET: process.env.JWT_SECRET || 'bus-probe-secret' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    p.stdout.on('data', (d) => { out += d; process.stdout.write(`[${role}] ${d}`); });
    p.stderr.on('data', (d) => process.stderr.write(`[${role}!] ${d}`));
    p.on('close', (code) => res({ code, out }));
  });
}

const sub = run('sub');
await new Promise((r) => setTimeout(r, 1500));
const pub = run('pub');

const results = await Promise.all([sub, pub]);
const subOk = results[0].out.includes('SUB_RECEIVED');

console.log(
  subOk
    ? '\nRESULT: PASS — a message published by one process was delivered to another through the Kafka broker'
    : '\nRESULT: FAIL — subscriber never received the message',
);
process.exit(subOk ? 0 : 1);
