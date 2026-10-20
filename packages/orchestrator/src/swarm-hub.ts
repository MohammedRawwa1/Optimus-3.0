/**
 * Swarm Hub — Adapted from ruflo-main/v3/coordination/swarm-hub
 *
 * Central coordination point for the MIMO 2.6 agent swarm.
 * Manages agent lifecycle, task orchestration, and topology configuration.
 *
 * Phase 2 integration:
 * - FanOutDispatcher for 300+ parallel agent dispatch
 * - BatchExecutor for rate-limited batch execution
 * - CostController for budget-aware dispatching
 * - TokenCounter for context management
 * - All wired into MetaPlanner for strategy-based execution
 */

import {
  AgentDefinition,
  AgentId,
  AgentState,
  SwarmConfig,
  SwarmMetrics,
  TaskDefinition,
  TaskResult,
  Result,
  success,
  failure,
  globalEventBus,
  EventBus,
  TopologyType,
} from '@optimus/core';
import { AgentRegistry, createAgentRegistry } from './agent-registry.js';
import { TaskOrchestrator, createTaskOrchestrator } from './task-orchestrator.js';
import { defaultSwarmConfig, defaultAgentRoles, getTopologyConfig } from './swarm-config.js';
import { MetaPlanner, createMetaPlanner, type MetaPlan } from './meta-planner.js';
import { ModelRouter, ProviderExecutor, createModelRouter } from './providers.js';
import { CostController, createCostController } from './cost-governance.js';
import { TokenCounter, createTokenCounter } from './token-counter.js';
import { FanOutDispatcher, createFanOutDispatcher, type FanOutConfig } from './fan-out-dispatcher.js';
import { BatchExecutor, createBatchExecutor, type BatchConfig } from './batch-executor.js';
import { ResultAggregator, createResultAggregator } from './result-aggregator.js';
import { FactChecker, createFactChecker } from './fact-checker.js';
import { SynthesisOrchestrator, createSynthesisOrchestrator } from './synthesis-orchestrator.js';
import { QualityScorer, createQualityScorer } from './quality-scorer.js';
import { OutputAssembler, createOutputAssembler } from './output-assembler.js';

// Phase 4: MCP Skill Bridge — GodMode + Ghost Browser
import {
  SkillRegistry,
  createSkillRegistry,
  SkillExecutor,
  createSkillExecutor,
  registerGodModeSkill,
  registerGhostBrowserSkill,
  registerCLIHubSkill,
  registerHumanizerSkill,
} from '@optimus/skills-engine';
import {
  MCPServer,
  createMCPServer,
  MCPSkillBridge,
  createMCPSkillBridge,
} from '@optimus/mcp';

// Phase 5: Skill Recommender
import {
  SkillRecommender,
  createSkillRecommender,
  type SkillRecommendationResult,
} from './skill-recommender.js';

// Phase 5: User-Facing Features — Attachment Links, Microphone, Personalization
import {
  AttachmentLinkHandler,
  createAttachmentLinkHandler,
  type AttachmentResult,
} from './attachment-link-handler.js';
import {
  MicrophoneStream,
  createMicrophoneStream,
  type RecordingResult,
} from './microphone-stream.js';
import {
  UserPersonalizer,
  createUserPersonalizer,
  type UserProfile,
  type UserSession,
  type PipelineHooks,
} from './user-personalizer.js';

// =============================================================================
// Extended SwarmHub Interface with Phase 2 components
// =============================================================================

