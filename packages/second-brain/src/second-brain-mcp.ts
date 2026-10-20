/**
 * Second Brain MCP Tools — Adapted from claude-mem search/timeline/get_observations pattern
 *
 * Exposes the MemoryStore, MemoryCompressor, and MemorySessionManager as MCP
 * tools so agents can search, store, and retrieve memories through the MCP protocol.
 *
 * This mirrors the claude-mem 3-layer workflow:
 *   Layer 1: memory_search → Get index of results with IDs
 *   Layer 2: memory_timeline → Get context around interesting results
 *   Layer 3: memory_get_observations → Fetch full details ONLY for filtered IDs
 *
 * Additional tools: memory_store, memory_stats, memory_consolidate
 */

import { MemoryStore, MemoryEntry, MemoryQuery } from './memory-store.js';
import { MemoryCompressor } from './memory-compressor.js';
import { MemorySessionManager } from './session-persistence.js';

// ─── MCP Tool Interface ─────────────────────────────────────────────────────

interface MCPToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /**
   * Handler returns a structured MCP response (content array + optional error flag).
   * This is compatible with MCPServer's ToolHandler (Record<string, unknown>) since
   * the structured response is a subtype of Record<string, unknown>.
   * Register via adapter: (args) => tool.handler(args) as Promise<Record<string, unknown>>
   */
  handler: (args: Record<string, unknown>) => Promise<{ content: Array<{ type: string; text: string }>; isError?: boolean }>;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatJsonResult(payload: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
  };
}

function formatError(message: string) {
  return {
    content: [{ type: 'text' as const, text: message }],
    isError: true as const,
  };
}

function requireString(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`"${key}" is required`);
  }
  return value;
}

function clampInt(raw: unknown, defaultVal: number, min: number, max: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return defaultVal;
  return Math.min(Math.max(min, Math.trunc(raw)), max);
}

// ─── Tool Factory ────────────────────────────────────────────────────────────

