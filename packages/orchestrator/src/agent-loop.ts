/**
 * Agent Loop — provider-native function calling (plan → act → observe).
 *
 * The loop sends the conversation plus the available tool schemas to the
 * model. When the model requests tool calls, they are executed against an
 * `AgentToolProvider`, the results are appended as `tool` messages, and the
 * model is asked again — repeating until it answers without requesting tools
 * or the step budget is exhausted.
 *
 * Around that core it wires the cognitive layer ported from hermes-agent:
 * a tiered system prompt (identity → guidance → tools → skills → memory →
 * timestamp), toolset selection, an iteration budget, in-place micro-compaction
 * with summarising compression, and a repetition-loop guard.
 *
 * The executor is injectable, which keeps the loop fully testable offline.
 */

import { EventBus, globalEventBus } from '@optimus/core';
import {
  ProviderExecutor,
  parseToolArguments,
  type LLMMessage,
  type LLMRequest,
  type LLMResponse,
  type LLMTool,
  type LLMToolCall,
} from './providers.js';
import { IterationBudget } from './iteration-budget.js';
import { isRepetitionDominated, REPETITION_LOOP_INTERRUPTED } from './repetition-guard.js';
import { buildSystemPrompt, type PromptSkill } from './prompt-builder.js';
import {
  compressConversation,
  createExecutorSummarizer,
  estimateMessageTokens,
  microCompact,
  pruneToolResults,
  type CompactionOptions,
  type Summarizer,
} from './compaction.js';
import type { ContextBudget, TokenMeter } from './context-budget.js';
import type { WorkspaceChangeTracker } from './workspace-changes.js';
import { toolsForToolsets } from './toolsets.js';
import type { MemoryFiles } from './memory-files.js';
import { ResponseCache, requestCacheKey } from './cache.js';
import type { EmergencyStop } from './estop.js';
import type { ApprovalGate } from './approval-gate.js';
import type { ToolOutputSpill } from './tool-output.js';
import type { SessionEventSink } from './session-log.js';

// =============================================================================
// Types
// =============================================================================

export interface AgentTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

/** Anything that can enumerate and invoke tools (e.g. the MCP server). */
export interface AgentToolProvider {
  listTools(): AgentTool[];
  callTool(name: string, args: Record<string, unknown>): Promise<unknown>;
}

/** Minimal LLM surface the loop depends on — satisfied by ProviderExecutor. */
export interface AgentLLMExecutor {
  execute(request: LLMRequest): Promise<LLMResponse>;
}

export interface AgentLoopOptions {
  model: string;
  systemPrompt?: string;
  /** Additional system context, e.g. retrieved RAG grounding. */
  context?: string;
  tools?: AgentToolProvider;
  maxSteps?: number;
  temperature?: number;
  maxTokens?: number;
  toolChoice?: LLMRequest['toolChoice'];
  /** Cap on characters of a single observation fed back to the model. */
  maxObservationChars?: number;
  /** Called after every completed step (model turn + tool executions). */
  onStep?: (step: AgentStep) => void;
  /** Extra tools allowed beyond the provider's list (empty = all). */
  allowedTools?: string[];
  // ── Cognitive layer ──────────────────────────────────────────────────
  /** Persistent MEMORY.md / USER.md injected into the prompt. */
  memory?: MemoryFiles;
  /** Skills exposed in the prompt index (static array or a live getter). */
  skills?: PromptSkill[] | (() => PromptSkill[]);
  /** Named toolsets to limit the run to (see `toolsets.ts`). */
  toolsetNames?: string[];
  /** Project context (contents of AGENTS.md / CLAUDE.md etc.). */
  contextFiles?: string;
  /** Override the identity line. */
  identity?: string;
  /** Run in plan mode: produce a plan, take no mutating actions. */
  planMode?: boolean;
  planTask?: string;
  /** Run in learn mode: author a reusable skill. */
  learnMode?: boolean;
  learnRequest?: string;
  workspaceRoot?: string;
  // ── Safety & durability ───────────────────────────────────────────────
  /** Checked before every model turn; a tripped stop ends the run. */
  estop?: EmergencyStop;
  /** Approval gate consulted before every tool call. */
  approval?: ApprovalGate;
  /** Spill store for oversized tool observations. */
  spill?: ToolOutputSpill;
  /** External cancellation signal. */
  signal?: AbortSignal;
  /** Scope passed to estop/approval (tenant or agent id). Default '*'. */
  scope?: string;
  /** Append-only session log for durable conversation facts. */
  sessionLog?: SessionEventSink;
  /** Session id used when writing to `sessionLog`. */
  sessionId?: string;
  // ── Context economy ───────────────────────────────────────────────────
  /** Bounded pinned + reference context appended to the system message. */
  contextBudget?: ContextBudget;
  /** Token accounting for the run (prompt/completion, per category, budget). */
  tokenMeter?: TokenMeter;
  /** Per-run workspace change tracker (deliverables summary). */
  changes?: WorkspaceChangeTracker;
  /** Micro-compaction / compression settings. */
  compaction?: CompactionOptions;
  /** Summariser used when the conversation exceeds the token budget. */
  summarizer?: Summarizer;
}

