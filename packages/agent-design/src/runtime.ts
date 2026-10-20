// =============================================================================
// MIMO Agent Design — Runtime Execution Loop
//
// The runtime is the execution engine that receives requests and drives them
// through the complete agent loop:
//
//   Receive → Understand → Retrieve → Plan → Select Model →
//   Execute Tools → Observe → Reflect → Retry? → Validate →
//   Respond → Store Memory → Log
//
// When an LLMExecutor is provided, the execute phase makes actual LLM calls
// through the executor instead of returning placeholders.
// =============================================================================

import type { AgentDesign } from './agent.js';
import type {
  Plan,
  PlannedTask,
  ReflectionResult,
  ToolCallResult,
  MemoryEntry,
  ObservabilityLog,
  LLMExecutor,
  LLMRequest,
  LLMResponse,
} from './types.js';
import { EventBus, globalEventBus } from '@optimus/core';

// =============================================================================
// Request/Response Types
// =============================================================================

export interface RuntimeRequest {
  /** The user's input message */
  message: string;
  /** Pre-built message list for LLM calls (overrides system prompt injection) */
  messages?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  /** Model override */
  model?: string;
  /** Optional conversation/session ID */
  sessionId?: string;
  /** Request metadata */
  metadata?: Record<string, unknown>;
  /** Whether to stream the response */
  stream?: boolean;
  /** Max tokens for response */
  maxTokens?: number;
}

export interface RuntimeResponse {
  /** The agent's reply */
  content: string;
  /** Model used */
  modelUsed: string;
  /** Provider used */
  providerUsed?: string;
  /** Chain step used (primary/secondary/tertiary) */
  chainUsed?: string;
  /** Session ID */
  sessionId: string;
  /** Full trace of execution */
  trace: ExecutionTrace;
  /** Whether successful */
  success: boolean;
  /** Error if any */
  error?: string;
  /** Usage info */
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
}

/**
 * Per-LLM-call usage the runtime observes. `ReplayLedger` (orchestrator) is a
 * structural match, so it can be passed directly as a `UsageSink` without this
 * package depending on the orchestrator.
 */
export interface UsageRecord {
  /** Conversation/session the call belongs to. */
  sessionId?: string;
  /** Model and provider that produced the call. */
  model?: string;
  provider?: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

/** Sink fed one `UsageRecord` per LLM call in the loop. Must not throw. */
export type UsageSink = (usage: UsageRecord) => void;

export interface RuntimeOptions {
  /** Receives per-turn token usage so a run can be reconstructed and costed. */
  usageSink?: UsageSink;
}

export interface ExecutionTrace {
  /** Total duration in ms */
  totalDuration: number;
  /** Steps taken */
  steps: Array<{
    phase: string;
    duration: number;
    result?: string;
  }>;
  /** Model used */
  modelUsed?: string;
  /** Provider used */
  providerUsed?: string;
  /** Tokens used */
  tokensUsed?: number;
  /** Tools called */
  toolsCalled: string[];
  /** Number of retries */
  retries: number;
}

// =============================================================================
// Runtime
// =============================================================================

export class AgentRuntime {
  private agent: AgentDesign;
  private sessionId: string;
  private startTime: number;
  private eventBus = globalEventBus;
  private llm?: LLMExecutor;
  private usageSink?: UsageSink;

  /** Current request context — used by executeTask() to build LLM calls */
  private currentRequest?: RuntimeRequest;
  private currentModelSelection?: { modelId: string; provider: string };
  /** Last usage info from LLM execution — used by execute() to populate RuntimeResponse */
  private lastUsage?: { promptTokens: number; completionTokens: number; totalTokens: number };

