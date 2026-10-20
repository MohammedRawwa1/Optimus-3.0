/**
 * RAG retrieval latency benchmark.
 *
 *   node scripts/rag-latency-bench.mjs [chunks] [embedLatencyMs]
 *
 * Measures the real engine (packages/second-brain), not a model of it, on a
 * synthetic corpus. Two numbers matter:
 *
 *   1. Cold vs warm query latency — how much a repeated query costs once the
 *      result cache is warm.
 *   2. Vector-only vs hybrid — whether adding a second retrieval lane costs
 *      extra wall time (it should NOT: the lanes run concurrently, so the
 *      request is bounded by the slower lane, not their sum).
 *
 * `embedLatencyMs` (default 25) injects a delay into the embedding provider to
 * stand in for a real embedding API round-trip. The bundled hash embedder is
 * local and effectively free, which would hide the exact cost this
 * architecture exists to avoid. Every number below that depends on it is
 * labelled as such.
 *
 * This is a local micro-benchmark: it proves the architecture's behaviour
 * (cache hits, coalescing, concurrency) rather than any particular model's
 * throughput.
 */

import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(resolve(here, '../packages/second-brain/package.json'));
const { RagEngine, RetrievalPipeline, HashEmbeddingProvider } = require(
  resolve(here, '../packages/second-brain/dist/index.js'),
);

const CHUNKS = Number(process.argv[2] || 2000);
const EMBED_LATENCY_MS = Number(process.argv[3] ?? 25);

// ---------------------------------------------------------------------------
// Synthetic corpus
// ---------------------------------------------------------------------------

const TOPICS = [
  'kafka broker timeout and consumer group rebalance',
  'redis sentinel failover and master promotion',
  'postgres replication slot lag monitoring',
  'reciprocal rank fusion for hybrid retrieval',
  'embedding cache invalidation on corpus change',
  'workflow DAG scheduling with cancellation',
  'token ledger cost attribution per session',
  'kubernetes horizontal pod autoscaling thresholds',
];

function buildCorpus(n) {
  const docs = [];
  for (let i = 0; i < n; i++) {
    const topic = TOPICS[i % TOPICS.length];
    docs.push({
      id: `doc-${i}`,
      text: `Section ${i}. ${topic}. Detail ${i}: the retry budget is bounded and the fallback is explicit. ` +
        `Identifier OPTIMUS_TOPIC_${i}_MODE controls the behaviour.`,
      source: `corpus/${i}.md`,
    });
  }
  return docs;
}

// ---------------------------------------------------------------------------
// Instrumented embedder: counts calls, adds a realistic delay
// ---------------------------------------------------------------------------

/**
 * Count embedding calls and, optionally, impose a realistic round-trip.
 *
 * `applyLatency` is flipped explicitly by the benchmark: ON while measuring
 * queries (every query embedding pays a full backend round-trip) and OFF while
 * building the corpus (so setup time does not dominate, and so a
 * single-chunk document is not mistaken for a query).
 */
function instrumentedProvider(dimensions = 384, latencyMs = 0) {
  const inner = new HashEmbeddingProvider(dimensions);
  let calls = 0;
  let delayedCalls = 0;
  const state = { applyLatency: false };
  return {
    get id() { return inner.id; },
    get model() { return inner.model; },
    get dimensions() { return inner.dimensions; },
    get calls() { return calls; },
    get delayedCalls() { return delayedCalls; },
    set applyLatency(on) { state.applyLatency = on; },
    async embed(texts) {
      calls += 1;
      if (latencyMs > 0 && state.applyLatency) {
        delayedCalls += 1;
        await new Promise((r) => setTimeout(r, latencyMs));
      }
      return inner.embed(texts);
    },
    healthCheck: () => inner.healthCheck(),
  };
}