export interface AgentToolExecution {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  ok: boolean;
  output: string;
  error?: string;
  durationMs: number;
}

export interface AgentStep {
  index: number;
  /** Assistant text produced this turn (may be empty when only tools ran). */
  text: string;
  toolCalls: AgentToolCall[];
  usage?: LLMResponse['usage'];
}

export interface AgentToolCall {
  id: string;
  name: string;
}

export interface AgentRunResult {
  output: string;
  steps: AgentStep[];
  executions: AgentToolExecution[];
  messages: LLMMessage[];
  stopReason: 'completed' | 'max-steps' | 'no-tools' | 'repetition' | 'aborted';
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
  model: string;
  /** Number of compactions performed during the run. */
  compactions: number;
}

// =============================================================================
// Tool provider adapters
// =============================================================================

/** Wrap an MCP-style server (`listTools`/`callTool`) as an agent tool provider. */
export function createAgentToolProvider(source: {
  listTools(): Array<{ name: string; description: string; inputSchema: Record<string, unknown> }>;
  callTool(name: string, args: Record<string, unknown>): Promise<unknown>;
}): AgentToolProvider {
  return {
    listTools: () => source.listTools().map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })),
    callTool: (name, args) => source.callTool(name, args),
  };
}

/** Wrap a `LocalToolkit` (`listTools` returning handlers) as a tool provider. */
export function createLocalToolProvider(toolkit: {
  listTools(): Array<{ name: string; description: string; inputSchema: Record<string, unknown>; handler: (args: Record<string, unknown>) => Promise<Record<string, unknown>> }>;
}): AgentToolProvider {
  const tools = toolkit.listTools();
  const byName = new Map(tools.map((t) => [t.name, t]));
  return {
    listTools: () => tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })),
    callTool: async (name, args) => {
      const tool = byName.get(name);
      if (!tool) throw new Error(`Unknown local tool: ${name}`);
      return tool.handler(args);
    },
  };
}

/** Merge several tool providers; later providers win on name collisions. */
export function mergeToolProviders(...providers: AgentToolProvider[]): AgentToolProvider {
  const list = providers.filter(Boolean);
  return {
    listTools: () => {
      const byName = new Map<string, AgentTool>();
      for (const provider of list) {
        for (const tool of provider.listTools()) byName.set(tool.name, tool);
      }
      return Array.from(byName.values());
    },
    callTool: async (name, args) => {
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].listTools().some((t) => t.name === name)) {
          return list[i].callTool(name, args);
        }
      }
      throw new Error(`Unknown tool: ${name}`);
    },
  };
}

/** Restrict a provider to a fixed set of tool names. */
export function filterToolProvider(provider: AgentToolProvider, allowed: Set<string>): AgentToolProvider {
  return {
    listTools: () => provider.listTools().filter((t) => allowed.has(t.name)),
    callTool: (name, args) => provider.callTool(name, args),
  };
}

// =============================================================================
// Agent Loop
// =============================================================================

export const DEFAULT_AGENT_SYSTEM_PROMPT = [
  'You are Optimus 3.0, an autonomous engineering agent.',
  'Break the task into steps and use the available tools whenever you need',
  'information from the workspace, the knowledge base, or the network.',
  'Call tools one at a time, inspect each observation, and only then produce',
  'your final answer. When you are done, reply with the finished result and do',
  'not request further tools.',
].join(' ');

export class AgentLoop {
  private executor: AgentLLMExecutor;
  private defaultOptions: AgentLoopOptions;

  constructor(executor: AgentLLMExecutor, defaultOptions: AgentLoopOptions) {
    this.executor = executor;
    this.defaultOptions = defaultOptions;
  }

