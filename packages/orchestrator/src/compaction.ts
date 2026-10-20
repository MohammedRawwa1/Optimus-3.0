/**
 * Compaction — keep a long agent conversation inside the context window.
 *
 * Two levels, adapted from hermes-agent's context compressor / micro-compaction:
 *
 *  - `microCompact` cheaply elides older tool observations in place, replacing
 *    each with a stub, and preserves the most recent ones verbatim.
 *  - `compressConversation` summarises the older turns through a caller-supplied
 *    summariser and replaces them with a single summary message, keeping the
 *    most recent turns intact.
 */

import { parseToolArguments, type LLMMessage, type LLMRequest, type LLMResponse } from './providers.js';
import type { AgentLLMExecutor } from './agent-loop.js';

export interface CompactionOptions {
  /** Tool observations longer than this are elided (chars). Default 2000. */
  maxToolResultChars?: number;
  /** How many of the most recent tool results to keep verbatim. Default 4. */
  keepRecentToolResults?: number;
  /** How many of the most recent messages to always keep. Default 6. */
  keepRecentMessages?: number;
  /** Trigger compaction above this estimated token count. Default 120_000. */
  maxTokens?: number;
}

const ELIDED = (chars: number) => `[tool result elided: ${chars} chars — re-run the tool if you need it again]`;

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

export function estimateMessageTokens(messages: LLMMessage[]): number {
  let total = 0;
  for (const m of messages) {
    total += estimateTokens(m.content) + 4; // per-message overhead
    if (m.toolCalls) {
      for (const tc of m.toolCalls) total += estimateTokens(tc.function.name) + estimateTokens(tc.function.arguments);
    }
  }
  return total;
}

/**
 * Elide older tool observations in place. Returns a new array; the original is
 * never mutated. The most recent `keepRecentToolResults` are preserved in full.
 */
export function microCompact(
  messages: LLMMessage[],
  options: CompactionOptions = {},
): { messages: LLMMessage[]; elided: number; savedTokens: number } {
  const maxChars = options.maxToolResultChars ?? 2000;
  const keepRecent = options.keepRecentToolResults ?? 4;

  const toolIndexes = messages
    .map((m, i) => (m.role === 'tool' ? i : -1))
    .filter((i) => i >= 0);
  const protectedIndexes = new Set(toolIndexes.slice(-keepRecent));

  let elided = 0;
  let savedTokens = 0;
  const out = messages.map((m, i) => {
    if (m.role !== 'tool' || protectedIndexes.has(i) || m.content.length <= maxChars) return m;
    savedTokens += estimateTokens(m.content) - estimateTokens(ELIDED(m.content.length));
    elided += 1;
    return { ...m, content: ELIDED(m.content.length) };
  });
  return { messages: out, elided, savedTokens };
}

export interface ToolPruneOptions {
  /** Elide a single tool result longer than this (chars). Default 1200. */
  maxToolResultChars?: number;
  /** Keep this many of the most recent tool results verbatim. Default 3. */
  keepRecentToolResults?: number;
  /** Replace repeated identical tool outputs with a stub. Default true. */
  dedupe?: boolean;
}

export interface ToolPruneResult {
  messages: LLMMessage[];
  elided: number;
  deduped: number;
  savedTokens: number;
}

/**
 * Prune tool observations more aggressively than `microCompact`:
 *
 *  - **Dedupe** — a tool result identical to one already seen is replaced with a
 *    pointer to the first occurrence. Agents often re-read the same file or
 *    re-run the same command; the repeated body is pure context overhead.
 *  - **Elide** — older oversized tool results are replaced with a stub. The most
 *    recent `keepRecentToolResults` are always preserved verbatim.
 *
 * Returns a new array; the input is never mutated.
 */
