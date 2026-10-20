// =============================================================================
// MIMO 2.6 REST API — Service State Management
// =============================================================================

import {
  getSwarmHub,
  createSwarmHub,
  type SwarmHub,
  createCostController,
  type CostController,
  createObservabilityDashboard,
  type ObservabilityDashboard,
  createTenantManager,
  type TenantManager,
  createIntelligencePipeline,
  type IntelligencePipeline,
  createToolRegistry,
  type ToolRegistry,
  createCommunicationHub,
  type CommunicationHub,
  createResourceAllocator,
  type ResourceAllocator,
  type ModelRouter,
  createModelRouter,
  type ProviderExecutor,
  type AgentLLMExecutor,
  createProviderExecutor,
  createPersistenceManager,
  type PersistenceManager,
  registerAllFallbackChains,
  configureProvidersFromEnv,
  registerDefaultModels,
  createLocalToolkit,
  type LocalTool,
  type LocalToolkit,
  AttachmentLinkHandler,
  createAttachmentLinkHandler,
  MicrophoneStream,
  createMicrophoneStream,
  createAgentLoop,
  withResponseCache,
  createEmergencyStop,
  createApprovalGate,
  DANGEROUS_TOOL_RULES,
  createToolOutputSpill,
  createSessionLog,
  registerSessionTools,
  defineCoreSeams,
  registerCoreSeams,
  TokenMeter,
  ContextBudget,
  createCredentialPoolFromEnv,
  detectSandboxBackends,
  createBrowserProviderFromEnv,
  createDurableAgentStore,
  createGatewaysFromEnv,
  createDiagnosticsRegistry,
  createExtensionManager,
  createReplayLedger,
  createPluginStorage,
  type CredentialPool,
  type BrowserService,
  type SandboxBackend,
  type DurableAgentStore,
  type GatewayRegistry,
  type DiagnosticsRegistry,
  type ExtensionManager,
  type Extension,
  type ReplayLedger,
  type PluginStorage,
  type LedgerEntry,
  llmProvider,
  fsProvider,
  shellProvider,
  toolsProvider,
  LLM_SEAM,
  TOOLS_SEAM,
  type LlmService,
  type ToolsService,
  type EmergencyStop,
  type ApprovalGate,
  type ToolOutputSpill,
  type SessionLog,
  createAgentToolProvider,
  type AgentLoop,
  SubagentManager,
  SkillRegistry as AgentSkillRegistry,
  JobScheduler,
  ResponseCache,
  SemanticCache,
  MessageBus,
  createMessageBus,
  RedisDriver,
  createRedisDriver,
  createEventBusBridge,
  type EventBusBridge,
  type BusStats,
  type CacheStats,
  MemoryFiles,
} from '@optimus/orchestrator';
import { createExtensionCatalog } from './extensions.js';
import { createWorkflowStore, type WorkflowStore } from './workflow-store.js';
import { createWorkflowRunner, type WorkflowRunner } from './workflow-runner.js';
import { createDocGuard } from '@optimus/prompt-engine';
import {
  createAgent,
  AgentRuntime,
  type AgentDesign,
  type LLMExecutor,
} from '@optimus/agent-design';
import { globalEventBus, EventBus, type MimoEvent, type EventType } from '@optimus/core';
import {
  type MCPServer,
  type MCPSkillBridge,
  WebSocketTransport,
  createWebSocketTransport,
  type AgentStreamEvent,
  Context7Integration,
  createContext7Integration,
  createExternalMCPManager,
  type ExternalMCPManager,
} from '@optimus/mcp';
import {
  createMemoryStore,
  createMemoryCompressor,
  createSessionManager,
  createSecondBrainMcpTools,
  resolveEmbeddingProvider,
  createRagEngine,
  createRagMcpTools,
  type EmbeddingProvider,
  type RagEngine,
} from '@optimus/second-brain';
import { registerAllTasteSkills } from '@optimus/taste-engine';
import { registerAllSocialSkills } from '@optimus/social-skills';
import { registerAllMarketingSkills } from '@optimus/marketing-skills';
import { SkillRegistry, type SkillMetadata } from '@optimus/skills-engine';
import { ServiceRegistry, type ServiceDescriptor } from '@optimus/plugin-system';

// =============================================================================
// API Context — Wraps all orchestrator services
// =============================================================================

