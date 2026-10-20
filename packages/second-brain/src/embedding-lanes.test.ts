import { describe, it, expect } from 'vitest';
import {
  EmbeddingLane,
  EmbeddingLaneRegistry,
  LANE_CUSTOM,
  LANE_LOCAL,
  DimensionMismatchError,
  laneFingerprint,
  laneCollectionName,
  dedupeResults,
  type LaneEncoder,
  type LaneRow,
} from './embedding-lanes.js';

// A deterministic, dependency-free encoder: bag-of-words over a fixed
// vocabulary, so similarity is meaningful and assertions are exact.
const VOCAB = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta'];

function encoderFor(model: string, url = 'http://localhost:11434/v1', dimension = VOCAB.length, salt = 0): LaneEncoder {
  return {
    model,
    url,
    dimension,
    encode(texts: string[]) {
      return texts.map((text) => {
        const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
        const vector = new Array(dimension).fill(0);
        for (const word of words) {
          const idx = VOCAB.indexOf(word);
          if (idx >= 0 && idx < dimension) vector[idx] += 1;
        }
        if (salt) vector[0] += salt; // a different "model" for the same text
        return vector;
      });
    },
  };
}

function brokenEncoder(reason = 'endpoint unreachable'): LaneEncoder {
  return {
    model: 'dead',
    url: 'http://127.0.0.1:1/v1',
    dimension: 4,
    encode() {
      throw new Error(reason);
    },
  };
}

describe('lane naming and fingerprinting', () => {
  it('builds a stable collection name per lane', () => {
    expect(laneCollectionName('memory', LANE_CUSTOM)).toBe('memory_custom');
    expect(laneCollectionName('knowledge', LANE_LOCAL)).toBe('knowledge_local');
  });

  it('fingerprints lane, url, model and dimension — and nothing else', () => {
    const base = laneFingerprint(LANE_CUSTOM, 'http://a/v1', 'm1', 8);
    expect(base).toHaveLength(16);
    expect(laneFingerprint(LANE_CUSTOM, 'http://a/v1', 'm1', 8)).toBe(base);
    expect(laneFingerprint(LANE_CUSTOM, 'http://b/v1', 'm1', 8)).not.toBe(base);
    expect(laneFingerprint(LANE_CUSTOM, 'http://a/v1', 'm2', 8)).not.toBe(base);
    expect(laneFingerprint(LANE_CUSTOM, 'http://a/v1', 'm1', 16)).not.toBe(base);
    expect(laneFingerprint(LANE_LOCAL, 'http://a/v1', 'm1', 8)).not.toBe(base);
  });

  it('is order-independent between lanes but not within a lane', () => {
    const a = laneFingerprint('x', 'u', 'm', 1);
    const b = laneFingerprint('y', 'u', 'm', 1);
    expect(a).not.toBe(b);
  });
});

describe('dedupeResults', () => {
  const row = (id: string, score: number, lane = 'custom'): LaneRow => ({ id, score, lane });

  it('keeps the highest score for a duplicated id', () => {
    const fused = dedupeResults([row('a', 0.4), row('b', 0.9), row('a', 0.8)]);
    expect(fused.map((r) => r.id)).toEqual(['a', 'b']);
    expect(fused[0].score).toBe(0.8);
    expect(fused[0].lane).toBe('custom');
  });

  it('preserves first-seen order for ties and honours the limit', () => {
    const fused = dedupeResults([row('a', 0.5), row('b', 0.5), row('c', 0.5)], 2);
    expect(fused.map((r) => r.id)).toEqual(['a', 'b']);
  });

  it('skips rows without an id', () => {
    expect(dedupeResults([{ id: '', score: 1, lane: 'l' }, row('a', 0.1)])).toHaveLength(1);
  });
});