export interface ISwarmHub {
  initialize(config?: Partial<SwarmConfig>): Promise<void>;
  isInitialized(): boolean;
  start(): Promise<void>;
  stop(): Promise<void>;
  spawnAgent(agentId: AgentId): Promise<Result<AgentState>>;
  spawnAllAgents(): Promise<Result<AgentState>[]>;
  submitTask(task: Omit<TaskDefinition, 'id' | 'createdAt'>): Promise<Result<TaskDefinition>>;
  getAgent(agentId: AgentId): AgentState | undefined;
  getTask(taskId: string): TaskDefinition | undefined;
  getTaskResult(taskId: string): TaskResult | undefined;
  getMetrics(): SwarmMetrics;
  getConfig(): SwarmConfig;
  setTopology(topology: TopologyType): void;
  getAgentRegistry(): AgentRegistry;
  getTaskOrchestrator(): TaskOrchestrator;
  // MIMO 3.0: MetaPlanner integration
  getMetaPlanner(): MetaPlanner;
  getModelRouter(): ModelRouter;
  submitGoal(goal: string, context?: Record<string, unknown>): Promise<MetaPlan>;
  // MIMO 3.0 Phase 2: Parallel execution engines
  getFanOutDispatcher(): FanOutDispatcher | undefined;
  getBatchExecutor(): BatchExecutor | undefined;
  getCostController(): CostController;
  getTokenCounter(): TokenCounter;
  // MIMO 3.0 Phase 3: Synthesis & verification
  getResultAggregator(): ResultAggregator | undefined;
  getFactChecker(): FactChecker | undefined;
  getSynthesisOrchestrator(): SynthesisOrchestrator | undefined;
  // MIMO 3.0 Phase 3.5: Quality scoring & output assembly
  getQualityScorer(): QualityScorer | undefined;
  getOutputAssembler(): OutputAssembler | undefined;
  // MIMO 3.0 Phase 4: GodMode, Ghost Browser, MCP Skill Bridge
  getSkillRegistry(): SkillRegistry | undefined;
  getSkillExecutor(): SkillExecutor | undefined;
  getMCPServer(): MCPServer | undefined;
  getMCPSkillBridge(): MCPSkillBridge | undefined;
  // MIMO 3.0 Phase 5: Skill Recommender
  getSkillRecommender(): SkillRecommender | undefined;
  recommendSkills(goal: string, context?: Record<string, unknown>): Promise<SkillRecommendationResult>;
  // MIMO 3.0 Phase 5: User-Facing Features
  getAttachmentLinkHandler(): AttachmentLinkHandler | undefined;
  downloadAttachment(url: string): Promise<import('@optimus/core').Result<AttachmentResult>>;
  getMicrophoneStream(): MicrophoneStream | undefined;
  getOrCreateMicrophoneStream(): MicrophoneStream;
  getUserPersonalizer(): UserPersonalizer | undefined;
  getOrCreateUserProfile(userId: string, name?: string): UserProfile;
  isFeatureEnabled(userId: string, featureName: string): boolean;
  getPipelineHooks(userId: string): PipelineHooks;
}

// =============================================================================
// SwarmHub — Central coordination point
// =============================================================================

export class SwarmHub implements ISwarmHub {
  private config!: SwarmConfig;
  private agentRegistry!: AgentRegistry;
  private taskOrchestrator!: TaskOrchestrator;
  private metaPlanner!: MetaPlanner;
  private modelRouter!: ModelRouter;
  /** Phase 2: Cost-aware scheduling and token management */
  private costController!: CostController;
  private tokenCounter!: TokenCounter;
  /** Phase 2: Parallel execution engines */
  private fanOutDispatcher!: FanOutDispatcher;
  private batchExecutor!: BatchExecutor;
  /** Phase 2: Provider executor (shared across dispatchers) */
  private providerExecutor!: ProviderExecutor;
  /** Phase 3: Synthesis & verification */
  private resultAggregator?: ResultAggregator;
  private factChecker?: FactChecker;
  private synthesisOrchestrator?: SynthesisOrchestrator;
  /** Phase 3.5: Quality scoring & output assembly */
  private qualityScorer?: QualityScorer;
  private outputAssembler?: OutputAssembler;
  /** Phase 4: GodMode + Ghost Browser skills */
  private skillRegistry?: SkillRegistry;
  private skillExecutor?: SkillExecutor;
  private mcpServer?: MCPServer;
  private mcpSkillBridge?: MCPSkillBridge;
  /** Phase 5: Skill Recommender */
  private skillRecommender?: SkillRecommender;
  /** Phase 5: User-Facing Features */
  private attachmentLinkHandler?: AttachmentLinkHandler;
  private microphoneStream?: MicrophoneStream;
  private userPersonalizer?: UserPersonalizer;

  private initialized = false;
  private running = false;
  private healthCheckTimer?: ReturnType<typeof setInterval>;

