import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HashEmbeddingProvider, chunkText, normalizeVector } from './embeddings.js';
import { RagEngine, createRagMcpTools } from './rag.js';

describe('chunkText', () => {
  it('returns no chunks for empty input', () => {
    expect(chunkText('')).toEqual([]);
    expect(chunkText('   \n  ')).toEqual([]);
  });

  it('splits long text into overlapping chunks', () => {
    const paragraph = 'Sentence number one. '.repeat(120);
    const chunks = chunkText(paragraph, { chunkSize: 400, overlap: 50 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.text.length).toBeLessThanOrEqual(400);
    // consecutive chunks overlap
    expect(chunks[1].start).toBeLessThan(chunks[0].end);
  });
});

describe('HashEmbeddingProvider', () => {
  it('produces deterministic, normalized vectors', async () => {
    const provider = new HashEmbeddingProvider(128);
    const [a1] = await provider.embed(['hello world agents']);
    const [a2] = await provider.embed(['hello world agents']);
    expect(a1).toEqual(a2);
    const norm = Math.sqrt(a1.reduce((s, v) => s + v * v, 0));
    expect(norm).toBeCloseTo(1, 5);
  });

  it('scores related text higher than unrelated text', async () => {
    const provider = new HashEmbeddingProvider(256);
    const [query] = await provider.embed(['vector database retrieval']);
    const [related] = await provider.embed(['a vector database powers retrieval']);
    const [unrelated] = await provider.embed(['pancakes with maple syrup']);

    const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0);
    expect(dot(query, related)).toBeGreaterThan(dot(query, unrelated));
  });

  it('normalizeVector handles zero vectors', () => {
    expect(normalizeVector([0, 0, 0])).toEqual([0, 0, 0]);
  });
});

describe('RagEngine', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'mimo-rag-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('ingests, searches, lists, and deletes documents', async () => {
    const engine = new RagEngine({
      embeddingProvider: new HashEmbeddingProvider(256),
      persistPath: null,
      chunk: { chunkSize: 200, overlap: 20 },
      minScore: 0.01,
    });

    const ingested = await engine.ingest({
      text: 'MIMO is a multi-agent orchestration framework. It supports MCP servers and RAG.',
      source: 'notes.txt',
      title: 'MIMO overview',
    });

    expect(ingested.chunks).toBeGreaterThan(0);
    expect(engine.getStats().documents).toBe(1);
    expect(engine.getStats().vectors).toBe(ingested.chunks);

    const results = await engine.search('MCP servers', 5);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].source).toBe('notes.txt');

    expect(engine.listDocuments()).toHaveLength(1);

    const deleted = engine.deleteDocument(ingested.document.id);
    expect(deleted).toBe(true);
    expect(engine.getStats().documents).toBe(0);
    expect(engine.getStats().vectors).toBe(0);
  });

  it('persists and reloads the knowledge base', async () => {
    const store = join(dir, 'rag.json');
    const provider = new HashEmbeddingProvider(128);

    const engine = new RagEngine({ embeddingProvider: provider, persistPath: store, minScore: 0.01 });
    await engine.ingest({ text: 'Kubernetes clusters and container orchestration', source: 'k8s.md' });
    expect(await engine.save()).toBe(true);
    expect(existsSync(store)).toBe(true);

    const reloaded = new RagEngine({ embeddingProvider: provider, persistPath: store, minScore: 0.01 });
    const result = await reloaded.load();
    expect(result.loaded).toBe(true);
    expect(result.documents).toBe(1);

    const hits = await reloaded.search('container orchestration', 3);
    expect(hits.length).toBeGreaterThan(0);
  });

  it('re-ingesting the same id replaces the document', async () => {
    const engine = new RagEngine({
      embeddingProvider: new HashEmbeddingProvider(128),
      persistPath: null,
      minScore: 0.01,
    });
    await engine.ingest({ id: 'doc-1', text: 'first version about apples', source: 'a.txt' });
    await engine.ingest({ id: 'doc-1', text: 'second version about oranges', source: 'a.txt' });
    expect(engine.getStats().documents).toBe(1);
    const hits = await engine.search('oranges', 3);
    expect(hits[0].documentId).toBe('doc-1');
  });

  it('exposes MCP tools that operate on the engine', async () => {
    const engine = new RagEngine({
      embeddingProvider: new HashEmbeddingProvider(128),
      persistPath: null,
      minScore: 0.01,
    });
    const tools = createRagMcpTools(engine);
    const names = tools.map((t) => t.name);
    expect(names).toContain('rag_search');
    expect(names).toContain('rag_ingest');

    const ingest = tools.find((t) => t.name === 'rag_ingest')!;
    const search = tools.find((t) => t.name === 'rag_search')!;
    await ingest.handler({ text: 'the quick brown fox jumps', source: 'fox.txt' });
    const result = await search.handler({ query: 'brown fox', k: 3 });
    expect((result.results as unknown[]).length).toBeGreaterThan(0);
  });
});