export interface ApiContext {
  swarm: SwarmHub;
  cost: CostController;
  observability: ObservabilityDashboard;
  tenants: TenantManager;
  pipeline: IntelligencePipeline;
  tools: ToolRegistry;
  communication: CommunicationHub;
  resourceAllocator: ResourceAllocator;
  modelRouter: ModelRouter;
  providerExecutor: ProviderExecutor;
  persistence: PersistenceManager;
  eventBus: typeof globalEventBus;
  /** Attachment link handler (Phase 5.1) */
  attachmentHandler: AttachmentLinkHandler;
  /** Microphone stream handler (Phase 5.2) */
  microphone: MicrophoneStream;
  /** AgentDesign — the composed agent specification */
  agentDesign: AgentDesign;
  /** AgentRuntime — full planning + reflection execution loop */
  runtime: AgentRuntime;
  /** MCP Server (created inside SwarmHub) — for tool invocation */
  mcpServer: MCPServer;
  /** MCP Skill Bridge — exposes skills as MCP tools */
  mcpSkillBridge: MCPSkillBridge;
  /** MCP WebSocket Transport — real-time agent event streaming */
  mcpWebSocket: WebSocketTransport;
  /** Context7 MCP Integration — live documentation fetching */
  context7Integration: Context7Integration;
  /** MIMO 2.7: embedding backend selected at boot (OpenAI/Ollama/HF/hash) */
  embeddings: EmbeddingProvider;
  /** MIMO 2.7: persistent retrieval-augmented-generation engine */
  rag: RagEngine;
  /** MIMO 2.7: manager for external MCP server connections */
  externalMcp: ExternalMCPManager;
  /** Optimus 3.0: sandboxed local agent tools (fs, shell, fetch) */
  localTools: LocalTool[];
  /** Optimus 3.0: provider-native function-calling agent loop */
  agentLoop: AgentLoop;
  /** Optimus 3.0: specialised child agents (researcher/coder/reviewer/…) */
  subagents: SubagentManager;
  /** Optimus 3.0: self-improving agent skill registry */
  agentSkills: AgentSkillRegistry;
  /** Optimus 3.0: cron/interval automation scheduler */
  scheduler: JobScheduler;
  /** Optimus 3.0: persistent MEMORY.md / USER.md loaded into every prompt */
  memoryFiles: MemoryFiles;
  /** Optimus 3.0: LLM response cache (Redis-backed, in-memory fallback) */
  cache: ResponseCache;
  /** Optimus 3.0: normalised prompt cache for trivially rephrased questions */
  semanticCache: SemanticCache;
  /** Optimus 3.0: distributed message bus (Redis/Kafka/RabbitMQ/memory) */
  bus: MessageBus;
  /** Optimus 3.0: shared Redis driver (caching, rate limiting, locks, pub/sub) */
  redis: RedisDriver;
  /** Optimus 3.0: bridges in-process core events onto the distributed bus */
  eventBridge: EventBusBridge;
  /** Optimus 3.0: scoped kill switch for agent runs */
  estop: EmergencyStop;
  /** Optimus 3.0: human-in-the-loop approval gate */
  approval: ApprovalGate;
  /** Optimus 3.0: filesystem-backed tool-output spill store */
  spill: ToolOutputSpill;
  /** Optimus 3.0: append-only session event log + projections + FTS search */
  sessionLog: SessionLog;
  /** Optimus 3.0: capability-seam registry (llm / fs / shell / tools providers) */
  serviceRegistry: ServiceRegistry;
  /** Optimus 3.0: cross-run token accounting (prompt/completion + budget) */
  tokenMeter: TokenMeter;
  /** Optimus 3.0: bounded pinned + reference context for agent prompts */
  contextBudget: ContextBudget;
  /** Optimus 3.0: multi-key credential pool with per-model cooldowns */
  credentialPool: CredentialPool;
  /** Optimus 3.0: OS confinement backends detected on this host */
  sandboxBackends: SandboxBackend[];
  /** Optimus 3.0: browser-use provider (undefined when not configured) */
  browser?: BrowserService;
  /** Optimus 3.0: persistent store for long-running agent runs */
  durableRuns: DurableAgentStore;
  /** Optimus 3.0: messaging gateway adapters (Telegram/Discord/Slack) */
  gateways: GatewayRegistry;
  /** Optimus 3.0: in-process runtime diagnostics (live gauges) */
  diagnostics: DiagnosticsRegistry;
  /** Optimus 3.0: approval-gated plugin mount/unmount (level-11 self-modification) */
  extensions: ExtensionManager;
  /** Optimus 3.0: extensions this API is able to mount, keyed by id */
  extensionCatalog: Map<string, Extension>;
  /** Optimus 3.0: durable per-plugin key/value store (quota-capped) */
  getPluginStorage: (pluginId: string) => PluginStorage;
  /** Optimus 3.0: per-session deterministic token ledger (replayable, costable) */
  getReplayLedger: (sessionId: string) => ReplayLedger;
  /** Optimus 3.0: durable workflow definitions + background runner */
  workflows: WorkflowStore;
  workflowRunner: WorkflowRunner;
  /** Optimus 3.0: every in-memory session ledger, for aggregate cost views */
  listReplayLedgers: () => Array<{
    sessionId: string;
    turns: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    entries: LedgerEntry[];
  }>;
}

let context: ApiContext | null = null;
let cleanupFns: Array<() => Promise<void>> = [];

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Register all skill sets on the SkillRegistry.
 * Loads from SKILLS_DIR if configured, then registers taste, social, and
 * marketing skills programmatically.
 */
async function setupSkills(skillRegistry: SkillRegistry | undefined): Promise<void> {
  if (!skillRegistry) return;

  // Load from disk if SKILLS_DIR is configured
  const skillsDir = process.env.SKILLS_DIR;
  if (skillsDir && skillsDir.trim().length > 0) {
    try {
      const loaded = await skillRegistry.loadFromDirectory(skillsDir.trim());
      if (loaded.length > 0) {
        console.log(`[Skills] Loaded ${loaded.length} skills from ${skillsDir}: ${loaded.map((s: SkillMetadata) => s.name).join(', ')}`);
      } else {
        console.log(`[Skills] No skills found in ${skillsDir} (directory may be empty or missing SKILL.md files)`);
      }
    } catch {
      console.warn(`[Skills] Failed to load skills from ${skillsDir}`);
    }
  }

  // Register taste skills (design, brand, motion, frontend quality)
  registerAllTasteSkills(skillRegistry);
  console.log('[Taste] Registered 13 taste skills (brandkit, brutalist, gpt-taste, image-to-code, redesign, high-end design, stitch, minimalist, output enforcement, mobile/ web image gen, legacy tastes)');

  // Register social media skills (LinkedIn content, analytics, voice)
  registerAllSocialSkills(skillRegistry);
  console.log('[Social] Registered 17 social media skills (analytics, content-matrix, gemini carousel/infographic, graphic-designer, hooks, newsletter, research, pinned-comment, post formatter/scorer/writer, profile, quotes, reels, voice-builder, youtube thumbnails)');

  // Register marketing skills (SEO, content strategy, copywriting, ads, analytics, CRO, etc.)
  registerAllMarketingSkills(skillRegistry);
  console.log('[Marketing] Registered 47 marketing skills (seo, ads, content, copywriting, cro, email, analytics, pr, video, sms, pricing, referrals, onboarding & more)');
}

/**
 * Create all core service factories.
 * Returns a flat object of initialized services.
 */