  constructor(agent: AgentDesign, llm?: LLMExecutor, options?: RuntimeOptions) {
    this.agent = agent;
    this.llm = llm;
    this.usageSink = options?.usageSink;
    this.sessionId = `session-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    this.startTime = Date.now();

    this.agent.runtime = {
      initialized: true,
      running: false,
      sessionId: this.sessionId,
      startedAt: this.startTime,
      currentTask: null,
      taskQueue: [],
      activeToolCalls: 0,
      errorCount: 0,
    };
  }

  /** Attach/replace the per-turn usage sink (e.g. a ReplayLedger). */
  setUsageSink(sink?: UsageSink): void {
    this.usageSink = sink;
  }

  /** Feed one LLM call's usage to the sink. A broken sink never fails a run. */
  private recordUsage(
    sessionId: string | undefined,
    model: string | undefined,
    provider: string | undefined,
    usage?: { promptTokens: number; completionTokens: number; totalTokens: number }
  ): void {
    if (!this.usageSink || !usage) return;
    try {
      this.usageSink({
        sessionId: sessionId ?? this.sessionId,
        model,
        provider,
        promptTokens: usage.promptTokens,
        completionTokens: usage.completionTokens,
        totalTokens: usage.totalTokens,
      });
    } catch {
      /* a diagnostics sink must not break execution */
    }
  }

  // ============================================================================
  // Main Execution Loop
  // ============================================================================

  /**
   * Execute a single request through the full agent loop.
   * This is the primary entry point for non-streaming requests.
   *
   * When an LLMExecutor is available, the execute phase makes an actual
   * LLM call using the agent's model router and system prompt. Otherwise
   * it returns placeholder output.
   */
  async execute(request: RuntimeRequest): Promise<RuntimeResponse> {
    const startTime = performance.now();
    const trace: ExecutionTrace = {
      totalDuration: 0,
      steps: [],
      toolsCalled: [],
      retries: 0,
    };

    this.agent.runtime.running = true;
    this.agent.runtime.currentTask = request.message.slice(0, 100);
    this.currentRequest = request;

    let prepared: Awaited<ReturnType<typeof this.prepareExecution>> | undefined;

    try {
      // ── Steps 1-6: Prepare (understand, retrieve, memory, plan, select model) ──
      prepared = await this.prepareExecution(request, trace);

      // ── Step 7: Execute Plan (with tool calls + reflection loop) ──────────
      const stepExecute = performance.now();
      const executionResult = await this.executePlan(prepared.plan, trace);
      trace.steps.push({
        phase: 'execute',
        duration: performance.now() - stepExecute,
        result: executionResult.success ? 'completed' : 'failed',
      });
      trace.retries = executionResult.retries;

      // ── Step 8: BUILD RESPONSE ───────────────────────────────────────────
      const content = executionResult.success
        ? executionResult.output
        : `I encountered an issue: ${executionResult.error}. Please try rephrasing your request.`;

      const modelUsed = prepared.modelSelection.modelId;
      const providerUsed = prepared.modelSelection.provider;

      // ── Step 9: STORE MEMORY ─────────────────────────────────────────────
      await this.storeExecutionMemory({
        request: request.message,
        response: content,
        intent: prepared.intent.type,
        plan: prepared.plan,
        executionResult,
        trace,
      });

      // ── Step 10: COMPLETE ────────────────────────────────────────────────
      trace.totalDuration = performance.now() - startTime;

      await this.log('info', 'runtime', 'Request completed', {
        duration: trace.totalDuration,
        success: executionResult.success,
        modelUsed,
        providerUsed,
        toolsCalled: trace.toolsCalled,
        retries: trace.retries,
      });

      this.agent.runtime.running = false;
      this.agent.runtime.currentTask = null;
      this.currentRequest = undefined;
      this.currentModelSelection = undefined;

      return {
        content,
        modelUsed,
        providerUsed,
        chainUsed: undefined as string | undefined,
        sessionId: this.sessionId,
        trace,
        success: executionResult.success,
        error: executionResult.error,
        usage: this.lastUsage,
      };

    } catch (err: any) {
      this.agent.runtime.running = false;
      this.agent.runtime.currentTask = null;
      this.currentRequest = undefined;
      this.currentModelSelection = undefined;
      this.agent.runtime.errorCount++;

      await this.log('error', 'runtime', 'Execution error', {
        error: err.message,
        stack: err.stack?.slice(0, 500),
      });

      trace.totalDuration = performance.now() - startTime;

      return {
        content: `An error occurred: ${err.message}`,
        modelUsed: prepared?.modelSelection?.modelId || 'unknown',
        providerUsed: prepared?.modelSelection?.provider,
        sessionId: this.sessionId,
        trace,
        success: false,
        error: err.message,
      };
    }
  }

  /**
   * Execute a request with streaming response.
   * Goes through the full planning loop (steps 1-6), then streams the LLM
   * response tokens (step 7), then completes memory storage and logging (steps 8-10).
   *
   * Yields text tokens as they arrive from the LLM, and returns the final
   * RuntimeResponse when the stream completes.
   */
  async *executeStream(request: RuntimeRequest): AsyncGenerator<string, RuntimeResponse, void> {
    const startTime = performance.now();
    const trace: ExecutionTrace = {
      totalDuration: 0,
      steps: [],
      toolsCalled: [],
      retries: 0,
    };

    this.agent.runtime.running = true;
    this.agent.runtime.currentTask = request.message.slice(0, 100);
    this.currentRequest = request;

    try {
      // ── Steps 1-6: Prepare (non-streaming — no tokens yielded) ───────────
      const prepared = await this.prepareExecution(request, trace);
      this.currentModelSelection = prepared.modelSelection;

      // ── Step 7: Stream from LLM (yields tokens) ──────────────────────────
      const stepExecute = performance.now();

      let fullContent = '';
      let finalLLMResponse: LLMResponse | undefined;
      let executionError: string | undefined;

      if (this.llm && prepared.plan.tasks.length > 0) {
        // Build the LLM request using the first task as the primary generation
        const llmRequest = this.buildLLMRequest(request, prepared.modelSelection, prepared.knowledge);

        try {
          const stream = this.llm.executeStream(llmRequest);
          let result: IteratorResult<string, LLMResponse>;

          while (!(result = await stream.next()).done) {
            fullContent += result.value;
            yield result.value;
          }
          finalLLMResponse = result.value;
        } catch (err: any) {
          executionError = err.message;
          trace.toolsCalled.push('llm');

          // Attempt reflection and retry
          if (this.agent.reflection.allowStrategyChange) {
            await this.log('warn', 'runtime', 'Stream error, attempting retry', {
              error: err.message,
            });

            try {
              const llmRequest2 = this.buildLLMRequest(request, prepared.modelSelection, prepared.knowledge);
              const stream2 = this.llm.executeStream(llmRequest2);
              let result2: IteratorResult<string, LLMResponse>;

              while (!(result2 = await stream2.next()).done) {
                fullContent += result2.value;
                yield result2.value;
              }
              finalLLMResponse = result2.value;
              executionError = undefined;
            } catch (err2: any) {
              executionError = err2.message;
            }
          }
        }

        trace.retries = executionError ? 1 : 0;
      } else {
        // No LLM executor — return placeholder
        fullContent = `[Runtime processed: ${request.message}]`;
        yield fullContent;
      }

      trace.steps.push({
        phase: 'execute',
        duration: performance.now() - stepExecute,
        result: executionError ? 'failed' : 'completed',
      });

      const modelUsed = prepared.modelSelection.modelId;
      const providerUsed = prepared.modelSelection.provider;
      const content = executionError
        ? `I encountered an issue during streaming: ${executionError}`
        : fullContent;

      // ── Step 8: STORE MEMORY ─────────────────────────────────────────────
      await this.storeExecutionMemory({
        request: request.message,
        response: content,
        intent: prepared.intent.type,
        plan: prepared.plan,
        executionResult: { success: !executionError, output: content, error: executionError },
        trace,
      });

      // ── Step 9: COMPLETE ─────────────────────────────────────────────────
      trace.totalDuration = performance.now() - startTime;

      this.recordUsage(request.sessionId, modelUsed, providerUsed, finalLLMResponse?.usage);

      await this.log('info', 'runtime', 'Stream request completed', {
        duration: trace.totalDuration,
        success: !executionError,
        modelUsed,
        providerUsed,
        tokens: finalLLMResponse?.usage,
        retries: trace.retries,
      });

      this.agent.runtime.running = false;
      this.agent.runtime.currentTask = null;
      this.currentRequest = undefined;
      this.currentModelSelection = undefined;

      return {
        content,
        modelUsed,
        providerUsed,
        chainUsed: 'primary',
        sessionId: this.sessionId,
        trace,
        success: !executionError,
        error: executionError,
        usage: finalLLMResponse?.usage,
      };

    } catch (err: any) {
      this.agent.runtime.running = false;
      this.agent.runtime.currentTask = null;
      this.currentRequest = undefined;
      this.currentModelSelection = undefined;
      this.agent.runtime.errorCount++;

      await this.log('error', 'runtime', 'Stream execution error', {
        error: err.message,
      });

      trace.totalDuration = performance.now() - startTime;

      return {
        content: `An error occurred: ${err.message}`,
        modelUsed: 'unknown',
        sessionId: this.sessionId,
        trace,
        success: false,
        error: err.message,
      };
    }
  }

  // ============================================================================
  // Shared Preparation (Steps 1-6)
  // ============================================================================

  /**
   * Execute steps 1-6 of the agent loop:
   *   Receive → Understand → Retrieve → Load Memory → Create Plan → Select Model
   */
  private async prepareExecution(
    request: RuntimeRequest,
    trace: ExecutionTrace
  ): Promise<{
    intent: Intent;
    knowledge: Array<{ source: string; content: string; score: number }>;
    memories: MemoryEntry[];
    plan: Plan;
    modelSelection: { modelId: string; provider: string };
  }> {
    // ── Step 1: RECEIVE ──────────────────────────────────────────────────
    await this.log('info', 'runtime', 'Received request', {
      message: request.message.slice(0, 200),
      sessionId: request.sessionId || this.sessionId,
    });

    // ── Step 2: UNDERSTAND INTENT ─────────────────────────────────────────
    const stepUnderstand = performance.now();
    const intent = await this.understandIntent(request.message);
    trace.steps.push({
      phase: 'understand',
      duration: performance.now() - stepUnderstand,
      result: intent.type,
    });

    // ── Step 3: RETRIEVE KNOWLEDGE ────────────────────────────────────────
    const stepRetrieve = performance.now();
    const knowledge = await this.retrieveKnowledge(intent.searchQuery || request.message);
    trace.steps.push({
      phase: 'retrieve',
      duration: performance.now() - stepRetrieve,
      result: `${knowledge.length} sources`,
    });

    // ── Step 4: LOAD MEMORY ───────────────────────────────────────────────
    const stepMemory = performance.now();
    const memories = await this.loadRelevantMemory(intent.searchQuery || request.message);
    trace.steps.push({
      phase: 'memory',
      duration: performance.now() - stepMemory,
      result: `${memories.length} memories`,
    });

    // ── Step 5: CREATE PLAN ──────────────────────────────────────────────
    const stepPlan = performance.now();
    const plan = await this.createPlan(request.message, intent, knowledge, memories);
    trace.steps.push({
      phase: 'plan',
      duration: performance.now() - stepPlan,
      result: `${plan.tasks.length} tasks`,
    });

    // ── Step 6: SELECT MODEL ─────────────────────────────────────────────
    const stepModel = performance.now();
    // Resolve model: if request.model has a provider prefix (e.g., 'anthropic/claude-sonnet'),
    // use it directly. Otherwise, use the model router to select the best model for the intent.
    const modelSelection = request.model
      ? (request.model.includes('/')
        ? { modelId: request.model.split('/')[1], provider: request.model.split('/')[0] }
        : this.selectModel(intent.type))
      : this.selectModel(intent.type);
    trace.modelUsed = modelSelection.modelId;
    trace.steps.push({
      phase: 'model-select',
      duration: performance.now() - stepModel,
      result: `${modelSelection.modelId} (${modelSelection.provider})`,
    });

    this.currentModelSelection = modelSelection;

    return { intent, knowledge, memories, plan, modelSelection };
  }

  // ============================================================================
  // Phase Implementations
  // ============================================================================

  /**
   * Step 2: Understand the user's intent by classifying the message.
   */
  private async understandIntent(message: string): Promise<Intent> {
    const lower = message.toLowerCase();

    if (lower.startsWith('/') || lower.startsWith('!')) {
      return { type: 'command', searchQuery: message.slice(1).trim() };
    }
    if (lower.startsWith('search') || lower.startsWith('find') || lower.startsWith('look up')) {
      return { type: 'research', searchQuery: message };
    }
    if (lower.startsWith('create') || lower.startsWith('build') || lower.startsWith('generate')) {
      return { type: 'creation', searchQuery: message };
    }
    if (lower.startsWith('fix') || lower.startsWith('debug') || lower.startsWith('error')) {
      return { type: 'debugging', searchQuery: message };
    }
    if (lower.startsWith('explain') || lower.startsWith('what') || lower.startsWith('how')) {
      return { type: 'question', searchQuery: message };
    }
    if (lower.startsWith('plan') || lower.startsWith('design') || lower.startsWith('architect')) {
      return { type: 'planning', searchQuery: message };
    }
    if (lower.startsWith('translate') || lower.startsWith('convert')) {
      return { type: 'translation', searchQuery: message };
    }

    return { type: 'general', searchQuery: message };
  }

  /**
   * Step 3: Retrieve relevant knowledge from external sources.
   */
  private async retrieveKnowledge(query: string): Promise<Array<{ source: string; content: string; score: number }>> {
    if (this.agent.knowledge.sources.length === 0) return [];

    const results: Array<{ source: string; content: string; score: number }> = [];

    for (const source of this.agent.knowledge.sources) {
      await this.log('debug', 'knowledge', `Querying source: ${source.name}`, {
        query: query.slice(0, 100),
        sourceType: source.type,
      });

      results.push({
        source: source.name,
        content: `[Knowledge from ${source.name} — ${source.type}]`,
        score: 1.0,
      });
    }

    return results.slice(0, this.agent.knowledge.defaultConfig.topK);
  }

  /**
   * Step 4: Load relevant memories from the memory system.
   */
  private async loadRelevantMemory(query: string): Promise<MemoryEntry[]> {
    return [];
  }

  /**
   * Step 5: Create a plan by decomposing the goal into tasks.
   */
  private async createPlan(
    message: string,
    intent: Intent,
    knowledge: Array<{ source: string; content: string; score: number }>,
    _memories: MemoryEntry[]
  ): Promise<Plan> {
    const tasks: PlannedTask[] = [
      {
        id: 'task-1',
        description: `Process request: ${message.slice(0, 150)}`,
        priority: 'high',
        order: 1,
        dependsOn: [],
        requiredTools: [],
        requiredSkills: [],
        status: 'pending',
        verificationCriteria: ['Response is relevant and accurate'],
      },
    ];

    return {
      id: `plan-${Date.now()}`,
      goal: message,
      tasks,
      dependencies: [],
      estimatedDuration: 30000,
      createdAt: Date.now(),
    };
  }

  /**
   * Step 6: Select the optimal model for the task type.
   */
  private selectModel(taskType: string): { modelId: string; provider: string } {
    const categoryMap: Record<string, keyof typeof this.agent.modelRouter.models> = {
      coding: 'coding',
      debugging: 'coding',
      creation: 'creative',
      research: 'reasoning',
      question: 'reasoning',
      planning: 'reasoning',
      translation: 'creative',
      command: 'fast',
      general: 'reasoning',
    };

    const category = categoryMap[taskType] || 'reasoning';
    const models = this.agent.modelRouter.models[category];

    if (!models || models.length === 0) {
      for (const cat of Object.values(this.agent.modelRouter.models)) {
        if (cat.length > 0) return { modelId: cat[0].modelId, provider: cat[0].provider };
      }
      return { modelId: 'claude-sonnet-4-20250514', provider: 'anthropic' };
    }

    const sorted = [...models].sort((a, b) => a.priority - b.priority);
    return { modelId: sorted[0].modelId, provider: sorted[0].provider };
  }

  /**
   * Step 7: Execute the plan with tool calls and reflection loop.
   *
   * When an LLMExecutor is available, the primary task executes an actual
   * LLM call using the request context, model selection, and system prompt.
   */
  private async executePlan(
    plan: Plan,
    trace: ExecutionTrace
  ): Promise<{ success: boolean; output: string; error?: string; retries: number }> {
    let fullOutput = '';
    let retries = 0;
    const maxRetries = this.agent.reflection.maxRetries;

    for (const task of plan.tasks) {
      let attempt = 0;
      let taskComplete = false;

      while (!taskComplete && attempt <= maxRetries) {
        attempt++;
        if (attempt > 1) retries++;

        const toolResult = await this.executeTask(task);
        if (toolResult.success) {
          fullOutput += (toolResult.output as string) || '';
          taskComplete = true;
          task.status = 'completed';

          // Track usage if returned
          const execMeta = toolResult.metadata as Record<string, unknown> | undefined;
          if (execMeta?.usage) {
            const u = execMeta.usage as { totalTokens?: number };
            trace.tokensUsed = (trace.tokensUsed || 0) + (u.totalTokens || 0);
          }
          if (execMeta?.provider) {
            trace.providerUsed = execMeta.provider as string;
          }
        } else {
          const reflection = await this.reflect(task, toolResult, attempt);
          task.status = reflection.shouldRetry ? 'pending' : 'failed';

          if (reflection.shouldRetry) {
            await this.log('info', 'runtime', `Retrying task ${task.id} (attempt ${attempt})`, {
              retryStrategy: reflection.retryStrategy,
            });
          } else {
            task.status = 'failed';
            break;
          }
        }

        if (toolResult.tool) trace.toolsCalled.push(toolResult.tool);
      }

      if (task.status === 'failed') {
        return {
          success: false,
          output: fullOutput,
          error: `Task "${task.description}" failed after ${attempt} attempts`,
          retries,
        };
      }
    }

    // VALIDATE
    if (this.agent.reflection.minConfidence > 0) {
      const confidence = this.estimateConfidence(fullOutput);
      if (confidence < this.agent.reflection.minConfidence) {
        await this.log('warn', 'runtime', 'Low confidence result', {
          confidence,
          threshold: this.agent.reflection.minConfidence,
        });
      }
    }

    return { success: true, output: fullOutput, retries };
  }

  /**
   * Build an LLM request from the runtime request and model selection.
   * Uses the agent's system prompt as the system message if no messages
   * are pre-provided in the request.
   */
  private buildLLMRequest(
    request: RuntimeRequest,
    modelSelection: { modelId: string; provider: string },
    knowledge: Array<{ source: string; content: string; score: number }>
  ): LLMRequest {
    // Use pre-built messages if provided
    if (request.messages && request.messages.length > 0) {
      return {
        model: `${modelSelection.provider}/${modelSelection.modelId}`,
        messages: request.messages,
        maxTokens: request.maxTokens || this.agent.configuration.limits.maxTokens,
        temperature: this.agent.configuration.model.temperature,
      };
    }

    // Build from system prompt + user message
    const knowledgeContext = knowledge.length > 0
      ? `\n\nRelevant context:\n${knowledge.map(k => `[${k.source}]: ${k.content}`).join('\n')}`
      : '';

    const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      {
        role: 'system',
        content: `${this.agent.systemPrompt.template}\n\nPersonality: ${this.agent.personality.tone}\n${this.agent.personality.customRules?.map(r => `- ${r}`).join('\n') || ''}${knowledgeContext}`,
      },
      {
        role: 'user',
        content: request.message,
      },
    ];

    return {
      model: `${modelSelection.provider}/${modelSelection.modelId}`,
      messages,
      maxTokens: request.maxTokens || this.agent.configuration.limits.maxTokens,
      temperature: this.agent.configuration.model.temperature,
    };
  }

  /**
   * Execute a single task. When an LLMExecutor is available, makes an actual
   * LLM call using the agent's model router, system prompt, and request context.
   * Otherwise returns a placeholder result.
   */
  private async executeTask(task: PlannedTask): Promise<ToolCallResult & { metadata?: Record<string, unknown> }> {
    const startTime = performance.now();

    // If LLM executor is available, make an actual LLM call
    if (this.llm && this.currentRequest && this.currentModelSelection) {
      const knowledge = await this.retrieveKnowledge(task.description);
      const llmRequest = this.buildLLMRequest(this.currentRequest, this.currentModelSelection, knowledge);

      try {
        const response = await this.llm.execute(llmRequest);
        this.lastUsage = response.usage;
        this.recordUsage(
          this.currentRequest?.sessionId,
          this.currentModelSelection?.modelId,
          this.currentModelSelection?.provider,
          response.usage
        );
        return {
          success: true,
          output: response.content,
          duration: performance.now() - startTime,
          tool: 'llm',
          timestamp: Date.now(),
          metadata: {
            usage: response.usage,
            model: response.model,
            provider: this.currentModelSelection.provider,
          },
        };
      } catch (err: any) {
        return {
          success: false,
          output: null,
          error: err.message,
          duration: performance.now() - startTime,
          tool: 'llm',
          timestamp: Date.now(),
          metadata: { provider: this.currentModelSelection.provider },
        };
      }
    }

    // No LLM executor — return placeholder
    return {
      success: true,
      output: `[Executed: ${task.description}]`,
      duration: performance.now() - startTime,
      tool: 'llm',
      timestamp: Date.now(),
    };
  }

  /**
   * Step 7b: Reflect on execution results and decide next action.
   */
  private async reflect(
    task: PlannedTask,
    result: ToolCallResult,
    attempt: number
  ): Promise<ReflectionResult> {
    const maxRetries = this.agent.reflection.maxRetries;

    if (result.success) {
      return {
        success: true,
        resultsCorrect: true,
        errors: [],
        shouldRetry: false,
        attempt,
        maxRetries,
        timestamp: Date.now(),
        confidence: 0.9,
        needsMoreInfo: false,
      };
    }

    const errorMsg = result.error || 'Unknown error';
    const isRateLimit = errorMsg.includes('rate') || errorMsg.includes('429');
    const isTimeout = errorMsg.includes('timeout') || errorMsg.includes('timed out');
    const isAuth = errorMsg.includes('auth') || errorMsg.includes('401');
    const isRecoverable = isRateLimit || isTimeout;

    return {
      success: false,
      resultsCorrect: false,
      errors: [errorMsg],
      shouldRetry: attempt < maxRetries && (isRecoverable || this.agent.reflection.allowStrategyChange),
      retryStrategy: isRateLimit ? 'backoff-and-retry' : isTimeout ? 'reduce-complexity' : 'alternative-approach',
      attempt,
      maxRetries,
      timestamp: Date.now(),
      confidence: 0.2,
      needsMoreInfo: isAuth,
      betterApproach: isAuth ? 'Check credentials and try again' : undefined,
    };
  }

  /**
   * Store execution trace in memory for future learning.
   */
  private async storeExecutionMemory(context: {
    request: string;
    response: string;
    intent: string;
    plan: Plan;
    executionResult: any;
    trace: ExecutionTrace;
  }): Promise<void> {
    if (!this.agent.memory.episodic.enabled) return;

    const entry: MemoryEntry = {
      id: `ep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tier: 'episodic',
      type: 'execution',
      content: {
        request: context.request,
        response: context.response,
        intent: context.intent,
        success: context.executionResult.success,
        duration: context.trace.totalDuration,
        toolsCalled: context.trace.toolsCalled,
        retries: context.trace.retries,
      },
      metadata: {
        modelUsed: context.trace.modelUsed,
        tokensUsed: context.trace.tokensUsed,
      },
      timestamp: Date.now(),
    };

