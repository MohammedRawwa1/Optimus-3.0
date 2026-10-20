import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TtlLruCache, SingleFlight, normalizeQuery, hashText } from './retrieval-cache.js';
import { LexicalIndex, tokenize } from './lexical-index.js';
import { fuseRrf, overlapRerank, withDeadline, RetrievalPipeline, type LaneResult } from './retrieval-pipeline.js';
import { RagEngine } from './rag.js';
import { HashEmbeddingProvider } from './embeddings.js';

// =============================================================================
// Cache primitives
// =============================================================================

describe('TtlLruCache', () => {
  it('evicts least-recently-used entries past capacity', () => {
    const cache = new TtlLruCache<string, number>({ maxEntries: 2 });
    cache.set('a', 1);
    cache.set('b', 2);
    cache.get('a'); // 'a' becomes most-recently-used
    cache.set('c', 3); // evicts the LRU entry, 'b'

    expect(cache.get('a')).toBe(1);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('c')).toBe(3);
    expect(cache.getStats().evictions).toBe(1);
  });

  it('expires entries after the TTL using the injected clock', () => {
    let now = 0;
    const cache = new TtlLruCache<string, string>({ ttlMs: 100, now: () => now });
    cache.set('k', 'v');
    expect(cache.get('k')).toBe('v');

    now = 101;
    expect(cache.get('k')).toBeUndefined();
    expect(cache.getStats().expirations).toBe(1);
  });

  it('reports a hit rate and keeps counters across invalidation', () => {
    const cache = new TtlLruCache<string, number>({ maxEntries: 10 });
    cache.set('a', 1);
    cache.get('a');
    cache.get('missing');

    expect(cache.getStats().hits).toBe(1);
    expect(cache.getStats().misses).toBe(1);
    expect(cache.getStats().hitRate).toBeCloseTo(0.5, 5);

    cache.set('b', 2);
    expect(cache.invalidate()).toBe(2);
    expect(cache.size).toBe(0);
    // Counters survive so hit rate stays meaningful across a reindex.
    expect(cache.getStats().hits).toBe(1);
  });
});

describe('SingleFlight', () => {
  it('runs concurrent identical work exactly once', async () => {
    const flight = new SingleFlight<string, number>();
    let calls = 0;
    const task = async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 20));
      return 42;
    };

    const results = await Promise.all([flight.run('k', task), flight.run('k', task), flight.run('k', task)]);

    expect(results).toEqual([42, 42, 42]);
    expect(calls).toBe(1);
    const stats = flight.getStats();
    expect(stats.started).toBe(1);
    expect(stats.coalesced).toBe(2);
  });

  it('does not cache failures', async () => {
    const flight = new SingleFlight<string, number>();
    let calls = 0;
    const failing = async () => {
      calls += 1;
      throw new Error('boom');
    };

    await expect(flight.run('k', failing)).rejects.toThrow('boom');
    await expect(flight.run('k', failing)).rejects.toThrow('boom');
    // A failed computation must be retried, not replayed from the in-flight map.
    expect(calls).toBe(2);
  });
});

describe('normalizeQuery / hashText', () => {
  it('collapses whitespace and case so equivalent queries share a cache key', () => {
    expect(normalizeQuery('  Budget   Service ')).toBe('budget service');
    expect(normalizeQuery('BUDGET service')).toBe(normalizeQuery('budget   SERVICE'));
  });

  it('produces stable, distinct hashes', () => {
    expect(hashText('hello')).toBe(hashText('hello'));
    expect(hashText('hello')).not.toBe(hashText('hello!'));
  });
});

// =============================================================================
// BM25 lane
// =============================================================================

