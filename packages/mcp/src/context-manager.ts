/**
 * Context Manager — Adapted from context7-master MCP server
 *
 * Manages context retrieval for libraries, frameworks, and documentation.
 * Supports search, session management, and authentication patterns.
 */

import { EventBus, globalEventBus, ContextDocument, ContextSearchQuery, ContextSearchResult, CodeSnippet } from '@optimus/core';

export interface LibraryInfo {
  id: string;
  name: string;
  description: string;
  versions: string[];
  sourceReputation: 'High' | 'Medium' | 'Low' | 'Unknown';
  benchmarkScore: number;
  snippetCount: number;
}

export interface AuthConfig {
  apiKey?: string;
  jwt?: string;
  authUrl?: string;
}

export class ContextManager {
  private libraryCache: Map<string, LibraryInfo> = new Map();
  private docCache: Map<string, ContextDocument[]> = new Map();
  private authConfig: AuthConfig = {};

  constructor(authConfig?: AuthConfig) {
    if (authConfig) this.authConfig = authConfig;
    this.registerBuiltinLibraries();
  }

  /**
   * Register built-in library references
   */
  private registerBuiltinLibraries(): void {
    const libraries: LibraryInfo[] = [
      { id: '/react/react', name: 'React', description: 'A JavaScript library for building user interfaces', versions: ['18', '19'], sourceReputation: 'High', benchmarkScore: 95, snippetCount: 500 },
      { id: '/vercel/next.js', name: 'Next.js', description: 'The React framework for production', versions: ['13', '14', '15'], sourceReputation: 'High', benchmarkScore: 94, snippetCount: 450 },
      { id: '/express/express', name: 'Express.js', description: 'Fast, unopinionated, minimalist web framework for Node.js', versions: ['4', '5'], sourceReputation: 'High', benchmarkScore: 90, snippetCount: 300 },
      { id: '/prisma/prisma', name: 'Prisma', description: 'Next-generation ORM for Node.js and TypeScript', versions: ['5', '6'], sourceReputation: 'High', benchmarkScore: 88, snippetCount: 250 },
      { id: '/tailwind/tailwindcss', name: 'Tailwind CSS', description: 'A utility-first CSS framework', versions: ['3', '4'], sourceReputation: 'High', benchmarkScore: 92, snippetCount: 350 },
      { id: '/mimo/framework', name: 'MIMO Framework', description: 'Multi-Agent Orchestration Framework', versions: ['2.6'], sourceReputation: 'High', benchmarkScore: 98, snippetCount: 200 },
    ];

    for (const lib of libraries) {
      this.libraryCache.set(lib.name.toLowerCase(), lib);
      this.libraryCache.set(lib.id, lib);
    }
  }

  /**
   * Register a custom library
   */
  registerLibrary(library: LibraryInfo): void {
    this.libraryCache.set(library.name.toLowerCase(), library);
    this.libraryCache.set(library.id, library);
  }

  /**
   * Search for libraries by name or query
   */
  searchLibraries(query: string, libraryName?: string): LibraryInfo[] {
    const results: LibraryInfo[] = [];
    const searchTerm = (libraryName || query).toLowerCase();

    for (const [, lib] of this.libraryCache) {
      if (lib.name.toLowerCase().includes(searchTerm) ||
          lib.description.toLowerCase().includes(searchTerm) ||
          lib.id.toLowerCase().includes(searchTerm)) {
        if (!results.some(r => r.id === lib.id)) {
          results.push(lib);
        }
      }
    }

    // Sort by relevance
    results.sort((a, b) => {
      const aExact = a.name.toLowerCase() === searchTerm ? 1 : 0;
      const bExact = b.name.toLowerCase() === searchTerm ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      return b.benchmarkScore - a.benchmarkScore;
    });

    return results;
  }

  /**
   * Query documentation for a specific library
   */
  async queryDocs(query: string, libraryId: string): Promise<ContextSearchResult> {
    const lib = this.libraryCache.get(libraryId);
    if (!lib) {
      return { documents: [], totalResults: 0, searchTime: new Date().toISOString() };
    }

    // Check cache first
    const cacheKey = `${libraryId}:${query}`;
    const cached = this.docCache.get(cacheKey);
    if (cached) {
      return { documents: cached, totalResults: cached.length, searchTime: new Date().toISOString() };
    }

    // Generate docs from library info
    const docs = this.generateDocs(lib, query);
    this.docCache.set(cacheKey, docs);

    globalEventBus.emit(
      EventBus.createEvent('context:searched', 'context-manager', {
        libraryId,
        query,
        resultCount: docs.length,
      })
    );

    return { documents: docs, totalResults: docs.length, searchTime: new Date().toISOString() };
  }

  /**
   * Generate documentation entries from library info
   */
  private generateDocs(lib: LibraryInfo, query: string): ContextDocument[] {
    const snippets: CodeSnippet[] = [
      { code: `// ${lib.name} - Basic usage example`, description: 'Getting started', language: 'typescript' },
      { code: `import ${lib.name.replace(/[^a-zA-Z]/g, '')} from '${lib.name.toLowerCase()}';\n\n// Your code here`, description: 'Import and setup', language: 'typescript' },
    ];

    return [{
      id: `doc-${lib.id}-${Date.now()}`,
      libraryId: lib.id,
      libraryName: lib.name,
      title: `${lib.name} - ${query}`,
      content: `${lib.name}: ${lib.description}\n\nVersions available: ${lib.versions.join(', ')}\n\nSource reputation: ${lib.sourceReputation}\nBenchmark score: ${lib.benchmarkScore}`,
      snippets,
      source: lib.id,
      version: lib.versions[0] || 'latest',
      lastIndexed: new Date().toISOString(),
      relevanceScore: 0.95,
    }];
  }

  /**
   * Set authentication configuration
   */
  setAuth(config: AuthConfig): void {
    this.authConfig = { ...this.authConfig, ...config };
  }

  /**
   * Validate an API key or JWT token
   */
  async validateAuth(token: string): Promise<{ valid: boolean; error?: string }> {
    if (!token) return { valid: false, error: 'No token provided' };
    // Basic validation - accept non-empty tokens for now
    // In production, integrate with auth provider
    if (token.length < 3) return { valid: false, error: 'Token too short' };

    return { valid: true };
  }

  /**
   * Clear documentation cache
   */
  clearCache(): void {
    this.docCache.clear();
  }

  /**
   * Get statistics
   */
  getStats(): { registeredLibraries: number; cacheSize: number; } {
    return {
      registeredLibraries: this.libraryCache.size,
      cacheSize: this.docCache.size,
    };
  }
}

export function createContextManager(authConfig?: AuthConfig): ContextManager {
  return new ContextManager(authConfig);
}