function setupServices() {
  const cost = createCostController();
  const observability = createObservabilityDashboard();
  const tenants = createTenantManager();
  const pipeline = createIntelligencePipeline();
  const tools = createToolRegistry();
  const communication = createCommunicationHub();
  const resourceAllocator = createResourceAllocator();
  const modelRouter = createModelRouter();

  // MIMO 2.7: load provider credentials from the environment so real keys
  // in .env actually reach the model router (2.6 never wired this up).
  const configuredProviders = configureProvidersFromEnv(modelRouter);
  registerDefaultModels(modelRouter);
  if (configuredProviders.length > 0) {
    console.log(`[Providers] Configured from env: ${configuredProviders.join(', ')}`);
  } else {
    console.log('[Providers] No cloud API keys in env — set OPENAI_API_KEY / ANTHROPIC_API_KEY / DEEPSEEK_API_KEY / GEMINI_API_KEY / GROQ_API_KEY, or run Ollama locally');
  }

  registerAllFallbackChains(modelRouter);

  const providerExecutor = createProviderExecutor(modelRouter);

  return {
    cost,
    observability,
    tenants,
    pipeline,
    tools,
    communication,
    resourceAllocator,
    modelRouter,
    providerExecutor,
  };
}

type Services = ReturnType<typeof setupServices>;

/**
 * Create the persistence manager, load brain state from disk, and start
 * auto-saving every 5 minutes.
 */
async function setupPersistence(
  pipeline: IntelligencePipeline,
  cost: CostController,
  tenants: TenantManager,
): Promise<PersistenceManager> {
  const persistence = createPersistenceManager(pipeline, cost, tenants);

  const loadResult = await persistence.load();
  if (loadResult.componentsLoaded.length > 0) {
    console.log(`[SecondBrain] Loaded ${loadResult.componentsLoaded.join(', ')} from disk`);
  }

  persistence.startAutoSave();
  return persistence;
}

/**
 * Build the AgentDesign specification and create the AgentRuntime.
 */
function setupAgent(providerExecutor: ProviderExecutor): { agentDesign: AgentDesign; runtime: AgentRuntime } {
  const agentDesign = createAgent({
    name: 'mimo-2.5',
    version: '0.1.0',
    author: 'MIMO Team',
    description: 'Optimus 3.0 — next-generation AI agent operating system',
    role: 'AI Operating System',
    languages: ['en'],
    capabilities: ['coding', 'research', 'planning', 'debugging', 'automation', 'multi-agent'],
    createdAt: new Date().toISOString(),
    supportedModels: ['claude-sonnet-4-20250514', 'gpt-4o', 'deepseek-chat', 'gemini-2.0-flash'],
  })
    .withSystemPrompt({
      version: '1.0.0',
      label: 'Optimus 3.0 Default',
      template: 'You are Optimus 3.0, a next-generation AI agent operating system. {{CUSTOM_INSTRUCTIONS}}',
      objectives: [
        'Deliver accurate, well-reasoned responses',
        'Use planning and reflection to verify results',
        'Leverage tools when appropriate for the task',
      ],
      reasoningRules: [
        'Break complex problems into smaller steps',
        'Verify assumptions before acting',
        'Consider multiple approaches before deciding',
      ],
      codingStandards: ['Write clean, maintainable code', 'Follow existing project conventions'],
      responseFormatting: ['Use markdown for structured responses', 'Include code blocks for code'],
      limitations: ['Cannot execute arbitrary code without permission', 'Cannot access external networks without user consent'],
      safetyRules: ['Never share API keys or credentials', 'Never execute destructive operations without confirmation'],
      ethicalConstraints: ['Respect user privacy', 'Do not generate harmful content'],
      executionPolicies: ['Retry on transient failures', 'Fall back to alternative models on auth errors'],
    })
    .withModelRouter({
      strategy: 'cost-optimized',
      models: {
        reasoning: [{ modelId: 'claude-sonnet-4-20250514', provider: 'anthropic', priority: 1, capabilities: ['reasoning'] }],
        coding: [{ modelId: 'claude-sonnet-4-20250514', provider: 'anthropic', priority: 1, capabilities: ['code'] }],
        vision: [],
        creative: [{ modelId: 'gpt-4o', provider: 'openai', priority: 1, capabilities: ['creative'] }],
        fast: [{ modelId: 'gpt-4o-mini', provider: 'openai', priority: 1, capabilities: ['fast'] }],
        local: [],
        fallback: [{ modelId: 'deepseek-chat', provider: 'deepseek', priority: 1, capabilities: ['general'] }],
      },
    })
    .build();

  const runtime = new AgentRuntime(agentDesign, providerExecutor as unknown as LLMExecutor);
  return { agentDesign, runtime };
}

/**
 * Set up the Context7 MCP integration for live documentation fetching.
 * Registers MCP tools on the provided MCPServer and performs a background
 * health check if configured.
 */
function setupContext7Integration(mcpServer: MCPServer): Context7Integration {
  const context7Integration = createContext7Integration(mcpServer, {
    apiKey: process.env.CONTEXT7_API_KEY,
  });
  context7Integration.registerTools();

  if (context7Integration.isConfigured) {
    // Test connectivity in background (non-blocking)
    context7Integration.healthCheck().then(status => {
      console.log(`[Context7] ${status.message}`);
    }).catch(() => {});
  } else {
    console.log('[Context7] Not configured — set CONTEXT7_API_KEY for live docs. Get a free key at https://context7.com/dashboard');
  }

  return context7Integration;
}

/**
 * Set up the Second Brain memory system.
 * Creates memory store, compressor, and session manager, loads persisted
 * memory from disk, starts auto-saving, and registers MCP memory tools
 * on the provided MCPServer.
 *
 * Returns a cleanup function to clear the persist interval on shutdown.
 */
