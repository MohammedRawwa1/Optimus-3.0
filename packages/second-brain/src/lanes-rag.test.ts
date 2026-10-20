import { describe, it, expect, beforeEach } from 'vitest';

import { RagEngine } from './rag.js';
import type { EmbeddingProvider } from './embeddings.js';
import type { LaneEncoder } from './embedding-lanes.js';

/**
 * A provider whose vectors carry no signal: every text maps to the same vector,
 * so the primary lane cannot discriminate between documents. Anything the lane
 * finds therefore has to come from the lane.
 */
function flatProvider(dimensions = 8): EmbeddingProvider {
  return {
    id: 'hash',
    model: 'flat',
    dimensions,
    embed: async (texts: string[]) => texts.map(() => new Array(dimensions).fill(1)),
    healthCheck: async () => ({ ok: true, message: 'flat' }),
  };
}

const VOCAB = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta'];

/** Bag-of-words over a fixed vocabulary — a deliberately different space. */
function keywordEncoder(model = 'keyword-lane', dimension = VOCAB.length, salt = 0): LaneEncoder {
  return {
    model,
    url: 'http://localhost:9999/v1',
    dimension,
    encode: async (texts: string[]) =>
      texts.map((text) => {
        const vector = new Array(dimension).fill(0);
        for (const word of text.toLowerCase().match(/[a-z]+/g) ?? []) {
          const idx = VOCAB.indexOf(word);
          if (idx >= 0 && idx < dimension) vector[idx] += 1;
        }
        if (salt) vector[0] += salt;
        return vector;
      }),
  };
}

function brokenEncoder(reason = 'lane provider down'): LaneEncoder {
  return { model: 'dead', url: 'http://127.0.0.1:1/v1', dimension: 4, encode: async () => { throw new Error(reason); } };
}

function engine(): RagEngine {
  return new RagEngine({ embeddingProvider: flatProvider(), persistPath: null, laneBaseName: 'rag-test' });
}