  /** Ensure hub is initialized before accessing internals */
  private ensureInitialized(): void {
    if (!this.initialized) {
      throw new Error('SwarmHub not initialized. Call await swarmHub.initialize() first.');
    }
  }

  async initialize(config?: Partial<SwarmConfig>): Promise<void> {
    this.config = { ...defaultSwarmConfig, ...config };
    this.agentRegistry = createAgentRegistry(this.config.healthCheckInterval);
    this.taskOrchestrator = createTaskOrchestrator(this.agentRegistry);

    // MIMO 3.0: Initialize ModelRouter and ProviderExecutor
    this.modelRouter = createModelRouter();
    this.providerExecutor = new ProviderExecutor(this.modelRouter);

    // MIMO 3.0 Phase 2: Initialize cost and token management
    // CostController automatically loads DEFAULT_PRICING from cost-governance.ts
    this.costController = createCostController();
    this.tokenCounter = createTokenCounter();

    // MIMO 3.0 Phase 2: Initialize parallel execution engines
    this.fanOutDispatcher = createFanOutDispatcher(
      this.agentRegistry,
      this.providerExecutor,
      {
        maxConcurrency: this.config.maxAgents,      // Scale to 500
        maxConcurrencyPerProvider: 50,
        retryAttempts: this.config.retryAttempts,
        timeout: this.config.messageTimeout,
        enableCostGovernance: true,
        enableCheckpointing: true,
        batchSize: 50,
        emitEvents: true,
        dailyBudgetCap: 10.0,
      },
      this.costController,
      undefined,  // recovery orchestrator passed if available
      this.tokenCounter
    );

    this.batchExecutor = createBatchExecutor(
      this.agentRegistry,
      this.providerExecutor,
      {
        batchSize: Math.min(20, this.config.maxAgents),
        maxConcurrency: Math.min(100, this.config.maxAgents),
        maxConcurrencyPerProvider: 25,
        retryAttempts: this.config.retryAttempts,
        timeout: this.config.messageTimeout,
        interBatchDelayMs: 200,
        enableCostGovernance: true,
        enableCheckpointing: false,
        emitEvents: true,
      },
      this.costController
    );

    // MIMO 3.0 Phase 3: Initialize synthesis & verification
    this.resultAggregator = createResultAggregator({
      emitEvents: true,
      preserveIndividualResults: true,
    });
    this.factChecker = createFactChecker({
      emitEvents: true,
      enableCrossReference: true,
      resolutionStrategy: 'majority-vote',
    });

    // MIMO 3.0 Phase 3.5: Initialize quality scoring & output assembly
    this.qualityScorer = createQualityScorer({
      emitEvents: true,
      minPassingScore: 3.0,
    });
    this.outputAssembler = createOutputAssembler({
      emitEvents: true,
      defaultFormat: 'markdown',
      includeMetadata: true,
    });

    // MIMO 3.0 Phase 4: Initialize Skill Registry & GodMode/Ghost Browser skills
    this.skillRegistry = createSkillRegistry();
    this.skillExecutor = createSkillExecutor(this.skillRegistry);

    // Register all Phase 4 skills
    registerGodModeSkill(this.skillRegistry);
    registerGhostBrowserSkill(this.skillRegistry);
    registerCLIHubSkill(this.skillRegistry);
    registerHumanizerSkill(this.skillRegistry);

    // Initialize MCP server for skill exposure
    this.mcpServer = createMCPServer({
      name: 'mimo-swarm-server',
      version: '3.0.0',
    });
    this.mcpSkillBridge = createMCPSkillBridge(
      this.mcpServer,
      this.skillExecutor,
      this.skillRegistry
    );
    this.mcpSkillBridge.registerAll();

    // MIMO 3.0 Phase 5: Initialize SkillRecommender
    this.skillRecommender = createSkillRecommender(
      this.skillRegistry,
      {
        maxRecommendations: 8,
        minScore: 0.1,
        emitEvents: true,
        useLLMDecomposition: false,
      }
      // No TaskDecomposer passed here — uses keyword-based sync inference.
      // If LLM decomposition is desired, pass this.taskDecomposer via updateConfig.
    );

    // MIMO 3.0 Phase 5: Initialize User-Facing Features
    this.attachmentLinkHandler = createAttachmentLinkHandler({
      allowedDomains: ['*'],
      maxConcurrentDownloads: 10,
      enableMimeVerification: true,
      cacheTTLMs: 300000,
      emitEvents: true,
    });
    this.microphoneStream = createMicrophoneStream({
      sampleRate: 16000,
      format: 'pcm_s16le',
      channels: 1,
      maxDurationMs: 60000,
      emitEvents: true,
    });
    this.userPersonalizer = createUserPersonalizer({
      sessionTimeoutMs: 3600000,
      maxSessionsPerUser: 5,
      autoCreateProfile: true,
      emitEvents: true,
    });

    this.synthesisOrchestrator = createSynthesisOrchestrator(
      this.resultAggregator,
      this.factChecker,
      {
        emitEvents: true,
        enableQualityScoring: true,
        enableOutputAssembly: true,
        minQualityScore: 3.0,
        lenientQualityGate: true,
        outputFormat: 'markdown',
      },
      this.qualityScorer,
      this.outputAssembler
    );

    // MIMO 3.0: Initialize MetaPlanner with ALL Phase 2 + Phase 3 components
    this.metaPlanner = createMetaPlanner(
      this.modelRouter,
      this.agentRegistry,
      {
        decompositionModel: 'deepseek-chat',
        maxSubtasks: 20,
        maxRetriesPerTask: this.config.retryAttempts,
        emitEvents: true,
        enableAutoRecovery: true,
        checkpointIntervalMs: 30000,
        enableFanOutDispatcher: true,
        enableBatchExecutor: true,
        enableSynthesis: true,
        levelConcurrency: 50,
      },
      undefined,                         // dagEngine (optional)
      undefined,                         // recoveryOrchestrator (optional)
      this.costController,
      this.tokenCounter,
      this.fanOutDispatcher,
      this.batchExecutor,
      this.resultAggregator,
      this.factChecker,
      this.synthesisOrchestrator
    );

    this.initialized = true;

    await globalEventBus.emit(
      EventBus.createEvent('swarm:initialized', 'swarm-hub', {
        config: this.config,
        topology: this.config.topology,
        metaPlanner: true,
        fanOutDispatcher: true,
        batchExecutor: true,
        costController: true,
        tokenCounter: true,
        resultAggregator: true,
        factChecker: true,
        synthesisOrchestrator: true,
        qualityScorer: true,
        outputAssembler: true,
        skillRegistry: true,
        mcpServer: true,
        mcpSkillBridge: true,
        godModeSkill: true,
        ghostBrowserSkill: true,
        skillRecommender: true,
        attachmentLinkHandler: true,
        microphoneStream: true,
        userPersonalizer: true,
      })
    );
  }