async function setupSecondBrain(mcpServer: MCPServer): Promise<() => void> {
  const memoryStore = createMemoryStore();
  const memoryCompressor = createMemoryCompressor();
  const memorySessionManager = createSessionManager();

  // Load persisted memory from disk if available
  const { homedir } = await import('node:os');
  const fs = await import('node:fs');
  const memPath = homedir() + '/.optimus/memory.json';
  try {
    if (fs.existsSync(memPath)) {
      const raw = fs.readFileSync(memPath, 'utf-8');
      const data = JSON.parse(raw);
      if (Array.isArray(data)) {
        for (const entry of data) {
          memoryStore.store(entry);
        }
        console.log(`[SecondBrain] Loaded ${data.length} entries from ${memPath}`);
      } else {
        console.warn(`[SecondBrain] Expected array in ${memPath}, got ${typeof data}`);
      }
    }
  } catch (err) {
    // File not available or corrupt — start fresh
    console.warn(`[SecondBrain] Could not load ${memPath}: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Auto-persist memory to disk every 5 minutes
  const persistInterval = setInterval(() => {
    try {
      const allEntries = memoryStore.query({ limit: 10000 });
      fs.writeFileSync(memPath, JSON.stringify(allEntries, null, 2), 'utf-8');
    } catch {
      /* Silently handle disk write errors */
    }
  }, 300000);

  // Create and register second-brain MCP tools on the MCPServer
  const secondBrainTools = createSecondBrainMcpTools(memoryStore, memoryCompressor, memorySessionManager);
  for (const tool of secondBrainTools) {
    mcpServer.registerTool({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
      handler: (args) => tool.handler(args) as Promise<Record<string, unknown>>,
    });
  }
  console.log(`[SecondBrain] Registered ${secondBrainTools.length} memory MCP tools`);

  // Return a cleanup function to clear the persist interval on shutdown
  // Return a cleanup function to clear the persist interval on shutdown
  return () => { clearInterval(persistInterval); };
}

/**
 * Set up the MCP WebSocket transport for real-time agent event streaming.
 * Creates the WebSocket transport, wires the request handler to forward
 * MCP messages to the MCPServer, connects event bus subscriptions for
 * streaming, starts the transport, and sets up periodic swarm metric
 * reporting.
 *
 * Returns the skill bridge, web socket transport, and a cleanup function
 * for the metric interval.
 */
function setupMcpWebSocket(
  swarm: SwarmHub,
  mcpServer: MCPServer,
): {
  mcpSkillBridge: MCPSkillBridge;
  mcpWebSocket: WebSocketTransport;
  metricInterval: ReturnType<typeof setInterval>;
  unsubscribers: Array<() => void>;
} {
  const mcpSkillBridge = swarm.getMCPSkillBridge()!;

  const mcpWebSocketPort = parseInt(process.env.MCP_WS_PORT || '3101', 10);
  const mcpWebSocket = createWebSocketTransport({
    host: process.env.MCP_WS_HOST || '0.0.0.0',
    port: mcpWebSocketPort,
    path: '/ws/mcp',
    maxConnections: 100,
    heartbeatInterval: 30000,
    enableAgentStreaming: true,
    maxEventQueuePerClient: 1000,
  });

  // Wire request handler: forward MCP JSON-RPC messages to the MCPServer
  mcpWebSocket.onRequest(async (message: Record<string, unknown>) => {
    const method = message.method as string;
    const params = (message.params || {}) as Record<string, unknown>;

    if (method === 'list_tools' || method === 'help') {
      return mcpServer.callTool(method, params);
    }

    // Route tool calls through the MCPServer
    if (method && method.startsWith('tool:')) {
      const toolName = method.slice(5);
      return mcpServer.callTool(toolName, params);
    }

    // Direct tool call via name
    const tool = mcpServer.getTool(method);
    if (tool) {
      return mcpServer.callTool(method, params);
    }

    return { error: `Method not found: ${method}` };
  });

  // Wire real-time agent event streaming from EventBus → WebSocket
  const eventTypes = [
    'agent:status-changed', 'agent:spawned',
    'task:created', 'task:completed', 'task:failed',
    'swarm:phase-changed', 'swarm:milestone-reached',
    'system:info', 'system:warn', 'system:error',
  ];

  const unsubscribers: Array<() => void> = [];
  for (const eventType of eventTypes) {
    const unsubscribe = globalEventBus.on(eventType as EventType, (event: MimoEvent) => {
      const streamEvent: AgentStreamEvent = {
        type: mapEventType(event.type),
        channel: `agent:${event.data?.agentId || event.data?.taskId || 'system'}`,
        timestamp: new Date(event.timestamp).getTime(),
        data: event.data,
      };
      mcpWebSocket.streamAgentEvent(streamEvent);
    });
    unsubscribers.push(unsubscribe);
  }

  // Start the WebSocket transport (non-blocking)
  mcpWebSocket.start().then(() => {
    console.log(`[MCP] WebSocket transport started on ws://0.0.0.0:${mcpWebSocketPort}/ws/mcp`);
  }).catch((err: Error) => {
    console.warn(`[MCP] WebSocket transport failed to start: ${err.message}`);
  });

  // Stream swarm metrics periodically
  const metricInterval = setInterval(() => {
    if (!context) { clearInterval(metricInterval); return; }
    try {
      const metrics = swarm.getMetrics();
      mcpWebSocket.streamMetric({
        name: 'swarm.tasks.completed',
        value: metrics.completedTasks,
        unit: 'count',
        timestamp: Date.now(),
      });
      mcpWebSocket.streamMetric({
        name: 'swarm.agent.utilization',
        value: metrics.agentUtilization,
        unit: 'ratio',
        timestamp: Date.now(),
      });
    } catch {
      // Swarm might not be ready yet
    }
  }, 10000);

  return { mcpSkillBridge, mcpWebSocket, metricInterval, unsubscribers };
}

/**
 * Create the attachment link handler with Doc-Guard security scanning.
 */