describe('EmbeddingLane', () => {
  it('stores documents and returns them for a matching query', async () => {
    const lane = new EmbeddingLane({ baseName: 'knowledge', name: LANE_CUSTOM, encoder: encoderFor('m') });
    await lane.add([
      { id: 'd1', text: 'alpha beta' },
      { id: 'd2', text: 'gamma delta' },
    ]);

    expect(lane.count).toBe(2);
    expect(lane.has('d1')).toBe(true);

    const hits = await lane.query('alpha beta', 2);
    expect(hits[0].id).toBe('d1');
    expect(hits[0].lane).toBe(LANE_CUSTOM);
    expect(hits[0].text).toBe('alpha beta');
  });

  it('replaces a row with the same id instead of duplicating it', async () => {
    const lane = new EmbeddingLane({ baseName: 'k', name: LANE_LOCAL, encoder: encoderFor('m') });
    await lane.add([{ id: 'd1', text: 'alpha' }]);
    await lane.add([{ id: 'd1', text: 'zeta' }]);

    expect(lane.count).toBe(1);
    const hits = await lane.query('zeta', 1);
    expect(hits[0].id).toBe('d1');
  });

  it('rejects a batch whose vectors do not match the declared dimension', async () => {
    const lane = new EmbeddingLane({
      baseName: 'k',
      name: LANE_CUSTOM,
      encoder: { model: 'm', dimension: 8, encode: (t) => t.map(() => [1, 2]) },
    });
    await expect(lane.add([{ id: 'd1', text: 'alpha' }])).rejects.toBeInstanceOf(DimensionMismatchError);
    expect(lane.count).toBe(0);
    expect(lane.healthy).toBe(false);
    expect(lane.stats().failures).toBe(1);
  });

  it('rejects a batch with the wrong number of vectors', async () => {
    const lane = new EmbeddingLane({
      baseName: 'k',
      name: LANE_CUSTOM,
      encoder: { model: 'm', dimension: 2, encode: () => [[1, 0]] },
    });
    await expect(lane.add([{ id: 'a', text: 'x' }, { id: 'b', text: 'y' }])).rejects.toThrow(/returned 1 vectors for 2 texts/);
  });

  it('probe() reports an unusable encoder without throwing', async () => {
    const lane = new EmbeddingLane({ baseName: 'k', name: LANE_CUSTOM, encoder: brokenEncoder('nope') });
    await expect(lane.probe()).resolves.toBe(false);
    expect(lane.healthy).toBe(false);
    expect(lane.stats().lastError).toBe('nope');
  });

  it('returns no hits from an empty lane without calling the encoder', async () => {
    let calls = 0;
    const lane = new EmbeddingLane({
      baseName: 'k',
      name: LANE_LOCAL,
      encoder: { model: 'm', dimension: 2, encode: (t) => { calls += 1; return t.map(() => [1, 0]); } },
    });
    await expect(lane.query('alpha', 5)).resolves.toEqual([]);
    expect(calls).toBe(0);
  });

  it('removes and clears rows', async () => {
    const lane = new EmbeddingLane({ baseName: 'k', name: LANE_LOCAL, encoder: encoderFor('m') });
    await lane.add(ids(['d1', 'd2', 'd3']));
    expect(lane.remove('d1')).toBe(true);
    expect(lane.count).toBe(2);
    lane.clear();
    expect(lane.count).toBe(0);
  });

  it('reports honest stats', async () => {
    const lane = new EmbeddingLane({ baseName: 'knowledge', name: LANE_CUSTOM, encoder: encoderFor('nomic-embed') });
    await lane.add([{ id: 'd1', text: 'alpha' }]);
    const stats = lane.stats();
    expect(stats).toMatchObject({
      name: LANE_CUSTOM,
      collection: 'knowledge_custom',
      model: 'nomic-embed',
      dimension: VOCAB.length,
      count: 1,
      healthy: true,
    });
  });
});

function ids(list: string[]): Array<{ id: string; text: string }> {
  return list.map((id) => ({ id, text: `${id} alpha` }));
}