  isInitialized(): boolean {
    return this.initialized;
  }

  async start(): Promise<void> {
    this.ensureInitialized();
    if (this.running) return;

    this.running = true;

    // Start health check interval
    this.healthCheckTimer = setInterval(async () => {
      const staleAgents = await this.agentRegistry.pruneStaleAgents();
      if (staleAgents.length > 0) {
        await globalEventBus.emit(
          EventBus.createEvent('system:warn', 'swarm-hub', {
            message: `Pruned ${staleAgents.length} stale agents`,
            agents: staleAgents,
          })
        );
      }
    }, this.config.healthCheckInterval);

    await globalEventBus.emit(
      EventBus.createEvent('system:info', 'swarm-hub', {
        message: 'Swarm Hub started',
        action: 'start',
        metaPlannerAvailable: true,
        fanOutAvailable: true,
      })
    );
  }

  async stop(): Promise<void> {
    this.ensureInitialized();
    this.running = false;
    if (this.healthCheckTimer) {
      clearInterval(this.healthCheckTimer);
    }
  }

  async spawnAgent(agentId: AgentId): Promise<Result<AgentState>> {
    this.ensureInitialized();
    const roleConfig = defaultAgentRoles.find((a) => a.id === agentId);
    if (!roleConfig) {
      return failure(new Error(`Unknown agent: ${agentId}`));
    }

    const definition: AgentDefinition = {
      id: roleConfig.id,
      name: roleConfig.name,
      role: roleConfig.role,
      domain: roleConfig.domain,
      description: roleConfig.description,
      capabilities: roleConfig.capabilities,
      config: {
        maxConcurrency: 1,
        timeout: 30000,
        retryAttempts: this.config.retryAttempts,
        allowedTools: [],
        model: roleConfig.model,
      },
    };

    return this.agentRegistry.register(definition);
  }