export function pruneToolResults(
  messages: LLMMessage[],
  options: ToolPruneOptions = {},
): ToolPruneResult {
  const maxChars = options.maxToolResultChars ?? 1200;
  const keepRecent = options.keepRecentToolResults ?? 3;
  const dedupe = options.dedupe ?? true;

  const toolIndexes = messages
    .map((m, i) => (m.role === 'tool' ? i : -1))
    .filter((i) => i >= 0);
  const protectedIndexes = new Set(toolIndexes.slice(-keepRecent));

  const seen = new Map<string, number>();
  let elided = 0;
  let deduped = 0;
  let savedTokens = 0;

  const out = messages.map((m, i) => {
    if (m.role !== 'tool') return m;

    // Record the first occurrence of every body regardless of protection, so a
    // later duplicate can still point back to it.
    if (dedupe && m.content.length > 0) {
      const first = seen.get(m.content);
      if (first === undefined) {
        seen.set(m.content, i);
      } else if (!protectedIndexes.has(i)) {
        const stub = `[duplicate of tool result at message #${first}]`;
        savedTokens += estimateTokens(m.content) - estimateTokens(stub);
        deduped += 1;
        return { ...m, content: stub };
      }
    }

    if (protectedIndexes.has(i) || m.content.length <= maxChars) return m;
    savedTokens += estimateTokens(m.content) - estimateTokens(ELIDED(m.content.length));
    elided += 1;
    return { ...m, content: ELIDED(m.content.length) };
  });

  return { messages: out, elided, deduped, savedTokens };
}

export type Summarizer = (params: { messages: LLMMessage[]; previousSummary?: string }) => Promise<string>;

export interface CompressionResult {
  messages: LLMMessage[];
  summary?: string;
  compacted: boolean;
  summarizedMessages: number;
}

/**
 * Summarise older turns into a single summary message. The most recent
 * `keepRecentMessages` turns are always preserved. A `previousSummary` is
 * carried forward so repeated compactions do not lose earlier facts.
 */
export async function compressConversation(
  messages: LLMMessage[],
  summarize: Summarizer,
  options: CompactionOptions & { previousSummary?: string } = {},
): Promise<CompressionResult> {
  const keepRecent = options.keepRecentMessages ?? 6;
  const maxTokens = options.maxTokens ?? 120_000;

  if (estimateMessageTokens(messages) <= maxTokens || messages.length <= keepRecent + 2) {
    return { messages, compacted: false, summarizedMessages: 0 };
  }

  // Never cut between an assistant tool-call message and its tool result.
  let cut = messages.length - keepRecent;
  while (cut > 0 && messages[cut]?.role === 'tool') cut -= 1;
  // Keep the system message pinned at the front.
  const system = messages[0]?.role === 'system' ? messages[0] : undefined;
  const start = system ? Math.max(1, cut) : Math.max(0, cut);
  const older = messages.slice(system ? 1 : 0, start);
  const recent = messages.slice(start);

  if (older.length === 0) {
    return { messages, compacted: false, summarizedMessages: 0 };
  }

  const summary = await summarize({ messages: older, previousSummary: options.previousSummary });
  const summaryMessage: LLMMessage = {
    role: 'user',
    content: `[context summary — earlier turns were compacted]\n${summary}`,
  };

  const next: LLMMessage[] = system ? [system, summaryMessage, ...recent] : [summaryMessage, ...recent];
  return { messages: next, summary, compacted: true, summarizedMessages: older.length };
}

/** Build a summariser backed by a provider executor. */
export function createExecutorSummarizer(executor: AgentLLMExecutor, model: string, maxTokens = 800): Summarizer {
  return async ({ messages, previousSummary }) => {
    const transcript = messages
      .map((m) => {
        if (m.role === 'tool') return `TOOL(${m.name ?? m.toolCallId ?? '?'}): ${truncate(m.content, 800)}`;
        if (m.role === 'assistant' && m.toolCalls?.length) {
          const calls = m.toolCalls.map((tc) => `${tc.function.name}(${truncate(tc.function.arguments, 200)})`).join(', ');
          return `ASSISTANT: ${truncate(m.content, 400)} [called ${calls}]`;
        }
        return `${m.role.toUpperCase()}: ${truncate(m.content, 800)}`;
      })
      .join('\n');

    const request: LLMRequest = {
      model,
      maxTokens,
      temperature: 0,
      messages: [
        {
          role: 'system',
          content: 'You compact agent conversations. Summarise the transcript into a dense brief that preserves: the user\'s goal, decisions made, files/paths touched, tool findings that matter, and anything still unresolved. Drop pleasantries and redundant narration. Output prose bullets only.',
        },
        {
          role: 'user',
          content: `${previousSummary ? `Previous summary:\n${previousSummary}\n\n` : ''}Transcript to compact:\n${transcript}`,
        },
      ],
    };
    const response: LLMResponse = await executor.execute(request);
    return response.content?.trim() || '(no summary produced)';
  };
}

/** Parse free-form JSON argument strings safely (re-exported for callers). */
export { parseToolArguments };

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}
