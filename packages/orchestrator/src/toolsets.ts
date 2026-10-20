/**
 * Toolsets — named groups of tools with composition and posture selection.
 *
 * Adapted from hermes-agent's `toolsets.py` + `toolset_distributions.py`.
 * A toolset names a coherent capability (research, coding, files, terminal) and
 * may `includes` other toolsets. Postures (`coding`, `safe`) are whole-session
 * selections; distributions sample toolsets for batch/eval runs.
 */

// =============================================================================
// Types
// =============================================================================

export interface ToolsetDefinition {
  description: string;
  tools: string[];
  includes?: string[];
  /** Whole-session posture, never auto-recovered into platform config. */
  posture?: boolean;
}

export interface ToolsetDistribution {
  description: string;
  /** toolset name -> probability (0-100) that it is enabled. */
  toolsets: Record<string, number>;
}

export type Rng = () => number;

// =============================================================================
// Definitions (mapped to the Optimus tool surface)
// =============================================================================

export const TOOLSETS: Record<string, ToolsetDefinition> = {
  web: { description: 'Web research and content extraction', tools: ['fetch_url'] },
  file: { description: 'File manipulation: read, write, list', tools: ['read_file', 'write_file', 'list_dir'] },
  terminal: { description: 'Command execution inside the sandboxed workspace', tools: ['run_command'] },
  workspace: { description: 'Inspect the sandboxed agent workspace', tools: ['workspace_info'] },
  rag: {
    description: 'Knowledge base: search, ingest, list, delete, stats',
    tools: ['rag_search', 'rag_ingest', 'rag_list_documents', 'rag_delete_document', 'rag_stats'],
  },

  // Scenario toolsets
  debugging: { description: 'Debugging and troubleshooting toolkit', tools: [], includes: ['terminal', 'file', 'web'] },
  safe: { description: 'Safe toolkit without terminal or file writes', tools: [], includes: ['web', 'rag'] },
  research: { description: 'Grounded research with web + knowledge base', tools: [], includes: ['web', 'rag'] },

  // Coding posture, auto-selected in a code workspace.
  coding: {
    description: 'Coding-focused toolset: files, terminal, workspace, web docs, knowledge base',
    tools: [],
    includes: ['file', 'terminal', 'workspace', 'web', 'rag'],
    posture: true,
  },
};

// =============================================================================
// Resolution
// =============================================================================

export function validateToolset(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(TOOLSETS, name);
}

export function getToolset(name: string): ToolsetDefinition | undefined {
  return TOOLSETS[name];
}

/** Expand a set of toolset names into the concrete tool names they provide. */
export function resolveTools(names: string[], seen: Set<string> = new Set()): Set<string> {
  const out = new Set<string>();
  for (const name of names) {
    if (seen.has(name)) continue;
    seen.add(name);
    const ts = TOOLSETS[name];
    if (!ts) continue;
    for (const tool of ts.tools) out.add(tool);
    if (ts.includes && ts.includes.length > 0) {
      for (const t of resolveTools(ts.includes, seen)) out.add(t);
    }
  }
  return out;
}

/** The set of tool names enabled by the given toolsets. */
export function toolsForToolsets(names: string[]): Set<string> {
  return resolveTools(names, new Set());
}

/**
 * Choose the posture toolset for a session: `safe` when the caller demands it,
 * `coding` in a code workspace, otherwise no posture override.
 */
export function selectPostureToolset(opts: { safe?: boolean; codingWorkspace?: boolean }): string | undefined {
  if (opts.safe) return 'safe';
  if (opts.codingWorkspace) return 'coding';
  return undefined;
}

/** Every tool name in the registry (union across all toolsets). */
export function allToolsetTools(): Set<string> {
  return resolveTools(Object.keys(TOOLSETS), new Set());
}

// =============================================================================
// Distributions (batch / eval sampling)
// =============================================================================

export const DISTRIBUTIONS: Record<string, ToolsetDistribution> = {
  default: dist('All available tools, all the time', { web: 100, file: 100, terminal: 100, rag: 100, workspace: 100 }),
  research: dist('Web research grounded in the knowledge base', { web: 90, rag: 90, workspace: 30 }),
  development: dist('Terminal, files, and reasoning with occasional web lookup', { terminal: 80, file: 80, workspace: 60, web: 30 }),
  safe: dist('All tools except terminal and file writes', { web: 80, rag: 70, workspace: 60 }),
  balanced: dist('Equal probability across core toolsets', { web: 50, file: 50, terminal: 50, rag: 50, workspace: 50 }),
  minimal: dist('Web only for basic research', { web: 100 }),
  terminal_only: dist('Terminal and file tools for code execution', { terminal: 100, file: 100 }),
  terminal_web: dist('Terminal and file tools with web lookup', { terminal: 100, file: 100, web: 100 }),
  reasoning: dist('Heavy research/reasoning with minimal other tools', { web: 90, rag: 90, workspace: 40 }),
};

function dist(description: string, toolsets: Record<string, number>): ToolsetDistribution {
  return { description, toolsets };
}

/**
 * Sample the enabled toolsets for a distribution. Keys may be compound groups
 * (`"file+terminal"`) that roll once for all members.
 */
export function sampleDistribution(name: string, rng: Rng = Math.random): string[] {
  const distribution = DISTRIBUTIONS[name];
  if (!distribution) return [];
  const enabled: string[] = [];
  for (const [key, probability] of Object.entries(distribution.toolsets)) {
    if (rng() * 100 < probability) {
      for (const member of key.split('+')) {
        if (member) enabled.push(member);
      }
    }
  }
  return enabled;
}