function setupAttachmentHandler(): AttachmentLinkHandler {
  return createAttachmentLinkHandler({
    allowedDomains: ['*'],
    enableSSRFProtection: true,
    enableVirusScan: false, // Doc-Guard handles deep scanning
    docGuard: createDocGuard(),
    autoBlockMalicious: true,
    cacheTTLMs: 5 * 60 * 1000,
    maxConcurrentDownloads: 10,
    downloadTimeoutMs: 30000,
  });
}

/**
 * Set up the MIMO 2.7 RAG stack: resolve an embedding provider, create the
 * persistent RagEngine, load any previously indexed knowledge, register the
 * RAG MCP tools, and start periodic persistence.
 */
async function setupRag(mcpServer: MCPServer): Promise<{ embeddings: EmbeddingProvider; rag: RagEngine; interval: ReturnType<typeof setInterval> }> {
  const { provider, fallback, message } = await resolveEmbeddingProvider();
  console.log(`[RAG] Embeddings: ${message}${fallback ? ' (fallback)' : ''}`);

  const { homedir } = await import('node:os');
  const { join } = await import('node:path');
  const persistPath = process.env.OPTIMUS_RAG_STORE || join(homedir(), '.optimus', 'rag.json');

  const rag = createRagEngine({ embeddingProvider: provider, persistPath });
  const loaded = await rag.load();
  if (loaded.loaded) console.log(`[RAG] Loaded ${loaded.documents} documents / ${loaded.chunks} chunks from ${persistPath}`);

  const ragTools = createRagMcpTools(rag);
  for (const tool of ragTools) {
    mcpServer.registerTool({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
      handler: tool.handler,
    });
  }
  console.log(`[RAG] Registered ${ragTools.length} knowledge-base MCP tools`);

  // Persist on a slow cadence so we don't block ingestion.
  const interval = setInterval(() => { rag.save().catch(() => { /* ignore */ }); }, 300000);

  return { embeddings: provider, rag, interval };
}

/**
 * Set up the sandboxed local agent toolkit and register every tool on the
 * shared MCP server so agents / REST callers can invoke them.
 */
function setupLocalTools(mcpServer: MCPServer): { tools: LocalTool[]; toolkit: LocalToolkit } {
  const toolkit = createLocalToolkit();
  const tools = toolkit.listTools();
  for (const tool of tools) {
    mcpServer.registerTool({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
      handler: tool.handler,
    });
  }
  const shell = process.env.OPTIMUS_TOOLS_SHELL === 'true' ? 'shell on' : 'shell off';
  console.log(`[Tools] Registered ${tools.length} local tools (workspace: ${toolkit.workspaceRoot}, ${shell})`);
  return { tools, toolkit };
}

/**
 * Pick a sensible default agent model: an explicit override wins, otherwise the
 * first configured provider in preference order. Returns a provider-qualified
 * model id so the router can resolve it without a global alias.
 */
function pickDefaultAgentModel(router: ModelRouter): string {
  if (process.env.OPTIMUS_AGENT_MODEL) return process.env.OPTIMUS_AGENT_MODEL;
  const configured = new Set(router.listConfiguredProviders());
  const preference: Array<[string, string]> = [
    ['openai', 'gpt-4o-mini'],
    ['anthropic', 'claude-3-5-haiku-20241022'],
    ['deepseek', 'deepseek-chat'],
    ['gemini', 'gemini-2.0-flash'],
    ['groq', 'llama-3.3-70b-versatile'],
    ['mistral', 'mistral-large-latest'],
    ['xai', 'grok-2-latest'],
    ['ollama', 'llama3'],
  ];
  for (const [provider, model] of preference) {
    if (configured.has(provider)) return `${provider}/${model}`;
  }
  return 'openai/gpt-4o-mini';
}

/**
 * Build the Optimus 3.0 agent runtime: a function-calling loop over every MCP
 * tool (local fs/shell, RAG, external servers), specialised subagents, the
 * self-improving skill registry, and the cron/interval job scheduler.
 */
