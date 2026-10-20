/**
 * @optimus/second-brain — MIMO 2.6 Second Brain Package
 *
 * Persistent knowledge store, memory management, pattern recognition,
 * vector similarity search with HNSW indexing, memory compression,
 * and session persistence.
 *
 * Adapted from:
 * - Second Brain 2.0: Memory system, knowledge structure
 * - ruflo-main/agentdb: Vector storage, HNSW indexing
 * - ruflo-main/hnsw-lite: HNSW vector search
 * - claude-mem: Memory compression, session persistence
 */

export * from './memory-store.js';
export * from './hnsw-lite.js';
export * from './memory-compressor.js';
export * from './session-persistence.js';
export * from './second-brain-mcp.js';

// Embeddings + RAG
// Pluggable embedding providers (OpenAI / Ollama / HuggingFace / hash fallback)
// and the persistent retrieval-augmented-generation engine.
export * from './embeddings.js';
export * from './rag.js';

// Retrieval latency layer: hybrid lanes, rank fusion, caching, deadline budgets.
export * from './retrieval-cache.js';
export * from './lexical-index.js';
export * from './retrieval-pipeline.js';

// Local-AI storage layer: per-model embedding lanes with
// fingerprints and re-embed migration, plus a disk-backed cache tier that
// survives a restart.
export * from './embedding-lanes.js';
export * from './disk-cache.js';