describe('LexicalIndex (BM25)', () => {
  it('tokenizes identifiers into their parts and keeps the whole token', () => {
    const tokens = tokenize('OPTIMUS_BUS_CONNECT_TIMEOUT camelCase');
    expect(tokens).toContain('optimus_bus_connect_timeout');
    expect(tokens).toContain('timeout');
    expect(tokens).toContain('camelcase');
    expect(tokens).toContain('camel');
  });

  it('ranks an exact identifier match above a merely topical chunk', () => {
    const index = new LexicalIndex();
    index.add({ id: 'exact', text: 'Set OPTIMUS_BUS_CONNECT_TIMEOUT to 15000 to avoid the memory fallback.' });
    index.add({ id: 'topical', text: 'The message bus connects to a broker and may degrade in some situations.' });
    index.add({ id: 'other', text: 'Costs are tracked per session in the ledger.' });

    const hits = index.search('OPTIMUS_BUS_CONNECT_TIMEOUT');
    expect(hits[0].id).toBe('exact');
    expect(hits.map((h) => h.id)).not.toContain('other');
  });

  it('ignores unknown terms instead of failing', () => {
    const index = new LexicalIndex();
    index.add({ id: 'a', text: 'alpha beta gamma' });
    expect(index.search('zzzzz')).toEqual([]);
  });

  it('removes documents incrementally and prunes dangling terms', () => {
    const index = new LexicalIndex();
    index.add({ id: 'a', text: 'unique term here' });
    index.add({ id: 'b', text: 'other content' });
    const termsBefore = index.termCount;

    expect(index.remove('a')).toBe(true);
    expect(index.size).toBe(1);
    expect(index.search('unique')).toEqual([]);
    expect(index.termCount).toBeLessThan(termsBefore);
  });

  it('tracks average document length', () => {
    const index = new LexicalIndex();
    index.add({ id: 'a', text: 'one two three four' });
    index.add({ id: 'b', text: 'five six' });
    expect(index.getStats().avgDocLength).toBe(3);
  });
});

// =============================================================================
// Fusion + rerank + deadline
// =============================================================================

describe('fuseRrf', () => {
  it('ranks a document found by both lanes above one found by only one', () => {
    const lanes: LaneResult[] = [
      { lane: 'vector', ms: 1, hits: [{ id: 'both', score: 0.9, rank: 1 }, { id: 'vectorOnly', score: 0.8, rank: 2 }] },
      { lane: 'lexical', ms: 1, hits: [{ id: 'both', score: 7.1, rank: 1 }, { id: 'lexicalOnly', score: 5.0, rank: 2 }] },
    ];

    const fused = fuseRrf(lanes);
    expect(fused[0].id).toBe('both');
    expect(fused[0].laneScores).toEqual({ vector: 0.9, lexical: 7.1 });
    expect(fused[0].laneRanks).toEqual({ vector: 1, lexical: 1 });
    expect(fused).toHaveLength(3);
  });

  it('is stable for equal scores', () => {
    const lanes: LaneResult[] = [
      { lane: 'vector', ms: 1, hits: [{ id: 'b', score: 1, rank: 1 }] },
      { lane: 'lexical', ms: 1, hits: [{ id: 'a', score: 1, rank: 1 }] },
    ];
    expect(fuseRrf(lanes).map((c) => c.id)).toEqual(['a', 'b']);
  });
});

describe('overlapRerank', () => {
  it('promotes the candidate that actually contains the query terms', () => {
    const ranked = overlapRerank('kafka broker timeout', [
      { id: 'near-tie', text: 'A long passage about messaging infrastructure and delivery guarantees.', priorScore: 0.50 },
      { id: 'on-point', text: 'Increase the kafka broker timeout before the first connect.', priorScore: 0.49 },
    ]);
    expect(ranked[0].id).toBe('on-point');
  });

  it('passes the prior score through when the query has no usable terms', () => {
    const ranked = overlapRerank('', [
      { id: 'a', text: 'x', priorScore: 0.3 },
      { id: 'b', text: 'y', priorScore: 0.7 },
    ]);
    expect(ranked[0].id).toBe('b');
  });
});

describe('withDeadline', () => {
  it('returns the fallback when work overruns', async () => {
    const outcome = await withDeadline(new Promise<number>((r) => setTimeout(() => r(1), 50)), 5, -1);
    expect(outcome.timedOut).toBe(true);
    expect(outcome.value).toBe(-1);
  });

  it('returns the real value when work finishes in time', async () => {
    const outcome = await withDeadline(Promise.resolve(7), 1000, -1);
    expect(outcome.timedOut).toBe(false);
    expect(outcome.value).toBe(7);
  });

  it('treats a rejected promise as a timeout rather than throwing', async () => {
    const outcome = await withDeadline(Promise.reject(new Error('backend down')), 1000, 'fallback');
    expect(outcome.value).toBe('fallback');
    expect(outcome.timedOut).toBe(true);
  });
});