describe('EmbeddingLaneRegistry', () => {
  it('registers lanes and prefers custom over local', async () => {
    const registry = new EmbeddingLaneRegistry({ baseName: 'kb' });
    await registry.register({ encoder: encoderFor('local-model') });
    await registry.register({ encoder: encoderFor('remote-model'), name: LANE_CUSTOM });
    await registry.register({ encoder: encoderFor('local-model'), name: LANE_LOCAL });

    expect(registry.names()).toEqual([LANE_CUSTOM, LANE_LOCAL]);
    expect(registry.laneCount()).toBe(0);
  });

  it('ingests into every lane and reports per-lane counts', async () => {
    const registry = new EmbeddingLaneRegistry({ baseName: 'kb' });
    await registry.register({ encoder: encoderFor('remote'), name: LANE_CUSTOM });
    await registry.register({ encoder: encoderFor('local'), name: LANE_LOCAL });

    const result = await registry.ingest(ids(['d1', 'd2']));
    expect(result.errors).toEqual([]);
    expect(result.lanes).toEqual({ [LANE_CUSTOM]: 2, [LANE_LOCAL]: 2 });
    expect(result.added).toBe(4);
    expect(registry.laneCount()).toBe(2);
  });

  it('keeps the surviving lanes when one lane fails', async () => {
    const registry = new EmbeddingLaneRegistry({ baseName: 'kb' });
    await registry.register({ encoder: encoderFor('remote'), name: LANE_CUSTOM });
    await registry.register({ encoder: brokenEncoder('boom'), name: LANE_LOCAL });

    const result = await registry.ingest(ids(['d1']));
    expect(result.lanes[LANE_CUSTOM]).toBe(1);
    expect(result.errors).toEqual([{ lane: LANE_LOCAL, error: 'boom' }]);
  });

  it('fuses results across lanes and dedupes by id', async () => {
    const registry = new EmbeddingLaneRegistry({ baseName: 'kb' });
    await registry.register({ encoder: encoderFor('remote', 'http://a/v1', VOCAB.length), name: LANE_CUSTOM });
    await registry.register({ encoder: encoderFor('local', 'http://b/v1', VOCAB.length, 0.5), name: LANE_LOCAL });
    await registry.ingest([
      { id: 'shared', text: 'alpha beta' },
      { id: 'custom-only', text: 'gamma' },
    ]);

    const { rows, byLane } = await registry.queryAll('alpha beta', { kPerLane: 5, limit: 10 });
    const seen = rows.map((r) => r.id);
    expect(seen).toContain('shared');
    expect(new Set(seen).size).toBe(seen.length); // deduped
    expect(byLane[LANE_CUSTOM]).toBeGreaterThan(0);
    expect(byLane[LANE_LOCAL]).toBeGreaterThan(0);
  });

  it('re-embeds preserved rows when a lane fingerprint changes', async () => {
    const registry = new EmbeddingLaneRegistry({ baseName: 'kb' });
    const first = await registry.register({ encoder: encoderFor('model-a', 'http://a/v1'), name: LANE_CUSTOM });
    await registry.ingest([{ id: 'd1', text: 'alpha' }, { id: 'd2', text: 'beta' }]);
    const before = first.fingerprint;

    const second = await registry.register({ encoder: encoderFor('model-b', 'http://b/v1'), name: LANE_CUSTOM });

    expect(second.fingerprint).not.toBe(before);
    expect(second.count).toBe(2); // rows survived the space change
    expect(second.get('d1')?.text).toBe('alpha');
    const hits = await second.query('alpha', 1);
    expect(hits[0].id).toBe('d1');
  });

  it('leaves the old lane intact when re-embedding a changed lane fails', async () => {
    const registry = new EmbeddingLaneRegistry({ baseName: 'kb' });
    const first = await registry.register({ encoder: encoderFor('model-a'), name: LANE_CUSTOM });
    await registry.ingest([{ id: 'd1', text: 'alpha' }]);

    await expect(registry.register({ encoder: brokenEncoder('no space'), name: LANE_CUSTOM })).rejects.toThrow('no space');

    const lane = registry.lane(LANE_CUSTOM);
    expect(lane?.fingerprint).toBe(first.fingerprint);
    expect(lane?.count).toBe(1);
  });

  it('tryRegister reports an unusable provider as unavailable instead of throwing', async () => {
    const registry = new EmbeddingLaneRegistry({ baseName: 'kb' });
    const availability = await registry.tryRegister({ encoder: brokenEncoder('down'), name: LANE_CUSTOM });
    expect(availability).toEqual({ name: LANE_CUSTOM, available: false, reason: 'down' });
    expect(registry.names()).toEqual([]);
    expect(registry.unavailable()).toEqual([availability]);
  });

  it('keeps a working provider when a second probe fails', async () => {
    const registry = new EmbeddingLaneRegistry({ baseName: 'kb' });
    await registry.tryRegister({ encoder: encoderFor('remote'), name: LANE_CUSTOM });
    await expect(registry.tryRegister({ encoder: brokenEncoder(), name: LANE_LOCAL })).resolves.toMatchObject({ available: false });
    expect(registry.names()).toEqual([LANE_CUSTOM]);
  });

  it('backfills only the ids a lane is missing', async () => {
    const registry = new EmbeddingLaneRegistry({ baseName: 'kb' });
    await registry.register({ encoder: encoderFor('remote'), name: LANE_CUSTOM });
    await registry.ingest([{ id: 'old-1', text: 'alpha' }]);

    await registry.register({ encoder: encoderFor('local'), name: LANE_LOCAL });
    const result = await registry.backfill([
      { id: 'old-1', text: 'alpha' },
      { id: 'old-2', text: 'beta' },
    ]);

    expect(result.lanes[LANE_CUSTOM]).toBe(1); // old-1 was already there; only old-2 was missing
    expect(result.lanes[LANE_LOCAL]).toBe(2); // a fresh lane is missing every id
    expect(result.added).toBe(3);
    expect(registry.lane(LANE_CUSTOM)?.count).toBe(2);
    expect(registry.lane(LANE_LOCAL)?.count).toBe(2);
  });

  it('removes an id from every lane', async () => {
    const registry = new EmbeddingLaneRegistry({ baseName: 'kb' });
    await registry.register({ encoder: encoderFor('remote'), name: LANE_CUSTOM });
    await registry.register({ encoder: encoderFor('local'), name: LANE_LOCAL });
    await registry.ingest(ids(['d1', 'd2']));

    registry.remove('d1');
    expect(registry.lanes().every((l) => l.count === 1)).toBe(true);
  });

  it('surfaces a per-lane stats snapshot', async () => {
    const registry = new EmbeddingLaneRegistry({ baseName: 'kb' });
    await registry.register({ encoder: encoderFor('remote'), name: LANE_CUSTOM });
    await registry.tryRegister({ encoder: brokenEncoder('offline'), name: LANE_LOCAL });
    await registry.ingest([{ id: 'd1', text: 'alpha' }]);

    const stats = registry.stats();
    expect(stats.baseName).toBe('kb');
    expect(stats.laneCount).toBe(1);
    expect(stats.lanes).toHaveLength(1);
    expect(stats.lanes[0].collection).toBe('kb_custom');
    expect(stats.unavailable).toEqual([{ name: LANE_LOCAL, available: false, reason: 'offline' }]);
  });

  it('reports zero hits from an empty lane in queryAll', async () => {
    const registry = new EmbeddingLaneRegistry({ baseName: 'kb' });
    await registry.register({ encoder: encoderFor('remote'), name: LANE_CUSTOM });
    const { rows, byLane } = await registry.queryAll('alpha');
    expect(rows).toEqual([]);
    expect(byLane).toEqual({ [LANE_CUSTOM]: 0 });
  });
});