function percentile(samples, q) {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

function summarize(label, samples) {
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
  return {
    label,
    n: samples.length,
    p50: +percentile(samples, 0.5).toFixed(2),
    p95: +percentile(samples, 0.95).toFixed(2),
    mean: +mean.toFixed(2),
  };
}

function table(rows) {
  const w = Math.max(...rows.map((r) => r.label.length));
  console.log(`${'case'.padEnd(w)}  n     p50ms   p95ms   meanMs`);
  console.log('-'.repeat(w + 30));
  for (const r of rows) {
    console.log(
      `${r.label.padEnd(w)}  ${String(r.n).padEnd(5)} ${String(r.p50).padEnd(7)} ${String(r.p95).padEnd(7)} ${r.mean}`,
    );
  }
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

const corpus = buildCorpus(CHUNKS);
console.log(`corpus: ${CHUNKS} documents`);
console.log(`embedding backend: hash provider + ${EMBED_LATENCY_MS}ms simulated round-trip\n`);

// Latency is off during corpus setup, then switched on for the query phases.
const ingestProvider = instrumentedProvider(384, EMBED_LATENCY_MS);
const engine = new RagEngine({ embeddingProvider: ingestProvider, minScore: -1 });

const ingestStart = Date.now();
for (const doc of corpus) {
  await engine.ingest({ id: doc.id, text: doc.text, source: doc.source });
}
const ingestMs = Date.now() - ingestStart;
console.log(
  `ingest: ${ingestMs}ms for ${CHUNKS} docs (${(ingestMs / CHUNKS).toFixed(2)}ms/doc), ` +
    `${ingestProvider.calls} embedding calls\n`,
);

const stats = engine.getStats();
console.log(`index: ${stats.documents} docs, ${stats.chunks} chunks, ${stats.vectors} vectors\n`);

// Re-ingesting unchanged text must cost no embedding calls at all.
const memoProvider = instrumentedProvider(384, 0);
const memoEngine = new RagEngine({ embeddingProvider: memoProvider, minScore: -1 });
await memoEngine.ingest({ id: 'm1', text: corpus[0].text, source: 'x' });
const before = memoProvider.calls;
await memoEngine.ingest({ id: 'm2', text: corpus[0].text, source: 'y' });
console.log(`chunk-embedding memo: re-ingesting identical text used ${memoProvider.calls - before} extra embedding call(s)\n`);

const QUERIES = [
  'kafka broker timeout',
  'redis sentinel failover',
  'reciprocal rank fusion hybrid retrieval',
  'token ledger cost per session',
  'kubernetes autoscaling thresholds',
];

const ROUNDS = 20;

// From here on, embedding a query costs a real backend round-trip.
ingestProvider.applyLatency = true;

// 1. Cold: unique query each time => cache miss => embed + lanes.
const coldSamples = [];
for (let i = 0; i < ROUNDS; i++) {
  const q = `${QUERIES[i % QUERIES.length]} run${i}`;
  const started = performance.now();
  await engine.search(q, 5);
  coldSamples.push(performance.now() - started);
}

// 2. Warm: the same query repeated => result cache hit.
const warmQuery = 'kafka broker timeout warm';
await engine.search(warmQuery, 5);
const warmSamples = [];
for (let i = 0; i < ROUNDS; i++) {
  const started = performance.now();
  await engine.search(warmQuery, 5);
  warmSamples.push(performance.now() - started);
}

// 2b. Same query with a different k: the RESULT cache misses (different key)
// but the QUERY EMBEDDING is reused, so no backend round-trip is paid. This is
// the pattern behind "user changes the result count" in a UI.
const reuseSamples = [];
const reuseQuery = 'embedding cache reuse across different k';
await engine.searchWithTrace(reuseQuery, 4); // prime the embedding cache
for (let i = 0; i < ROUNDS; i++) {
  const started = performance.now();
  await engine.searchWithTrace(reuseQuery, 5 + i);
  reuseSamples.push(performance.now() - started);
}

// 3. Vector-only vs hybrid, both cold, same realistic backend.
const vectorOnlySamples = [];
const hybridSamples = [];
for (let i = 0; i < ROUNDS; i++) {
  const vq = `vector only ${i} topic kafka broker`;
  let started = performance.now();
  await engine.searchWithTrace(vq, 5, undefined, { useLexical: false, useRerank: false });
  vectorOnlySamples.push(performance.now() - started);

  const hq = `hybrid ${i} topic kafka broker`;
  started = performance.now();
  await engine.searchWithTrace(hq, 5, undefined, { useLexical: true, useRerank: true });
  hybridSamples.push(performance.now() - started);
}

table([
  summarize('cold (cache miss, embed+lanes)', coldSamples),
  summarize('warm (result cache hit)', warmSamples),
  summarize('embedding-cache reuse (new k)', reuseSamples),
  summarize('vector-only lane (cold)', vectorOnlySamples),
  summarize('hybrid 2 lanes + rerank (cold)', hybridSamples),
]);

// 4. Coalescing: N concurrent IDENTICAL cold queries sharing one computation.
const burst = 24;
const burstQuery = 'coalesced burst query that is not cached yet';
const sfBefore = engine.getRetrievalStats().singleFlight;
const burstStarted = performance.now();
await Promise.all(Array.from({ length: burst }, () => engine.search(burstQuery, 5)));
const burstMs = performance.now() - burstStarted;
const sfAfter = engine.getRetrievalStats().singleFlight;
const started = sfAfter.started - sfBefore.started;
const coalesced = sfAfter.coalesced - sfBefore.coalesced;
console.log(
  `\ncoalescing: ${burst} concurrent identical queries in ${burstMs.toFixed(1)}ms — ` +
    `${started} computation(s) started, ${coalesced} joined in-flight work ` +
    `(${burst - started} avoided)`,
);
// Serialised, the same burst would cost `burst` embedding round-trips.
console.log(
  `            without coalescing those would be ${burst} embedding round-trips ` +
    `(~${burst * EMBED_LATENCY_MS}ms of backend work) instead of ${started}.`,
);

const retrieval = engine.getRetrievalStats();
console.log(
  `\nlatency: p50=${retrieval.latency.p50Ms.toFixed(2)}ms p95=${retrieval.latency.p95Ms.toFixed(2)}ms ` +
    `cacheHitRate=${(retrieval.latency.cacheHitRate * 100).toFixed(1)}%`,
);
console.log(
  `caches: result ${retrieval.resultCache.hits} hits/${retrieval.resultCache.misses} misses, ` +
    `query-embeddings ${retrieval.embeddingCache.hits} hits/${retrieval.embeddingCache.misses} misses`,
);
console.log(
  `lexical lane: ${retrieval.lexical.documents} docs, ${retrieval.lexical.terms} terms, ` +
    `avg length ${retrieval.lexical.avgDocLength.toFixed(1)}`,
);