// =============================================================================
// Pipeline
// =============================================================================

interface Harness {
  pipeline: RetrievalPipeline;
  counts: { embed: number; vector: number; lexical: number; rerank: number };
}

/**
 * Build a pipeline whose lanes record how often they are invoked, so cache and
 * coalescing behaviour can be asserted rather than inferred from timings.
 */
function makeHarness(options: {
  embedDelayMs?: number;
  corpus?: Array<{ id: string; text: string }>;
  deadlineMs?: number;
  rerank?: boolean;
} = {}): Harness {
  const counts = { embed: 0, vector: 0, lexical: 0, rerank: 0 };
  const corpus = options.corpus ?? [
    { id: 'c1', text: 'kafka broker timeout configuration' },
    { id: 'c2', text: 'redis sentinel failover' },
  ];
  const texts = new Map(corpus.map((c) => [c.id, c.text]));

  const pipeline = new RetrievalPipeline(
    {
      embedQuery: async (query) => {
        counts.embed += 1;
        if (options.embedDelayMs) await new Promise((r) => setTimeout(r, options.embedDelayMs));
        // A trivially deterministic "vector": the query length decides the rank.
        return [query.length, 1, 0];
      },
      vectorLane: async (_vector, k) => {
        counts.vector += 1;
        return corpus.slice(0, k).map((c, i) => ({ id: c.id, score: 1 - i * 0.1, rank: i + 1 }));
      },
      lexicalLane: async (query, k) => {
        counts.lexical += 1;
        const terms = query.toLowerCase().split(/\s+/);
        return corpus
          .filter((c) => terms.some((t) => t && c.text.includes(t)))
          .slice(0, k)
          .map((c, i) => ({ id: c.id, score: 5 - i, rank: i + 1 }));
      },
      textOf: (id) => texts.get(id),
      ...(options.rerank
        ? {
            rerank: async (_query, ids) => {
              counts.rerank += 1;
              return [...ids].reverse().map((id, i) => ({ id, score: i }));
            },
          }
        : {}),
    },
    { deadlineMs: options.deadlineMs ?? 500 },
  );

  return { pipeline, counts };
}