  async spawnAllAgents(): Promise<Result<AgentState>[]> {
    this.ensureInitialized();
    const results: Result<AgentState>[] = [];
    for (const role of defaultAgentRoles) {
      const result = await this.spawnAgent(role.id);
      results.push(result);
    }
    return results;
  }

  async submitTask(task: Omit<TaskDefinition, 'id' | 'createdAt'>): Promise<Result<TaskDefinition>> {
    this.ensureInitialized();
    return this.taskOrchestrator.createTask(task);
  }

  /**
   * MIMO 3.0: Submit a high-level goal for autonomous planning and execution.
   * The MetaPlanner will:
   * 1. Decompose the goal into sub-tasks using LLM
   * 2. Assign agents to each sub-task
   * 3. Execute with strategy-based routing:
   *    - 'fan-out' → FanOutDispatcher (300+ parallel agents)
   *    - 'batch' → BatchExecutor (rate-limited parallel)
   *    - 'dynamic' → Level-by-level DAG execution
   */
  async submitGoal(goal: string, context?: Record<string, unknown>): Promise<MetaPlan> {
    this.ensureInitialized();
    const result = await this.metaPlanner.planAndExecute(goal, context);
    return result.plan;
  }

  getAgent(agentId: AgentId): AgentState | undefined {
    this.ensureInitialized();
    return this.agentRegistry.getAgent(agentId);
  }

  getTask(taskId: string): TaskDefinition | undefined {
    this.ensureInitialized();
    return this.taskOrchestrator.getTask(taskId);
  }

  getTaskResult(taskId: string): TaskResult | undefined {
    this.ensureInitialized();
    return this.taskOrchestrator.getTaskResult(taskId);
  }

  getMetrics(): SwarmMetrics {
    this.ensureInitialized();
    const agentMetrics = this.agentRegistry.getMetrics();
    const taskMetrics = this.taskOrchestrator.getMetrics();

    return {
      totalTasks: taskMetrics.totalCreated,
      completedTasks: taskMetrics.totalCompleted,
      failedTasks: taskMetrics.totalFailed,
      averageCompletionTime: taskMetrics.averageExecutionTime,
      agentUtilization: agentMetrics.totalAgents > 0
        ? agentMetrics.busyAgents / agentMetrics.totalAgents
        : 0,
    };
  }

  getConfig(): SwarmConfig {
    this.ensureInitialized();
    return this.config;
  }

  setTopology(topology: TopologyType): void {
    this.ensureInitialized();
    this.config.topology = topology;
  }

  getAgentRegistry(): AgentRegistry {
    this.ensureInitialized();
    return this.agentRegistry;
  }

  getTaskOrchestrator(): TaskOrchestrator {
    this.ensureInitialized();
    return this.taskOrchestrator;
  }

  /**
   * Get the MetaPlanner instance for advanced planning operations
   */
  getMetaPlanner(): MetaPlanner {
    this.ensureInitialized();
    return this.metaPlanner;
  }

  /**
   * Get the model router for provider configuration
   */
  getModelRouter(): ModelRouter {
    this.ensureInitialized();
    return this.modelRouter;
  }

  /**
   * Adopt an externally-configured ProviderExecutor (e.g. the API's, whose
   * ModelRouter has real API keys). The hub's own executor is replaced so swarm
   * dispatches authenticate; the internal router is updated to match so its
   * credentials are not silently blank.
   */
  setProviderExecutor(executor: ProviderExecutor, router?: ModelRouter): void {
    this.providerExecutor = executor;
    if (router) this.modelRouter = router;
    if (this.fanOutDispatcher) {
      (this.fanOutDispatcher as unknown as { providerExecutor: ProviderExecutor }).providerExecutor = executor;
    }
  }

  /**
   * Get the FanOutDispatcher for 300+ parallel agent dispatch
   */
  getFanOutDispatcher(): FanOutDispatcher | undefined {
    this.ensureInitialized();
    return this.fanOutDispatcher;
  }