async function setupAgentRuntime(params: {
  providerExecutor: ProviderExecutor;
  modelRouter: ModelRouter;
  mcpServer: MCPServer;
  rag: RagEngine;
  swarmHub?: SwarmHub;
  /** Response cache used to skip repeated deterministic model turns. */
  cache?: ResponseCache;
  /** Append-only session log the loop writes durable conversation facts to. */
  sessionLog?: SessionLog;
  /** Capability-seam registry; `llm` and `tools` are resolved from it. */
  serviceRegistry: ServiceRegistry;
}): Promise<{
  agentLoop: AgentLoop;
  subagents: SubagentManager;
  agentSkills: AgentSkillRegistry;
  scheduler: JobScheduler;
  memoryFiles: MemoryFiles;
  estop: EmergencyStop;
  approval: ApprovalGate;
  spill: ToolOutputSpill;
  tokenMeter: TokenMeter;
  contextBudget: ContextBudget;
}> {
  const { providerExecutor, modelRouter, mcpServer, rag } = params;

  const agentSkills = new AgentSkillRegistry();
  await agentSkills.load();

  // Persistent MEMORY.md / USER.md, loaded into every agent prompt.
  const memoryFiles = new MemoryFiles();
  await memoryFiles.loadFromDisk();

  const defaultModel = pickDefaultAgentModel(modelRouter);
  // Consume the seams: resolve the active `llm` and `tools` providers rather
  // than importing concrete implementations. Fall back to the passed-in
  // executor / MCP server when no provider has been registered.
  const resolvedLlm = await params.serviceRegistry.tryResolve<LlmService>(LLM_SEAM);
  const toolsSource = await params.serviceRegistry.tryResolve<ToolsService>(TOOLS_SEAM);
  const tools = toolsSource ? createAgentToolProvider(toolsSource) : createAgentToolProvider(mcpServer);

  // Safety & durability layer: a shared kill switch, an approval gate, and a
  // spill store that bounds oversized tool observations.
  const estop = createEmergencyStop();
  const strictApproval = (process.env.OPTIMUS_APPROVAL_MODE || 'permissive').toLowerCase() === 'strict';
  const approval = createApprovalGate({ rules: strictApproval ? DANGEROUS_TOOL_RULES : [] });
  const spill = createToolOutputSpill();

  // Context economy: a cross-run token meter and a bounded reference block.
  // The block is assembled once per run and kept byte-stable so prompt caching
  // holds (see `docs/sweep-integration-plan.md` non-negotiables).
  const tokenMeter = new TokenMeter(Number(process.env.OPTIMUS_TOKEN_BUDGET) || undefined);
  const contextBudget = new ContextBudget({ maxTokens: Number(process.env.OPTIMUS_CONTEXT_BUDGET) || 4000 });
  contextBudget.pin('Runtime', `Model: ${defaultModel}\nWorkspace: ${process.env.OPTIMUS_WORKSPACE || process.cwd()}`);

  // Response caching: deterministic turns (temperature 0) are served from cache.
  const baseExecutor = (resolvedLlm ?? providerExecutor) as unknown as AgentLLMExecutor;
  const executor = params.cache ? withResponseCache(baseExecutor, params.cache) : baseExecutor;
  const agentLoop = createAgentLoop(executor, {
    model: defaultModel,
    tools,
    tokenMeter,
    contextBudget,
    maxSteps: Number(process.env.OPTIMUS_AGENT_MAX_STEPS) || 8,
    // Deterministic by default so identical model turns are cache-servable.
    temperature: Number(process.env.OPTIMUS_AGENT_TEMPERATURE ?? 0),
    memory: memoryFiles,
    skills: () => agentSkills.list().map((s) => ({ name: s.name, description: s.description, tools: s.tools })),
    estop,
    approval,
    spill,
    ...(params.sessionLog ? { sessionLog: params.sessionLog } : {}),
  });
  const subagents = new SubagentManager(agentLoop, { defaultModel });

  const { homedir } = await import('node:os');
  const { join } = await import('node:path');
  const jobsPath = process.env.OPTIMUS_JOBS || join(homedir(), '.optimus', 'jobs.json');

  const scheduler = new JobScheduler({
    storePath: jobsPath,
    tickIntervalMs: Number(process.env.OPTIMUS_SCHEDULER_TICK_MS) || 30_000,
    runner: async (job) => {
      let context: string | undefined;
      try {
        const built = await rag.buildContext(job.prompt, 5);
        context = built.context || undefined;
      } catch { context = undefined; }
      const result = await agentLoop.run(job.prompt, {
        ...(job.model ? { model: job.model } : {}),
        ...(context ? { context } : {}),
      });
      return { output: result.output };
    },
  });
  const loadedJobs = await scheduler.load();
  scheduler.start();

  // Give the swarm real tool use: each dispatched task runs through the agent
  // loop with a role-aware system prompt instead of a single bare completion.
  const fanOut = (params.swarmHub?.getFanOutDispatcher?.()) ?? undefined;
  fanOut?.setAgentRunnerFactory((task) => {
    const role = (task as { type?: string }).type ?? 'worker';
    return {
      run: (input, overrides) => agentLoop.run(input, {
        systemPrompt: `You are the ${role} agent in the Optimus swarm, executing task ${(task as { id?: string }).id ?? ''}. Work the task to completion and report the concrete result.`,
        ...(task as { model?: string }).model ? { model: (task as { model?: string }).model } : {},
        maxSteps: 4,
        ...(overrides as object ?? {}),
      }),
    };
  });

  console.log(
    `[Agent] Model ${defaultModel} · ${tools.listTools().length} tools · ` +
    `${agentSkills.list().length} skills · ${loadedJobs} scheduled jobs · swarm tool-use ${fanOut ? 'on' : 'off'}`
  );

  return { agentLoop, subagents, agentSkills, scheduler, memoryFiles, estop, approval, spill, tokenMeter, contextBudget };
}

/**
 * Set up the external MCP client manager, load persisted server configs, and
 * connect to each enabled server in the background.
 */
async function setupExternalMcp(mcpServer: MCPServer): Promise<ExternalMCPManager> {
  const { homedir } = await import('node:os');
  const { join } = await import('node:path');
  const persistPath = process.env.OPTIMUS_MCP_SERVERS || join(homedir(), '.optimus', 'mcp-servers.json');
  const manager = createExternalMCPManager({ server: mcpServer, persistPath });

  manager.load().then(() => {
    const servers = manager.listServers();
    if (servers.length > 0) {
      console.log(`[MCP] External servers: ${servers.map((s) => `${s.id}(${s.connected ? s.toolCount + ' tools' : 'offline'})`).join(', ')}`);
    }
  }).catch(() => { /* non-fatal */ });

  return manager;
}

/**
 * Create the microphone stream handler.
 */
function setupMicrophone(): MicrophoneStream {
  return createMicrophoneStream({
    sampleRate: 16000,
    format: 'pcm_s16le',
    channels: 1,
    maxDurationMs: 60000,
    emitEvents: true,
  });
}

// =============================================================================
// Initialization Orchestrator
// =============================================================================

/**
 * Initialize all orchestrator services and return the API context.
 * Must be called before handling requests.
 *
 * Composition of the helper functions above, called in dependency order:
 *   1. SwarmHub     → 2. Skills → 3. Services → 4. Persistence
 *   → 5. Agent      → 6. Context7 + SecondBrain → 7. MCP WebSocket
 *   → 8. Attachments + Microphone
 */