describe('RetrievalPipeline', () => {
  it('serves a repeated query from the result cache without touching a lane', async () => {
    const { pipeline, counts } = makeHarness();

    const first = await pipeline.retrieve({ query: 'kafka timeout', k: 2, minScore: 0 });
    expect(first.trace.cache.result).toBe('miss');
    expect(counts.embed).toBe(1);
    expect(counts.vector).toBe(1);

    const second = await pipeline.retrieve({ query: '  KAFKA   timeout ', k: 2, minScore: 0 });
    expect(second.trace.cache.result).toBe('hit');
    expect(second.trace.cache.embedding).toBe('skipped');
    // No extra lane work: the second call was answered from cache.
    expect(counts.embed).toBe(1);
    expect(counts.vector).toBe(1);
    expect(pipeline.latency.cacheHitRate).toBeGreaterThan(0);
  });

  it('reuses the query embedding across different k values', async () => {
    const { pipeline, counts } = makeHarness();
    await pipeline.retrieve({ query: 'kafka timeout', k: 2, minScore: 0 });
    const second = await pipeline.retrieve({ query: 'kafka timeout', k: 5, minScore: 0 });

    expect(second.trace.cache.result).toBe('miss'); // different k, different result key
    expect(second.trace.cache.embedding).toBe('hit'); // but the embedding is reused
    expect(counts.embed).toBe(1);
  });

  it('coalesces concurrent identical queries into one computation', async () => {
    const { pipeline, counts } = makeHarness({ embedDelayMs: 25 });

    await Promise.all([
      pipeline.retrieve({ query: 'redis sentinel', k: 2, minScore: 0 }),
      pipeline.retrieve({ query: 'redis sentinel', k: 2, minScore: 0 }),
      pipeline.retrieve({ query: 'redis sentinel', k: 2, minScore: 0 }),
    ]);

    expect(counts.embed).toBe(1);
    expect(pipeline.singleFlightStats.coalesced).toBe(2);
  });

  it('invalidates cached results when the corpus changes but keeps embeddings', async () => {
    const { pipeline, counts } = makeHarness();
    await pipeline.retrieve({ query: 'kafka timeout', k: 2, minScore: 0 });
    expect(counts.vector).toBe(1);

    pipeline.invalidate();

    const after = await pipeline.retrieve({ query: 'kafka timeout', k: 2, minScore: 0 });
    expect(after.trace.cache.result).toBe('miss'); // corpus changed -> re-retrieve
    expect(counts.vector).toBe(2);
    // The embedding does not depend on the corpus, so it survives.
    expect(after.trace.cache.embedding).toBe('hit');
    expect(counts.embed).toBe(1);
  });

  it('still returns fused results when the embedding backend overruns the budget', async () => {
    const { pipeline } = makeHarness({ embedDelayMs: 200, deadlineMs: 40 });

    const outcome = await pipeline.retrieve({ query: 'kafka broker timeout', k: 2, minScore: 0 });

    // The vector lane is skipped, but the lexical lane answers within budget.
    expect(outcome.trace.deadlineHit).toBe(true);
    expect(outcome?.candidates.length).toBeGreaterThan(0);
    expect(outcome.trace.lanes).toContain('lexical');
  });

  it('can skip the lexical lane for a vector-only comparison', async () => {
    const { pipeline, counts } = makeHarness();
    await pipeline.retrieve({ query: 'kafka timeout', k: 2, minScore: 0, useLexical: false });
    expect(counts.lexical).toBe(0);
  });

  it('ranks by reranker order when a reranker is configured', async () => {
    const { pipeline, counts } = makeHarness({ rerank: true });
    const outcome = await pipeline.retrieve({ query: 'kafka timeout', k: 2, minScore: 0 });
    expect(counts.rerank).toBe(1);
    // The fake reranker reverses the fused order.
    expect(outcome.candidates[0].id).toBe('c2');
  });

  it('records per-stage timings in the trace', async () => {
    const { pipeline } = makeHarness({ embedDelayMs: 10 });
    const outcome = await pipeline.retrieve({ query: 'kafka timeout', k: 2, minScore: 0 });
    const { trace } = outcome;
    expect(trace.embedMs).toBeGreaterThanOrEqual(10);
    expect(trace.totalMs).toBeGreaterThanOrEqual(trace.embedMs);
    expect(trace.laneResults.length).toBeGreaterThan(0);
    expect(trace.cache.result).toBe('miss');
  });
});

// =============================================================================
// RagEngine integration + persistence regression
// =============================================================================

describe('RagEngine hybrid retrieval', () => {
  it('uses both lanes and reports fused metadata', async () => {
    const engine = new RagEngine({ embeddingProvider: new HashEmbeddingProvider(256), minScore: -1 });
    await engine.ingest({ id: 'd1', text: 'Configure OPTIMUS_BUS_CONNECT_TIMEOUT for the kafka broker.', source: 'a.txt' });
    await engine.ingest({ id: 'd2', text: 'The gallery stores generated images by theme.', source: 'b.txt' });

    const { results, trace } = await engine.searchWithTrace('OPTIMUS_BUS_CONNECT_TIMEOUT', 3);

    expect(results.length).toBeGreaterThan(0);
    expect(results[0].source).toBe('a.txt');
    expect(trace.cache.result).toBe('miss');
    // The exact identifier should be found by the lexical lane.
    expect(results[0].lanes).toContain('lexical');
    expect(results[0].fusedScore).toBeGreaterThan(0);
  });

  it('serves the second identical query from cache', async () => {
    const engine = new RagEngine({ embeddingProvider: new HashEmbeddingProvider(128), minScore: -1 });
    await engine.ingest({ id: 'd1', text: 'alpha beta gamma delta', source: 'a.txt' });

    const first = await engine.searchWithTrace('gamma delta', 3);
    const second = await engine.searchWithTrace('gamma delta', 3);

    expect(first.trace.cache.result).toBe('miss');
    expect(second.trace.cache.result).toBe('hit');
    expect(second.results.map((r) => r.chunkId)).toEqual(first.results.map((r) => r.chunkId));
  });

  it('keeps the lexical lane in step with deletes', async () => {
    const engine = new RagEngine({ embeddingProvider: new HashEmbeddingProvider(128), minScore: -1 });
    await engine.ingest({ id: 'd1', text: 'uniqueterm in this document', source: 'a.txt' });
    const before = await engine.search('uniqueterm', 3);
    expect(before.length).toBeGreaterThan(0);

    engine.deleteDocument('d1');
    const after = await engine.search('uniqueterm', 3);
    expect(after).toEqual([]);
    expect(engine.getRetrievalStats().lexical.documents).toBe(0);
  });

  it('reports retrieval latency and cache statistics', async () => {
    const engine = new RagEngine({ embeddingProvider: new HashEmbeddingProvider(128), minScore: -1 });
    await engine.ingest({ id: 'd1', text: 'cost ledger per session', source: 'a.txt' });
    await engine.search('cost ledger', 3);

    const stats = engine.getRetrievalStats();
    expect(stats.latency.count).toBe(1);
    expect(stats.latency.p50Ms).toBeGreaterThanOrEqual(0);
    expect(stats.lexical.documents).toBeGreaterThan(0);
    expect(stats.embeddingCache.size).toBeGreaterThan(0);
  });
});