  /** The hub's model router (blank credentials unless `setProviderExecutor` was called). */
  getProviderExecutor(): ProviderExecutor {
    this.ensureInitialized();
    return this.providerExecutor;
  }

  /**
   * Get the BatchExecutor for rate-limited batch execution
   */
  getBatchExecutor(): BatchExecutor | undefined {
    this.ensureInitialized();
    return this.batchExecutor;
  }

  /**
   * Get the CostController for budget management
   */
  getCostController(): CostController {
    this.ensureInitialized();
    return this.costController;
  }

  /**
   * Get the TokenCounter for token budget management
   */
  getTokenCounter(): TokenCounter {
    this.ensureInitialized();
    return this.tokenCounter;
  }

  /**
   * Get the ResultAggregator for synthesis and deduplication
   */
  getResultAggregator(): ResultAggregator | undefined {
    this.ensureInitialized();
    return this.resultAggregator;
  }

  /**
   * Get the FactChecker for claim extraction and contradiction detection
   */
  getFactChecker(): FactChecker | undefined {
    this.ensureInitialized();
    return this.factChecker;
  }

  /**
   * Get the SynthesisOrchestrator for the full synthesis pipeline
   */
  getSynthesisOrchestrator(): SynthesisOrchestrator | undefined {
    this.ensureInitialized();
    return this.synthesisOrchestrator;
  }

  /**
   * Get the QualityScorer for 5-axis quality evaluation
   */
  getQualityScorer(): QualityScorer | undefined {
    this.ensureInitialized();
    return this.qualityScorer;
  }

  /**
   * Get the OutputAssembler for file-native output generation
   */
  getOutputAssembler(): OutputAssembler | undefined {
    this.ensureInitialized();
    return this.outputAssembler;
  }

  /**
   * Get the SkillRegistry (Phase 4)
   */
  getSkillRegistry(): SkillRegistry | undefined {
    this.ensureInitialized();
    return this.skillRegistry;
  }

  /**
   * Get the SkillExecutor (Phase 4)
   */
  getSkillExecutor(): SkillExecutor | undefined {
    this.ensureInitialized();
    return this.skillExecutor;
  }

  /**
   * Get the MCP Server (Phase 4)
   */
  getMCPServer(): MCPServer | undefined {
    this.ensureInitialized();
    return this.mcpServer;
  }

  /**
   * Get the MCP Skill Bridge for exposing skills as MCP tools (Phase 4)
   */
  getMCPSkillBridge(): MCPSkillBridge | undefined {
    this.ensureInitialized();
    return this.mcpSkillBridge;
  }

  /**
   * Get the SkillRecommender for goal-to-skill mapping (Phase 5)
   */
  getSkillRecommender(): SkillRecommender | undefined {
    this.ensureInitialized();
    return this.skillRecommender;
  }

  /**
   * Convenience: recommend skills for a goal via SwarmHub
   */
  async recommendSkills(goal: string, context?: Record<string, unknown>): Promise<SkillRecommendationResult> {
    this.ensureInitialized();
    if (!this.skillRecommender) {
      throw new Error('SkillRecommender not initialized');
    }
    return this.skillRecommender.recommend(goal, context);
  }

  /**
   * Get the AttachmentLinkHandler for secure download and processing
   */
  getAttachmentLinkHandler(): AttachmentLinkHandler | undefined {
    this.ensureInitialized();
    return this.attachmentLinkHandler;
  }

  /**
   * Convenience: download an attachment via SwarmHub
   */
  async downloadAttachment(url: string): Promise<Result<AttachmentResult>> {
    this.ensureInitialized();
    if (!this.attachmentLinkHandler) {
      throw new Error('AttachmentLinkHandler not initialized');
    }
    return this.attachmentLinkHandler.download(url);
  }

  /**
   * Get the MicrophoneStream for audio capture
   */
  getMicrophoneStream(): MicrophoneStream | undefined {
    this.ensureInitialized();
    return this.microphoneStream;
  }

  /**
   * Get or create the MicrophoneStream (resets if not active)
   */
  getOrCreateMicrophoneStream(): MicrophoneStream {
    this.ensureInitialized();
    if (!this.microphoneStream || !this.microphoneStream.isActive) {
      this.microphoneStream = createMicrophoneStream({
        sampleRate: 16000,
        format: 'pcm_s16le',
        channels: 1,
        maxDurationMs: 60000,
        emitEvents: true,
      });
    }
    return this.microphoneStream;
  }