export function createSecondBrainMcpTools(
  memoryStore: MemoryStore,
  compressor?: MemoryCompressor,
  sessionManager?: MemorySessionManager,
): MCPToolDef[] {
  const tools: MCPToolDef[] = [];

  // ── Layer 1: memory_search ────────────────────────────────────────────────
  tools.push({
    name: 'memory_search',
    description:
      'Layer 1: Search memory. Returns index with IDs (~50-100 tokens/result). ' +
      'Parameters: query (text search), type (fact|pattern|insight|decision|reference|observation), ' +
      'tags (comma-separated), minConfidence (0-1), limit (max 100). ' +
      'ALWAYS use this first before fetching full details.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Text search query (matches content and tags)' },
        type: { type: 'string', description: 'Filter by entry type', enum: ['fact', 'pattern', 'insight', 'decision', 'reference', 'observation'] },
        tags: { type: 'string', description: 'Comma-separated tag filter' },
        minConfidence: { type: 'number', description: 'Minimum confidence threshold (0-1)', minimum: 0, maximum: 1 },
        limit: { type: 'number', description: 'Max results (default 20, max 100)', minimum: 1, maximum: 100 },
        offset: { type: 'number', description: 'Pagination offset', minimum: 0 },
      },
    },
    handler: async (args) => {
      try {
        const query: MemoryQuery = {};

        if (args.type) query.type = args.type as string;
        if (typeof args.minConfidence === 'number') query.minConfidence = args.minConfidence;
        if (typeof args.limit === 'number') query.limit = clampInt(args.limit, 20, 1, 100);
        if (typeof args.offset === 'number') query.offset = Math.max(0, args.offset as number);

        if (typeof args.query === 'string' && args.query.trim().length > 0) {
          query.search = args.query.trim();
        }

        if (typeof args.tags === 'string' && args.tags.trim().length > 0) {
          query.tags = args.tags.split(',').map(t => t.trim()).filter(Boolean);
        }

        const results = memoryStore.query(query);

        // Return compact index format (IDs + summaries)
        const index = results.map(e => ({
          id: e.id,
          type: e.type,
          confidence: e.confidence,
          tags: e.tags,
          source: e.source,
          created: e.createdAt,
          summary: e.content.length > 150 ? e.content.slice(0, 150) + '...' : e.content,
        }));

        return formatJsonResult({
          count: index.length,
          total: memoryStore.getStats().totalEntries,
          results: index,
          hint: 'Use memory_timeline with an ID for context, or memory_get_observations with IDs to fetch full details.',
        });
      } catch (err) {
        return formatError(`memory_search failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  });

  // ── Layer 2: memory_timeline ──────────────────────────────────────────────
  tools.push({
    name: 'memory_timeline',
    description:
      'Layer 2: Get chronological context around a specific memory entry. ' +
      'Parameters: anchor (entry ID to center timeline around, required) OR query (finds best match automatically), ' +
      'depth_before (entries before, default 3), depth_after (entries after, default 3).',
    inputSchema: {
      type: 'object',
      properties: {
        anchor: { type: 'string', description: 'Memory entry ID to center the timeline around' },
        query: { type: 'string', description: 'Query to auto-find anchor (if anchor not provided)' },
        depth_before: { type: 'number', description: 'Entries before anchor (default 3)', minimum: 0, maximum: 20 },
        depth_after: { type: 'number', description: 'Entries after anchor (default 3)', minimum: 0, maximum: 20 },
      },
    },
    handler: async (args) => {
      try {
        let anchorId: string | undefined = args.anchor as string | undefined;

        // If no anchor, try to find one via query
        if (!anchorId && typeof args.query === 'string') {
          const searchResults = memoryStore.query({ search: args.query, limit: 5 });
          if (searchResults.length > 0) {
            anchorId = searchResults[0].id;
          }
        }

        if (!anchorId) {
          return formatError('memory_timeline: "anchor" (entry ID) or "query" (to auto-find anchor) is required');
        }

        const anchor = memoryStore.get(anchorId);
        if (!anchor) {
          return formatError(`memory_timeline: entry not found: ${anchorId}`);
        }

        // Get entries sorted by date (limit to 500 to prevent unbounded allocation)
        const allEntries = memoryStore.query({ limit: 500 }).sort(
          (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
        );

        const anchorIndex = allEntries.findIndex(e => e.id === anchorId);
        if (anchorIndex === -1) {
          return formatError(`memory_timeline: anchor entry not found in sorted index: ${anchorId}`);
        }

        const before = clampInt(args.depth_before, 3, 0, 20);
        const after = clampInt(args.depth_after, 3, 0, 20);

        const start = Math.max(0, anchorIndex - before);
        const end = Math.min(allEntries.length, anchorIndex + after + 1);

        const timeline = allEntries.slice(start, end).map(e => ({
          id: e.id,
          type: e.type,
          confidence: e.confidence,
          tags: e.tags,
          created: e.createdAt,
          isAnchor: e.id === anchorId,
          summary: e.content.length > 200 ? e.content.slice(0, 200) + '...' : e.content,
        }));

        return formatJsonResult({
          anchor: { id: anchor.id, type: anchor.type, created: anchor.createdAt },
          position: { index: anchorIndex, total: allEntries.length },
          depth: { before: anchorIndex - start, after: end - anchorIndex - 1 },
          timeline,
          hint: 'Use memory_get_observations with specific IDs to fetch full details.',
        });
      } catch (err) {
        return formatError(`memory_timeline failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  });

  // ── Layer 3: memory_get_observations ──────────────────────────────────────
  tools.push({
    name: 'memory_get_observations',
    description:
      'Layer 3: Fetch full details for specific memory entries by IDs. ' +
      'Parameters: ids (array of entry IDs, required). ' +
      'ALWAYS batch multiple IDs — never fetch one at a time. ' +
      'Returns complete content (~500-1000 tokens/result).',
    inputSchema: {
      type: 'object',
      properties: {
        ids: {
          type: 'array',
          items: { type: 'string' },
          description: 'Array of memory entry IDs to fetch',
        },
      },
      required: ['ids'],
    },
    handler: async (args) => {
      try {
        const ids = args.ids;
        if (!Array.isArray(ids) || ids.length === 0) {
          return formatError('memory_get_observations: "ids" array is required with at least one entry ID');
        }

        const entries: MemoryEntry[] = [];
        const notFound: string[] = [];

        for (const id of ids) {
          if (typeof id !== 'string') continue;
          const entry = memoryStore.get(id);
          if (entry) {
            entries.push(entry);
          } else {
            notFound.push(id);
          }
        }

        return formatJsonResult({
          count: entries.length,
          notFound: notFound.length > 0 ? notFound : undefined,
          entries: entries.map(e => ({
            id: e.id,
            type: e.type,
            content: e.content,
            tags: e.tags,
            source: e.source,
            confidence: e.confidence,
            created: e.createdAt,
            updated: e.updatedAt,
            metadata: e.metadata,
          })),
        });
      } catch (err) {
        return formatError(`memory_get_observations failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  });

  // ── memory_store ───────────────────────────────────────────────────────────
  tools.push({
    name: 'memory_store',
    description:
      'Store a new memory entry. ' +
      'Parameters: content (required), type (default: observation), tags (comma-separated), ' +
      'source (default: mcp-tool), confidence (0-1, default: 0.5), metadata (JSON object).',
    inputSchema: {
      type: 'object',
      properties: {
        content: { type: 'string', description: 'Memory content (required)' },
        type: {
          type: 'string',
          description: 'Entry type',
          enum: ['fact', 'pattern', 'insight', 'decision', 'reference', 'observation'],
        },
        tags: { type: 'string', description: 'Comma-separated tags' },
        source: { type: 'string', description: 'Source identifier (default: mcp-tool)' },
        confidence: { type: 'number', description: 'Confidence score 0-1 (default: 0.5)', minimum: 0, maximum: 1 },
        metadata: { type: 'object', description: 'Additional metadata (JSON object)' },
      },
      required: ['content'],
    },
    handler: async (args) => {
      try {
        const content = requireString(args, 'content');
        const type = (args.type as string) || 'observation';
        const validTypes = ['fact', 'pattern', 'insight', 'decision', 'reference', 'observation'];
        const finalType = validTypes.includes(type) ? type as MemoryEntry['type'] : 'observation';

        const tags = typeof args.tags === 'string'
          ? args.tags.split(',').map(t => t.trim()).filter(Boolean)
          : [];

        const source = (args.source as string) || 'mcp-tool';
        const confidence = typeof args.confidence === 'number'
          ? Math.min(1, Math.max(0, args.confidence))
          : 0.5;

        const metadata = args.metadata && typeof args.metadata === 'object'
          ? args.metadata as Record<string, unknown>
          : {};

        const entry = memoryStore.store({
          type: finalType,
          content,
          tags,
          source,
          confidence,
          metadata,
        });

        if (sessionManager && entry) {
          // Track memory in active sessions
          const sessions = sessionManager.listActiveSessions();
          if (sessions.length > 0) {
            await sessionManager.recordMemoryStored(sessions[0].id);
          }
        }

        return formatJsonResult({
          stored: true,
          entry: {
            id: entry.id,
            type: entry.type,
            tags: entry.tags,
            created: entry.createdAt,
          },
        });
      } catch (err) {
        return formatError(`memory_store failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  });

  // ── memory_stats ───────────────────────────────────────────────────────────
  tools.push({
    name: 'memory_stats',
    description:
      'Get memory system statistics. Returns total entries, breakdown by type, tag count, and confidence distribution.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
    handler: async () => {
      try {
        const stats = memoryStore.getStats();
        const patterns = memoryStore.detectPatterns().slice(0, 5);
        const compressStats = compressor?.getStats();

        return formatJsonResult({
          entries: stats,
          recentPatterns: patterns.map(p => ({
            type: p.type,
            confidence: p.confidence,
            description: p.description,
            entryCount: p.entries.length,
          })),
          compression: compressStats
            ? {
                totalCompressions: compressStats.totalCompressions,
                averageRatio: compressStats.averageRatio,
              }
            : undefined,
        });
      } catch (err) {
        return formatError(`memory_stats failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  });

  // ── memory_consolidate ─────────────────────────────────────────────────────
  tools.push({
    name: 'memory_consolidate',
    description:
      'Consolidate old, low-confidence entries into compressed summaries. ' +
      'Parameters: olderThanDays (default 7), minConfidence (default 0.3). ' +
      'Returns count of consolidated entries.',
    inputSchema: {
      type: 'object',
      properties: {
        olderThanDays: { type: 'number', description: 'Entries older than this many days (default 7)' },
        minConfidence: { type: 'number', description: 'Entries below this confidence (default 0.3)', minimum: 0, maximum: 1 },
      },
    },
    handler: async (args) => {
      try {
        const olderThanDays = typeof args.olderThanDays === 'number'
          ? Math.max(1, Math.trunc(args.olderThanDays))
          : 7;
        const minConfidence = typeof args.minConfidence === 'number'
          ? Math.min(1, Math.max(0, args.minConfidence))
          : 0.3;

        const consolidated = memoryStore.consolidate(olderThanDays, minConfidence);

        return formatJsonResult({
          consolidated: consolidated.length,
          summaries: consolidated.map(s => ({
            id: s.id,
            content: s.content.length > 200 ? s.content.slice(0, 200) + '...' : s.content,
            tags: s.tags,
            confidence: s.confidence,
          })),
          hint: 'Use memory_search to find newly created consolidated entries.',
        });
      } catch (err) {
        return formatError(`memory_consolidate failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  });

  return tools;
}

export type { MCPToolDef };