export async function initializeApiContext(): Promise<ApiContext> {
  if (context) return context;

  // ── 1. Swarm Hub (agent registry + task orchestrator) ──────────────
  const swarm = createSwarmHub();
  await swarm.initialize();

  // ── 2. Skills (disk + programmatic registrations) ──────────────────
  await setupSkills(swarm.getSkillRegistry());

  // ── 3. Core Services ──────────────────────────────────────────────
  const services: Services = setupServices();

  // The SwarmHub builds its own ModelRouter, which never reads env — so every
  // swarm dispatch would authenticate with a blank key. Adopt the configured
  // router/executor before anything dispatches through the hub.
  swarm.setProviderExecutor(services.providerExecutor, services.modelRouter);

  // ── 4. Persistence (second brain persistence manager) ─────────────
  const persistence = await setupPersistence(services.pipeline, services.cost, services.tenants);

  // ── 5. Agent Design + Runtime ──────────────────────────────────────
  const { agentDesign, runtime } = setupAgent(services.providerExecutor);

  // ── 6. MCP Services (Context7 + Second Brain + RAG + external MCP) ──
  const mcpServer = swarm.getMCPServer()!;
  const context7Integration = setupContext7Integration(mcpServer);
  const clearPersistInterval = await setupSecondBrain(mcpServer);

  // MIMO 2.7: embeddings + persistent RAG knowledge base
  const { embeddings, rag, interval: ragInterval } = await setupRag(mcpServer);

  // Optimus 3.0: sandboxed local agent tools (registered on the MCP server)
  const { tools: localTools, toolkit: localToolkit } = setupLocalTools(mcpServer);

  // Capability seams: register the llm / fs / shell / tools providers. Consumers
  // (the agent runtime below) resolve these names instead of importing the
  // concrete ProviderExecutor / LocalToolkit / MCP server.
  const serviceRegistry = new ServiceRegistry();
  defineCoreSeams(serviceRegistry);
  registerCoreSeams(serviceRegistry, {
    llm: llmProvider(services.providerExecutor as unknown as LlmService, 'provider-executor'),
    fs: fsProvider(localToolkit, 'workspace-fs'),
    shell: shellProvider(localToolkit, 'workspace-shell'),
    tools: toolsProvider(createAgentToolProvider(mcpServer), 'mcp-tools'),
  });
  console.log(`[Seams] ${serviceRegistry.list().map((s) => `${s.name}(${s.active})`).join(' · ')}`);

  // MIMO 2.7: external MCP server connections (stdio / HTTP)
  const externalMcp = await setupExternalMcp(mcpServer);

  // Optimus 3.0: shared Redis driver (real Redis when available, in-memory shim otherwise).
  // Caching and rate limiting both route through this one connection so counters
  // and cached responses are shared across every API node.
  const redis = createRedisDriver();
  await redis.connect();
  console.log(`[Redis] Backend: ${redis.backend}`);

  // Optimus 3.0: response cache + distributed message bus
  const cache = new ResponseCache({ driver: redis });
  const semanticCache = new SemanticCache({ driver: redis });
  const nodeId = process.env.OPTIMUS_NODE_ID || `node-${process.pid}`;
  const bus = createMessageBus({ source: nodeId });
  await bus.connect();
  console.log(`[Bus] Transport: ${bus.transportName} (connected: ${bus.isConnected})`);

  // Bridge process-local events (agent/task/swarm activity) onto the bus so
  // other nodes observe them, and re-emit remote events locally.
  const eventBridge = createEventBusBridge(globalEventBus, bus, { nodeId });

  // Optimus 3.0: append-only session log (durable facts + projections + search).
  const sessionLog = createSessionLog();
  await sessionLog.initialize();
  const sessionToolCount = registerSessionTools(mcpServer, sessionLog);
  console.log(`[Sessions] Log at ${sessionLog.stats().dir} · ${sessionToolCount} session tools registered`);

  // Optimus 3.0: function-calling agent runtime (loop + subagents + skills + scheduler)
  const agentRuntime = await setupAgentRuntime({
    providerExecutor: services.providerExecutor,
    modelRouter: services.modelRouter,
    mcpServer,
    rag,
    swarmHub: swarm,
    cache,
    sessionLog,
    serviceRegistry,
  });

  // ── 7. MCP WebSocket Transport (event streaming + metrics) ────────
  const { mcpSkillBridge, mcpWebSocket, metricInterval, unsubscribers: busUnsubscribers } = setupMcpWebSocket(swarm, mcpServer);

  // ── 8. Remaining Services (attachments + audio) ───────────────────
  const attachmentHandler = setupAttachmentHandler();
  const microphone = setupMicrophone();

  // Phase D: credential pool (multi-key + cooldowns), sandbox backend detection,
  // and an optional browser-use provider.
  const credentialPool = createCredentialPoolFromEnv(services.modelRouter.listConfiguredProviders());
  const sandboxBackends = detectSandboxBackends();
  const browser = createBrowserProviderFromEnv();
  const durableRuns = createDurableAgentStore();
  await durableRuns.initialize();
  const gateways = createGatewaysFromEnv();
  console.log(`[Reach] keys: ${credentialPool.size} · sandbox: ${sandboxBackends.join(', ') || 'none'} · browser: ${browser?.name ?? 'off'} · gateways: ${gateways.list().join(', ') || 'none'} · resumed runs: ${durableRuns.interrupted().length}`);

  // Phase L: runtime diagnostics — live gauges modules can report in-process.
  const diagnostics = createDiagnosticsRegistry();
  diagnostics.registerQueue('scheduledJobs', () => agentRuntime.scheduler.list().filter((j) => j.enabled).length);
  diagnostics.registerQueue('interruptedRuns', () => durableRuns.interrupted().length);
  diagnostics.registerHandles('gatewayAdapters', () => gateways.list().length);

  // Wave 5: approval-gated self-modification. An `ask` rule means a mount (or a
  // plugin-storage write) fails closed unless a real approver answers — the agent
  // cannot silently rewrite itself or its durable plugin state.
  agentRuntime.approval.register({ tool: 'mount_extension', decision: 'ask', reason: 'Mounting an extension changes runtime capabilities' });
  agentRuntime.approval.register({ tool: 'plugin_storage_write', decision: 'ask', reason: 'Writing plugin storage mutates durable plugin state' });
  const extensions = createExtensionManager(agentRuntime.approval);
  const extensionCatalog = createExtensionCatalog({ diagnostics });

  const { homedir: osHomedir } = await import('node:os');
  const { join: pathJoin } = await import('node:path');
  const pluginStorageDir = process.env.OPTIMUS_PLUGIN_STORAGE_DIR ?? pathJoin(osHomedir(), '.optimus', 'plugins');
  const pluginStorageCache = new Map<string, PluginStorage>();
  const getPluginStorage = (pluginId: string): PluginStorage => {
    let store = pluginStorageCache.get(pluginId);
    if (!store) {
      store = createPluginStorage({
        pluginId,
        dir: pluginStorageDir,
        quotaBytes: Number(process.env.OPTIMUS_PLUGIN_STORAGE_QUOTA) || undefined,
      });
      pluginStorageCache.set(pluginId, store);
    }
    return store;
  };

  // T2: a per-session replay ledger fed by the runtime's per-turn usage sink, so
  // a conversation can be rebuilt and costed exactly. A sink failure never fails
  // a run (the runtime swallows it).
  const replayLedgers = new Map<string, ReplayLedger>();
  const getReplayLedger = (sessionId: string): ReplayLedger => {
    let ledger = replayLedgers.get(sessionId);
    if (!ledger) {
      ledger = createReplayLedger();
      replayLedgers.set(sessionId, ledger);
    }
    return ledger;
  };
  runtime.setUsageSink((usage) => {
    getReplayLedger(usage.sessionId ?? 'default').record({
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      totalTokens: usage.totalTokens,
      category: usage.model,
    });
  });
  // Workflows: durable definitions + a background runner that executes steps
  // with real work (actions run through the AgentRuntime).
  const workflows = createWorkflowStore(
    process.env.OPTIMUS_WORKFLOWS ?? pathJoin(osHomedir(), '.optimus', 'workflows.json')
  );
  const workflowRunner = createWorkflowRunner({
    runtime,
    gateways,
    resolveWorkflow: (id) => workflows.get(id),
  });

  const listReplayLedgers = () =>
    [...replayLedgers.entries()].map(([sessionId, ledger]) => ({
      sessionId,
      turns: ledger.turns(),
      promptTokens: ledger.promptTokens(),
      completionTokens: ledger.completionTokens(),
      totalTokens: ledger.totalTokens(),
      entries: ledger.rebuild(),
    }));

  // ── Assemble Context ───────────────────────────────────────────────
  context = {
    swarm,
    ...services,
    persistence,
    eventBus: globalEventBus,
    attachmentHandler,
    microphone,
    agentDesign,
    runtime,
    mcpServer,
    mcpSkillBridge,
    mcpWebSocket,
    context7Integration,
    embeddings,
    rag,
    externalMcp,
    localTools,
    ...agentRuntime,
    cache,
    semanticCache,
    bus,
    redis,
    eventBridge,
    sessionLog,
    serviceRegistry,
    credentialPool,
    sandboxBackends,
    durableRuns,
    gateways,
    diagnostics,
    extensions,
    extensionCatalog,
    getPluginStorage,
    getReplayLedger,
    listReplayLedgers,
    workflows,
    workflowRunner,
    ...(browser ? { browser } : {}),
  };

  // Store cleanup functions for graceful shutdown
  cleanupFns = [
    async () => { clearPersistInterval(); },
    async () => { clearInterval(metricInterval); },
    async () => { for (const unsubscribe of busUnsubscribers) unsubscribe(); },
    async () => { clearInterval(ragInterval); },
    async () => { await rag.save().catch(() => { /* ignore */ }); },
    async () => { await externalMcp.closeAll(); },
    async () => { await mcpWebSocket.stop(); },
    async () => { persistence.stopAutoSave(); },
    async () => { await swarm.stop().catch(() => { /* ignore */ }); },
    async () => { agentRuntime.scheduler.stop(); },
    async () => { await agentRuntime.scheduler.save().catch(() => { /* ignore */ }); },
    async () => { await agentRuntime.agentSkills.save().catch(() => { /* ignore */ }); },
    async () => { await durableRuns.flush().catch(() => { /* ignore */ }); },
    async () => { eventBridge.stop(); },
    async () => { await bus.close().catch(() => { /* ignore */ }); },
    async () => { await redis.disconnect().catch(() => { /* ignore */ }); },
  ];

  return context;
}