describe('RagEngine persistence', () => {
  it('does not drop previously persisted vectors when a later session ingests', async () => {
    // Regression: load() restored the vector index but not the cache that
    // serialization reads, so the next save() wrote an empty `vectors` array and
    // every embedding from earlier sessions was lost.
    const dir = mkdtempSync(join(tmpdir(), 'rag-persist-'));
    const store = join(dir, 'rag.json');
    try {
      const provider = () => new HashEmbeddingProvider(128);

      const first = new RagEngine({ embeddingProvider: provider(), persistPath: store, minScore: -1 });
      const a = await first.ingest({ id: 'doc-a', text: 'session one content about brokers', source: 'a.txt' });
      expect(await first.save()).toBe(true);

      const second = new RagEngine({ embeddingProvider: provider(), persistPath: store, minScore: -1 });
      const loaded = await second.load();
      expect(loaded.documents).toBe(1);
      const b = await second.ingest({ id: 'doc-b', text: 'session two content about ledgers', source: 'b.txt' });
      expect(await second.save()).toBe(true);

      const third = new RagEngine({ embeddingProvider: provider(), persistPath: store, minScore: -1 });
      const reloaded = await third.load();
      expect(reloaded.documents).toBe(2);
      // Both documents' vectors must still be present.
      expect(third.getStats().vectors).toBe(a.chunks + b.chunks);
      expect(third.getStats().chunks).toBe(a.chunks + b.chunks);

      // And the reloaded corpus is searchable through both lanes.
      const hits = await third.search('brokers', 3);
      expect(hits.length).toBeGreaterThan(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('writes atomically and leaves no temp file behind', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rag-atomic-'));
    const store = join(dir, 'rag.json');
    try {
      const engine = new RagEngine({
        embeddingProvider: new HashEmbeddingProvider(64),
        persistPath: store,
        minScore: -1,
      });
      await engine.ingest({ id: 'd1', text: 'atomic write check', source: 'a.txt' });
      await engine.save();

      expect(existsSync(store)).toBe(true);
      expect(existsSync(`${store}.${process.pid}.tmp`)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reuses chunk embeddings for text already seen', async () => {
    const engine = new RagEngine({ embeddingProvider: new HashEmbeddingProvider(128), minScore: -1 });
    const spy = vi.spyOn(engine.embeddingProvider, 'embed');

    await engine.ingest({ id: 'd1', text: 'shared boilerplate content here', source: 'a.txt' });
    const firstCalls = spy.mock.calls.length;
    expect(firstCalls).toBeGreaterThan(0);

    // Re-ingesting identical text must not re-embed it.
    await engine.ingest({ id: 'd2', text: 'shared boilerplate content here', source: 'b.txt' });
    expect(spy.mock.calls.length).toBe(firstCalls);

    spy.mockRestore();
  });
});