  /** Tools exposed to the model this run, after allow-list + toolset filtering. */
  private resolveTools(options: AgentLoopOptions): { provider?: AgentToolProvider; tools: AgentTool[]; specs: LLMTool[] } {
    if (!options.tools) return { tools: [], specs: [] };
    const provider = options.tools;
    let tools = provider.listTools();

    if (options.toolsetNames && options.toolsetNames.length > 0) {
      const allowedByToolset = toolsForToolsets(options.toolsetNames);
      tools = tools.filter((t) => allowedByToolset.has(t.name));
    }
    if (options.allowedTools && options.allowedTools.length > 0) {
      const allowed = new Set(options.allowedTools);
      tools = tools.filter((t) => allowed.has(t.name));
    }

    const specs: LLMTool[] = tools.map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.inputSchema ?? { type: 'object', properties: {} } },
    }));
    return { provider, tools, specs };
  }

  private resolveSkills(options: AgentLoopOptions): PromptSkill[] {
    if (!options.skills) return [];
    return typeof options.skills === 'function' ? options.skills() : options.skills;
  }

  private buildMessages(options: AgentLoopOptions, tools: AgentTool[], input: string): LLMMessage[] {
    const memory = options.memory;
    // An explicit `systemPrompt` replaces the identity line; the behavioural
    // guidance, tool index, skills index and memory are still layered on top.
    // Assemble the bounded reference block once, up front: the system prompt
    // must stay byte-stable for the life of a run so prompt caching holds.
    const referenceBlock = options.contextBudget?.assemble().text;
    const systemMessage = [options.context, referenceBlock].filter(Boolean).join('\n\n') || undefined;
    const systemPrompt = buildSystemPrompt({
      identity: options.systemPrompt ?? options.identity,
      systemMessage,
      tools,
      skills: this.resolveSkills(options),
      memory: memory?.formatForSystemPrompt('memory'),
      userProfile: memory?.formatForSystemPrompt('user'),
      contextFiles: options.contextFiles,
      toolsets: options.toolsetNames,
      workspaceRoot: options.workspaceRoot,
      model: options.model,
      planMode: options.planMode,
      planTask: options.planTask,
      learnMode: options.learnMode,
      learnRequest: options.learnRequest,
    });
    return [{ role: 'system', content: systemPrompt }, { role: 'user', content: input }];
  }

  async run(input: string, overrides: Partial<AgentLoopOptions> = {}): Promise<AgentRunResult> {
    const options: AgentLoopOptions = { ...this.defaultOptions, ...overrides };
    // Give every logged run a session id so events are never orphaned.
    if (options.sessionLog && !options.sessionId) {
      options.sessionId = `sess-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    }
    const maxSteps = options.maxSteps ?? 8;
    const maxObservationChars = options.maxObservationChars ?? 4000;
    const compaction: CompactionOptions = { maxTokens: 120_000, ...options.compaction };
    const { provider, tools, specs } = this.resolveTools(options);

    let messages = this.buildMessages(options, tools, input);
    const summarizer = options.summarizer
      ?? (compaction.maxTokens ? createExecutorSummarizer(this.executor, options.model) : undefined);

    const steps: AgentStep[] = [];
    const executions: AgentToolExecution[] = [];
    const usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
    const budget = new IterationBudget(maxSteps);
    let stopReason: AgentRunResult['stopReason'] = 'max-steps';
    let output = '';
    let compactions = 0;
    let index = 0;

    await globalEventBus.emit(EventBus.createEvent('system:info', 'agent-loop', {
      action: 'run:start',
      model: options.model,
      toolCount: specs.length,
      maxSteps,
      mode: options.planMode ? 'plan' : options.learnMode ? 'learn' : 'default',
    }));
    await this.recordSession(options, 'message:user', { content: input }, input);

    while (budget.consume()) {
      // Kill switch and cancellation are checked before each model turn, so a
      // tripped stop takes effect at the next iteration boundary (never mid-tool).
      const scope = options.scope ?? '*';
      if (options.signal?.aborted || options.estop?.isStopped(scope)) {
        stopReason = 'aborted';
        await globalEventBus.emit(EventBus.createEvent('system:warn', 'agent-loop', {
          action: 'run:aborted', model: options.model, step: index,
          reason: options.signal?.aborted ? 'signal' : (options.estop?.getState(scope).reason ?? 'estop'),
        }));
        break;
      }

      // Keep the conversation inside the window before each model turn: first
      // prune repeated/oversized tool observations, then micro-compact.
      const pruned = pruneToolResults(messages, {
        maxToolResultChars: compaction.maxToolResultChars,
        keepRecentToolResults: compaction.keepRecentToolResults,
      });
      if (pruned.elided > 0 || pruned.deduped > 0) messages = pruned.messages;
      const micro = microCompact(messages, compaction);
      if (micro.elided > 0) messages = micro.messages;
      if (summarizer && estimateMessageTokens(messages) > (compaction.maxTokens ?? 120_000)) {
        const compressed = await compressConversation(messages, summarizer, compaction);
        if (compressed.compacted) {
          messages = compressed.messages;
          compactions += 1;
          await globalEventBus.emit(EventBus.createEvent('memory:compressed', 'agent-loop', {
            action: 'compact', summarized: compressed.summarizedMessages, step: index,
          }));
        }
      }

      const request: LLMRequest = {
        model: options.model,
        messages,
        temperature: options.temperature,
        maxTokens: options.maxTokens,
        tools: specs.length > 0 ? specs : undefined,
        toolChoice: specs.length > 0 ? (options.toolChoice ?? 'auto') : undefined,
      };

      let response: LLMResponse;
      try {
        response = await this.executor.execute(request);
      } catch (err) {
        await globalEventBus.emit(EventBus.createEvent('agent:task-failed', 'agent-loop', {
          action: 'execute', model: options.model, step: index,
          error: err instanceof Error ? err.message : String(err),
        }));
        throw err;
      }

      // Guard against a degenerate repetition loop before trusting the output.
      if (isRepetitionDominated(response.content)) {
        await globalEventBus.emit(EventBus.createEvent('system:warn', 'agent-loop', {
          action: 'repetition:detected', model: options.model, step: index,
        }));
        output = REPETITION_LOOP_INTERRUPTED;
        stopReason = 'repetition';
        break;
      }

      accumulateUsage(usage, response.usage);
      options.tokenMeter?.record(response.usage);
      const toolCalls: LLMToolCall[] = response.toolCalls ?? [];

      await this.recordSession(options, 'message:assistant', {
        content: response.content ?? '',
        toolCalls: toolCalls.map((tc) => tc.function.name),
      }, response.content ?? '');

      messages.push({ role: 'assistant', content: response.content ?? '', toolCalls: toolCalls.length > 0 ? toolCalls : undefined });

      const step: AgentStep = {
        index,
        text: response.content ?? '',
        toolCalls: toolCalls.map((tc) => ({ id: tc.id, name: tc.function.name })),
        usage: response.usage,
      };
      steps.push(step);

      if (toolCalls.length === 0) {
        output = response.content ?? '';
        stopReason = 'completed';
        options.onStep?.(step);
        await globalEventBus.emit(EventBus.createEvent('agent:task-completed', 'agent-loop', {
          action: 'run:complete', model: options.model, steps: index + 1,
        }));
        break;
      }

      if (!provider) {
        output = response.content ?? '';
        stopReason = 'no-tools';
        options.onStep?.(step);
        break;
      }

      for (const call of toolCalls) {
        const execution = await this.executeTool(provider, call, maxObservationChars, options, scope);
        executions.push(execution);
        messages.push({ role: 'tool', content: execution.output, toolCallId: call.id, name: call.function.name });
        await this.recordSession(options, 'tool:call', {
          tool: execution.name,
          ok: execution.ok,
          arguments: execution.arguments,
        }, `${execution.name} ${JSON.stringify(execution.arguments)}`);
      }

      options.onStep?.(step);
      index += 1;
    }

    if (stopReason === 'max-steps') {
      const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant' && m.content);
      output = lastAssistant?.content ?? output;
      await globalEventBus.emit(EventBus.createEvent('agent:task-completed', 'agent-loop', {
        action: 'run:max-steps', model: options.model, steps: steps.length,
      }));
    }

    await this.recordSession(options, 'usage', {
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      totalTokens: usage.totalTokens,
      turns: steps.length,
      stopReason,
    });

    // Report deliverables: the files this run actually changed.
    const touched = options.changes?.touched() ?? [];
    if (touched.length > 0) {
      await this.recordSession(options, 'workspace:changed', { files: touched }, touched.join(' '));
    }

    return { output, steps, executions, messages, stopReason, usage, model: options.model, compactions };
  }

  /**
   * Append a durable session event when a log + session id are configured.
   * Logging must never break a run, so failures are swallowed after a warning.
   */
  private async recordSession(
    options: AgentLoopOptions,
    type: string,
    data: Record<string, unknown>,
    text?: string,
  ): Promise<void> {
    if (!options.sessionLog || !options.sessionId) return;
    try {
      await options.sessionLog.append(options.sessionId, type, data, text ? { text } : undefined);
    } catch (err) {
      console.warn(
        `[agent-loop] session log append failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private async executeTool(
    provider: AgentToolProvider,
    call: LLMToolCall,
    maxChars: number,
    options: AgentLoopOptions,
    scope: string,
  ): Promise<AgentToolExecution> {
    const started = Date.now();
    const name = call.function.name;
    const args = parseToolArguments(call.function.arguments);

    // Human-in-the-loop: a denied call becomes an observation the model can
    // reason about, rather than an executed side effect.
    if (options.approval) {
      const decision = await options.approval.evaluate(options.approval.createRequest(name, args, scope));
      if (decision.decision === 'deny') {
        const reason = decision.reason ?? 'denied by policy';
        await globalEventBus.emit(EventBus.createEvent('system:warn', 'agent-loop', {
          action: 'tool:denied', tool: name, reason,
        }));
        return {
          id: call.id, name, arguments: args, ok: false,
          output: `Tool "${name}" was denied: ${reason}. Do not retry; choose a different approach or stop.`,
          error: reason,
          durationMs: Date.now() - started,
        };
      }
    }

    try {
      const raw = await provider.callTool(name, args);
      options.changes?.record(name, args, true);
      const text = stringifyToolOutput(raw);
      const output = options.spill
        ? (await options.spill.capture(name, text)).output
        : truncate(text, maxChars);
      await globalEventBus.emit(EventBus.createEvent('skill:executed', 'agent-loop', {
        action: 'tool:call', tool: name, ok: true, durationMs: Date.now() - started,
      }));
      return { id: call.id, name, arguments: args, ok: true, output, durationMs: Date.now() - started };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      options.changes?.record(name, args, false);
      await globalEventBus.emit(EventBus.createEvent('skill:error', 'agent-loop', {
        action: 'tool:call', tool: name, ok: false, error: message,
      }));
      return {
        id: call.id, name, arguments: args, ok: false,
        output: `Tool "${name}" failed: ${message}`,
        error: message,
        durationMs: Date.now() - started,
      };
    }
  }
}

export function createAgentLoop(executor: AgentLLMExecutor, options: AgentLoopOptions): AgentLoop {
  return new AgentLoop(executor, options);
}

// =============================================================================
// Response Cache — wrap an executor so repeated model turns are served from cache
// =============================================================================

export interface CachingExecutorOptions {
  /** Cache TTL in seconds. Defaults to the ResponseCache's configured TTL. */
  ttlSeconds?: number;
  /**
   * Temperatures whose responses may be cached. Only deterministic sampling
   * (`0`, or unset) is cached by default — a non-zero temperature means the
   * same prompt can legitimately produce a different answer.
   */
  cacheableTemperatures?: number[];
  /** Cache-key namespace. Default 'llm'. */
  namespace?: string;
}

/**
 * Wrap an `AgentLLMExecutor` with a `ResponseCache`. The full `LLMResponse`
 * (including tool calls) is stored, keyed by a stable hash of the request, so
 * identical turns — retries, eval re-runs, repeated subagent dispatches — skip
 * the provider entirely. Non-deterministic turns bypass the cache.
 */
export function withResponseCache(
  executor: AgentLLMExecutor,
  cache: ResponseCache,
  options: CachingExecutorOptions = {},
): AgentLLMExecutor {
  const cacheable = options.cacheableTemperatures ?? [0];
  const namespace = options.namespace ?? 'llm';

  return {
    async execute(request: LLMRequest): Promise<LLMResponse> {
      const temperature = request.temperature ?? 0;
      if (!cacheable.includes(temperature)) {
        return executor.execute(request);
      }

      const key = requestCacheKey(request, namespace);
      const hit = await cache.get<LLMResponse>(key);
      if (hit.hit && hit.value) {
        await globalEventBus.emit(EventBus.createEvent('system:info', 'agent-loop', {
          action: 'llm:cache-hit', model: request.model,
        }));
        return hit.value;
      }

      const response = await executor.execute(request);
      await cache.set(key, response, options.ttlSeconds);
      return response;
    },
  };
}

/** Convenience factory wiring the loop to the shared ProviderExecutor. */
export function createAgentLoopWithProviderExecutor(
  providerExecutor: ProviderExecutor,
  options: AgentLoopOptions,
): AgentLoop {
  return new AgentLoop(providerExecutor, options);
}

// =============================================================================
// Helpers
// =============================================================================

function accumulateUsage(
  target: { promptTokens: number; completionTokens: number; totalTokens: number },
  usage?: LLMResponse['usage'],
): void {
  if (!usage) return;
  target.promptTokens += usage.promptTokens ?? 0;
  target.completionTokens += usage.completionTokens ?? 0;
  target.totalTokens += usage.totalTokens ?? 0;
}

function stringifyToolOutput(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  try {
    return JSON.stringify(raw, null, 2);
  } catch {
    return String(raw);
  }
}

function truncate(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n…[truncated ${text.length - maxChars} chars]`;
}