// =============================================================================
// Context Accessors
// =============================================================================

/**
 * Get the initialized API context. Throws if not initialized.
 */
export function getApiContext(): ApiContext {
  if (!context) {
    throw new Error('API context not initialized. Call initializeApiContext() first.');
  }
  return context;
}

/**
 * Reset the API context (for testing or cleanup).
 */
export async function resetApiContext(): Promise<void> {
  for (const fn of cleanupFns) {
    try { await fn(); } catch { /* ignore cleanup errors */ }
  }
  cleanupFns = [];
  context = null;
}

// =============================================================================
// SSE Formatting
// =============================================================================

export function formatSSE(event: string, data: unknown, id?: string): string {
  const lines = [
    `event: ${event}`,
    `data: ${JSON.stringify(data)}`,
  ];
  if (id) lines.push(`id: ${id}`);
  lines.push('', '');
  return lines.join('\n');
}

// =============================================================================
// Event Type Mapping
// =============================================================================

function mapEventType(type: string): 'agent:status' | 'agent:task' | 'agent:error' | 'swarm:progress' | 'swarm:phase' | 'task:progress' | 'system:metric' {
  if (type.startsWith('agent:status')) return 'agent:status';
  if (type.startsWith('agent:spawned') || type.startsWith('agent:task')) return 'agent:task';
  if (type.startsWith('agent:') && (type.includes('error') || type.includes('fail'))) return 'agent:error';
  if (type.startsWith('swarm:phase')) return 'swarm:phase';
  if (type.startsWith('swarm:milestone') || type.startsWith('swarm:progress')) return 'swarm:progress';
  if (type.startsWith('task:')) return 'task:progress';
  if (type.startsWith('system:')) return 'system:metric';
  return 'system:metric';
}