    await this.eventBus.emit(
      EventBus.createEvent('brain:memory-stored', 'agent-runtime', {
        tier: 'episodic',
        entryId: entry.id,
        type: entry.type,
      })
    );
  }

  /**
   * Simple confidence estimate based on output length and completeness.
   */
  private estimateConfidence(output: string): number {
    if (!output || output.length === 0) return 0;
    if (output.includes('[Error') || output.includes('sorry') || output.includes('cannot')) return 0.3;
    if (output.length < 20) return 0.5;
    if (output.length < 100) return 0.7;
    return 0.9;
  }

  // ============================================================================
  // Logging
  // ============================================================================

  private async log(
    level: 'debug' | 'info' | 'warn' | 'error',
    source: string,
    message: string,
    data?: Record<string, unknown>
  ): Promise<void> {
    if (this.agent.observability.logLevel === 'debug' && level === 'debug' && Math.random() > this.agent.observability.samplingRate) {
      return;
    }

    const entry: ObservabilityLog = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      category: 'performance',
      level,
      source,
      message,
      data,
    };

    const eventType = level === 'error' ? 'system:error' : level === 'warn' ? 'system:warn' : 'system:info';
    await this.eventBus.emit(
      EventBus.createEvent(eventType as 'system:info' | 'system:warn' | 'system:error', source, {
        logId: entry.id,
        message,
        data,
      })
    );

    if (level === 'error') console.error(`[${source}] ${message}`, data || '');
    else if (level === 'warn') console.warn(`[${source}] ${message}`, data || '');
    else if (level === 'debug') console.debug(`[${source}] ${message}`, data || '');
    else console.log(`[${source}] ${message}`, data || '');
  }
}

// ============================================================================
// Types
// ============================================================================

interface Intent {
  type: 'command' | 'research' | 'creation' | 'debugging' | 'question' | 'planning' | 'translation' | 'general';
  searchQuery?: string;
}

// ============================================================================
// Factory
// ============================================================================

export function createRuntime(agent: AgentDesign, llm?: LLMExecutor, options?: RuntimeOptions): AgentRuntime {
  return new AgentRuntime(agent, llm, options);
}