  /**
   * Get the UserPersonalizer for profile and session management
   */
  getUserPersonalizer(): UserPersonalizer | undefined {
    this.ensureInitialized();
    return this.userPersonalizer;
  }

  /**
   * Convenience: get or create a user profile
   */
  getOrCreateUserProfile(userId: string, name?: string): UserProfile {
    this.ensureInitialized();
    if (!this.userPersonalizer) {
      throw new Error('UserPersonalizer not initialized');
    }
    const existing = this.userPersonalizer.getProfile(userId);
    if (existing) return existing;
    const result = this.userPersonalizer.createProfile(userId, { name });
    if (!result.success) {
      throw new Error(`Failed to create profile: ${result.error.message}`);
    }
    return result.value;
  }

  /**
   * Convenience: check if a feature is enabled for a user
   */
  isFeatureEnabled(userId: string, featureName: string): boolean {
    this.ensureInitialized();
    if (!this.userPersonalizer) return false;
    return this.userPersonalizer.isFeatureEnabled(userId, featureName);
  }

  /**
   * Convenience: get pipeline hooks for personalization
   */
  getPipelineHooks(userId: string): PipelineHooks {
    this.ensureInitialized();
    if (!this.userPersonalizer) {
      throw new Error('UserPersonalizer not initialized');
    }
    return this.userPersonalizer.getPipelineHooks(userId);
  }
}

// =============================================================================
// Singleton instances
// =============================================================================

let defaultHub: SwarmHub | null = null;

export function createSwarmHub(): SwarmHub {
  return new SwarmHub();
}

export function getSwarmHub(): SwarmHub {
  if (!defaultHub) {
    defaultHub = createSwarmHub();
  }
  return defaultHub;
}

export function resetSwarmHub(): void {
  defaultHub = null;
}

// =============================================================================
// Phase 2 Full-Stack Factory
//
// Creates a fully-wired SwarmHub with all Phase 2 components initialized:
//   MetaPlanner + FanOutDispatcher + BatchExecutor + CostController + TokenCounter
//
// Usage:
//   const hub = createFullStackSwarmHub();
//   await hub.initialize({ maxAgents: 500 });
//   await hub.start();
//   const plan = await hub.submitGoal("Research quantum computing trends");
//   const dispatcher = hub.getFanOutDispatcher();
//   console.log(dispatcher.metrics);
// =============================================================================

export interface FullStackSwarmConfig {
  swarm?: Partial<SwarmConfig>;
  fanOut?: Partial<FanOutConfig>;
  batch?: Partial<BatchConfig>;
  metaPlanner?: {
    decompositionModel?: string;
    maxSubtasks?: number;
    maxRetriesPerTask?: number;
    levelConcurrency?: number;
  };
}

/**
 * Create a fully-wired SwarmHub with all Phase 2 components.
 * Accepts optional overrides for swarm, fan-out, batch, and meta-planner configs.
 */
export async function createFullStackSwarmHub(
  config?: FullStackSwarmConfig
): Promise<SwarmHub> {
  const hub = new SwarmHub();
  await hub.initialize(config?.swarm);

  // Apply fan-out config overrides if provided
  if (config?.fanOut) {
    const dispatcher = hub.getFanOutDispatcher();
    if (dispatcher) {
      dispatcher.updateConfig(config.fanOut);
    }
  }

  // Apply batch config overrides if provided
  if (config?.batch) {
    const executor = hub.getBatchExecutor();
    if (executor) {
      executor.updateConfig(config.batch);
    }
  }

  // Apply meta-planner config overrides if provided
  if (config?.metaPlanner) {
    const planner = hub.getMetaPlanner();
    planner.updateConfig({
      decompositionModel: config.metaPlanner.decompositionModel,
      maxSubtasks: config.metaPlanner.maxSubtasks,
      maxRetriesPerTask: config.metaPlanner.maxRetriesPerTask,
      levelConcurrency: config.metaPlanner.levelConcurrency,
    });
  }

  return hub;
}