describe('RagEngine — extra embedding lanes', () => {
  let rag: RagEngine;

  beforeEach(() => {
    rag = engine();
  });

  it('does not run any extra lane until one is registered', async () => {
    await rag.ingest({ id: 'd1', title: 'One', source: 'test', text: 'alpha beta gamma delta' });
    const { results, trace } = await rag.searchWithTrace('alpha', 5);

    expect(results.length).toBeGreaterThan(0);
    expect(trace.laneResults.map((l) => l.lane).sort()).toEqual(['lexical', 'vector']);
    expect(rag.getLaneStats()).toBeNull();
  });

  it('contributes a registered lane to the fusion, by rank', async () => {
    await rag.ingest({ id: 'd1', title: 'One', source: 'test', text: 'alpha beta' });
    await rag.ingest({ id: 'd2', title: 'Two', source: 'test', text: 'gamma delta' });

    const availability = await rag.registerEmbeddingLane(keywordEncoder(), 'keyword');
    expect(availability.available).toBe(true);

    const { results, trace } = await rag.searchWithTrace('gamma delta', 5);
    const lane = trace.laneResults.find((l) => l.lane === 'keyword');

    expect(lane?.hits.length).toBeGreaterThan(0);
    expect(trace.lanes).toContain('keyword');
    // Ranks are recorded per lane, and the raw score is never compared across
    // spaces — only the rank is.
    const winner = results.find((r) => r.documentId === 'd2');
    expect(winner?.laneRanks.keyword).toBeDefined();
    expect(winner?.laneRanks.keyword).toBeLessThanOrEqual(2);
    expect(winner?.lanes).toContain('keyword');
  });

  it('backfills the existing corpus when a lane is registered late', async () => {
    await rag.ingest({ id: 'd1', title: 'One', source: 'test', text: 'alpha beta gamma delta epsilon zeta eta theta' });
    await rag.ingest({ id: 'd2', title: 'Two', source: 'test', text: 'alpha beta' });

    expect(rag.getLaneStats()).toBeNull();
    await rag.registerEmbeddingLane(keywordEncoder(), 'keyword');

    const stats = rag.getLaneStats();
    expect(stats?.laneCount).toBe(rag.getChunks('d1').length + rag.getChunks('d2').length);
    expect(stats?.lanes[0]).toMatchObject({ name: 'keyword', model: 'keyword-lane', dimension: VOCAB.length });
    expect(stats?.lanes[0].fingerprint).toHaveLength(16);
  });

  it('keeps a lane in lockstep with ingestion and deletion', async () => {
    await rag.registerEmbeddingLane(keywordEncoder(), 'keyword');
    await rag.ingest({ id: 'd1', title: 'One', source: 'test', text: 'alpha beta gamma' });
    const afterIngest = rag.getLaneStats()?.laneCount;

    await rag.ingest({ id: 'd2', title: 'Two', source: 'test', text: 'delta epsilon' });
    expect(rag.getLaneStats()?.laneCount).toBeGreaterThan(afterIngest ?? 0);

    rag.deleteDocument('d1');
    expect(rag.getLaneStats()?.laneCount).toBe(rag.getChunks('d2').length);
  });

  it('reports a dead lane as unavailable and keeps retrieving without it', async () => {
    await rag.ingest({ id: 'd1', title: 'One', source: 'test', text: 'alpha beta' });

    const availability = await rag.registerEmbeddingLane(brokenEncoder('provider down'), 'dead');
    expect(availability).toEqual({ name: 'dead', available: false, reason: 'provider down' });

    const { results, trace } = await rag.searchWithTrace('alpha', 5);
    expect(results.length).toBeGreaterThan(0);
    expect(trace.lanes).not.toContain('dead');
  });

  it('survives a lane that starts failing after it was registered', async () => {
    await rag.ingest({ id: 'd1', title: 'One', source: 'test', text: 'alpha beta' });

    let healthy = true;
    const flaky: LaneEncoder = {
      model: 'flaky',
      url: 'http://localhost:9999/v1',
      dimension: VOCAB.length,
      encode: async (texts: string[]) => {
        if (!healthy) throw new Error('connection reset');
        return texts.map((t) => VOCAB.map((w) => (t.includes(w) ? 1 : 0)));
      },
    };
    await rag.registerEmbeddingLane(flaky, 'flaky');
    healthy = false;

    const { results, trace } = await rag.searchWithTrace('alpha', 5);
    expect(results.length).toBeGreaterThan(0);

    const lane = trace.laneResults.find((l) => l.lane === 'flaky');
    expect(lane).toMatchObject({ hits: [] });
    expect(lane?.error).toMatch(/connection reset/);
  });

  it('removes a lane from retrieval', async () => {
    await rag.ingest({ id: 'd1', title: 'One', source: 'test', text: 'alpha beta gamma' });
    await rag.registerEmbeddingLane(keywordEncoder(), 'keyword');
    expect((await rag.searchWithTrace('alpha', 5)).trace.lanes).toContain('keyword');

    expect(rag.removeEmbeddingLane('keyword')).toBe(true);
    expect(rag.removeEmbeddingLane('nope')).toBe(false);

    const { trace } = await rag.searchWithTrace('alpha', 5);
    expect(trace.lanes).not.toContain('keyword');
  });

  it('supports several lanes at once, each with its own space', async () => {
    await rag.ingest({ id: 'd1', title: 'One', source: 'test', text: 'alpha beta gamma delta' });

    await rag.registerEmbeddingLane(keywordEncoder('lane-a'), 'lane-a');
    await rag.registerEmbeddingLane(keywordEncoder('lane-b', VOCAB.length, 0.5), 'lane-b');

    const { trace } = await rag.searchWithTrace('alpha', 5);
    expect(trace.lanes).toEqual(expect.arrayContaining(['lane-a', 'lane-b']));
    expect(rag.getLaneStats()?.lanes.map((l) => l.model)).toEqual(expect.arrayContaining(['lane-a', 'lane-b']));
  });

  it('drops lane vectors when the engine is cleared', async () => {
    await rag.ingest({ id: 'd1', title: 'One', source: 'test', text: 'alpha beta' });
    await rag.registerEmbeddingLane(keywordEncoder(), 'keyword');
    expect(rag.getLaneStats()?.laneCount).toBeGreaterThan(0);

    rag.clear();
    expect(rag.getLaneStats()?.laneCount).toBe(0);
    expect((await rag.searchWithTrace('alpha', 5)).results).toEqual([]);
  });

  it('does not serve a result cached before the lane existed', async () => {
    await rag.ingest({ id: 'd1', title: 'One', source: 'test', text: 'alpha beta gamma' });
    const before = await rag.searchWithTrace('alpha', 5);
    expect(before.trace.lanes).not.toContain('keyword');

    await rag.registerEmbeddingLane(keywordEncoder(), 'keyword');

    // The earlier result was cached under the same corpus version; registering a
    // lane must invalidate it.
    const after = await rag.searchWithTrace('alpha', 5);
    expect(after.trace.lanes).toContain('keyword');
  });
});
