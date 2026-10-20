// =============================================================================
// MIMO Agent Design — Agent Class
//
// The Agent is the top-level composition root. It holds all 18 components,
// manages their lifecycle, validates version compatibility, and provides
// serialization for import/export.
// =============================================================================

import type {
  AgentIdentity,
  AgentPersonality,
  VersionedSystemPrompt,
  KnowledgeBase,
  MemoryConfig,
  SkillDefinition,
  ToolDefinition,
  WorkflowDefinition,
  PlannerConfig,
  ReflectionConfig,
  PermissionMatrix,
  ModelRouterConfig,
  AgentConfiguration,
  PluginDefinition,
  ApiEndpoint,
  ObservabilityConfig,
  AgentSpec,
  LockedAgentSpec,
  AgentManifest,
  RuntimeState,
} from './types.js';
import type { DeepPartial } from '@optimus/core';

// =============================================================================
// Agent Builder — Fluent API for constructing agents
// =============================================================================

export class AgentDesignBuilder {
  private identity!: AgentIdentity;
  private personality = DEFAULT_PERSONALITY;
  private systemPrompt!: VersionedSystemPrompt;
  private knowledge: KnowledgeBase = { sources: [], defaultConfig: { topK: 5, minScore: 0.7, includeMetadata: true } };
  private memory: MemoryConfig = {
    shortTerm: { enabled: true, maxMessages: 50, ttlMs: 3600000 },
    working: { enabled: true, maxConcurrentTasks: 5, persistFields: ['currentTask'] },
    longTerm: { enabled: true, storage: 'json-file', maxEntries: 10000, autoIndex: true },
    episodic: { enabled: true, maxEpisodes: 1000, storeFullTraces: false },
  };
  private skills: SkillDefinition[] = [];
  private tools: ToolDefinition[] = [];
  private workflows: WorkflowDefinition[] = [];
  private planner: PlannerConfig = { maxDepth: 5, maxParallel: 3, dynamicReplanning: true, algorithm: 'topological-sort' };
  private reflection: ReflectionConfig = { maxRetries: 3, allowStrategyChange: true, minConfidence: 0.8, storeTraces: true };
  private permissions = DEFAULT_PERMISSIONS;
  private modelRouter!: ModelRouterConfig;
  private configuration = DEFAULT_CONFIGURATION;
  private plugins: PluginDefinition[] = [];
  private apis: ApiEndpoint[] = [];
  private observability: ObservabilityConfig = {
    logLevel: 'info',
    logCategories: { prompts: true, toolCalls: true, memoryAccess: false, latency: true, cost: true, errors: true, retries: true, reasoning: false, performance: false },
    storage: 'console',
    samplingRate: 1.0,
    metricsExport: false,
  };

  constructor(identity: AgentIdentity) {
    this.identity = identity;
  }

  withPersonality(personality: DeepPartial<AgentPersonality>): this {
    this.personality = { ...this.personality, ...personality } as AgentPersonality;
    return this;
  }

  withSystemPrompt(prompt: VersionedSystemPrompt): this {
    this.systemPrompt = prompt;
    return this;
  }

  withKnowledge(knowledge: DeepPartial<KnowledgeBase>): this {
    this.knowledge = { ...this.knowledge, ...knowledge } as KnowledgeBase;
    return this;
  }

  withMemory(memory: DeepPartial<MemoryConfig>): this {
    this.memory = { ...this.memory, ...memory } as MemoryConfig;
    return this;
  }

  addSkill(skill: SkillDefinition): this {
    this.skills.push(skill);
    return this;
  }

  addSkills(skills: SkillDefinition[]): this {
    this.skills.push(...skills);
    return this;
  }

  addTool(tool: ToolDefinition): this {
    this.tools.push(tool);
    return this;
  }

  addTools(tools: ToolDefinition[]): this {
    this.tools.push(...tools);
    return this;
  }

  addWorkflow(workflow: WorkflowDefinition): this {
    this.workflows.push(workflow);
    return this;
  }

  withPlanner(planner: DeepPartial<PlannerConfig>): this {
    this.planner = { ...this.planner, ...planner } as PlannerConfig;
    return this;
  }

  withReflection(reflection: DeepPartial<ReflectionConfig>): this {
    this.reflection = { ...this.reflection, ...reflection } as ReflectionConfig;
    return this;
  }

  withPermissions(permissions: DeepPartial<PermissionMatrix>): this {
    this.permissions = { ...this.permissions, ...permissions } as PermissionMatrix;
    return this;
  }

  withModelRouter(router: ModelRouterConfig): this {
    this.modelRouter = router;
    return this;
  }

  withConfiguration(config: DeepPartial<AgentConfiguration>): this {
    this.configuration = { ...this.configuration, ...config } as AgentConfiguration;
    return this;
  }

  addPlugin(plugin: PluginDefinition): this {
    this.plugins.push(plugin);
    return this;
  }

  withApis(apis: ApiEndpoint[]): this {
    this.apis = apis;
    return this;
  }

  withObservability(observability: DeepPartial<ObservabilityConfig>): this {
    this.observability = { ...this.observability, ...observability } as ObservabilityConfig;
    return this;
  }

  /**
   * Build the Agent and validate all required components.
   */
  build(): AgentDesign {
    if (!this.identity) throw new Error('AgentDesign: identity is required');
    if (!this.systemPrompt) throw new Error('AgentDesign: systemPrompt is required');
    if (!this.modelRouter) throw new Error('AgentDesign: modelRouter is required');

    // Validate required nested fields (inlined to avoid circular dep with export.ts)
    if (!this.identity.name) throw new Error('AgentDesign: identity.name is required');
    if (!this.identity.version) throw new Error('AgentDesign: identity.version is required');
    if (!this.systemPrompt.template) throw new Error('AgentDesign: systemPrompt.template is required');
    if (!Array.isArray(this.skills)) throw new Error('AgentDesign: skills must be an array');
    if (!Array.isArray(this.tools)) throw new Error('AgentDesign: tools must be an array');

    return new AgentDesign({
      identity: this.identity,
      personality: this.personality,
      systemPrompt: this.systemPrompt,
      knowledge: this.knowledge,
      memory: this.memory,
      skills: this.skills,
      tools: this.tools,
      workflows: this.workflows,
      planner: this.planner,
      reflection: this.reflection,
      permissions: this.permissions,
      modelRouter: this.modelRouter,
      configuration: this.configuration,
      plugins: this.plugins,
      apis: this.apis,
      observability: this.observability,
    });
  }
}

// =============================================================================
// Agent Design — Core Class
// =============================================================================

export class AgentDesign {
  /** Immutable identity — set once, never changes */
  readonly identity: AgentIdentity;
  /** Swappable personality module */
  personality: AgentPersonality;
  /** Versioned system prompt */
  systemPrompt: VersionedSystemPrompt;
  /** External knowledge sources (RAG) */
  knowledge: KnowledgeBase;
  /** Multi-tier memory configuration */
  memory: MemoryConfig;
  /** Registered skills */
  skills: Map<string, SkillDefinition>;
  /** Registered tools */
  tools: Map<string, ToolDefinition>;
  /** Registered workflows */
  workflows: Map<string, WorkflowDefinition>;
  /** Planning pipeline config */
  planner: PlannerConfig;
  /** Reflection loop config */
  reflection: ReflectionConfig;
  /** Permission matrix */
  permissions: PermissionMatrix;
  /** Model router config */
  modelRouter: ModelRouterConfig;
  /** Central configuration */
  configuration: AgentConfiguration;
  /** Installed plugins */
  plugins: Map<string, PluginDefinition>;
  /** Exposed API endpoints */
  apis: Map<string, ApiEndpoint>;
  /** Observability configuration */
  observability: ObservabilityConfig;
  /** Runtime state */
  runtime: RuntimeState;

  constructor(spec: Omit<AgentSpec, 'manifest' | 'apis'> & { apis?: ApiEndpoint[] }) {
    this.identity = spec.identity;
    this.personality = spec.personality;
    this.systemPrompt = spec.systemPrompt;
    this.knowledge = spec.knowledge;
    this.memory = spec.memory;
    this.skills = new Map(spec.skills.map(s => [s.name, s]));
    this.tools = new Map(spec.tools.map(t => [t.name, t]));
    this.workflows = new Map(spec.workflows.map(w => [w.name, w]));
    this.planner = spec.planner;
    this.reflection = spec.reflection;
    this.permissions = spec.permissions;
    this.modelRouter = spec.modelRouter;
    this.configuration = spec.configuration;
    this.plugins = new Map(spec.plugins.map(p => [p.name, p]));
    this.apis = new Map((spec.apis || []).map(a => [a.path, a]));
    this.observability = spec.observability;
    this.runtime = {
      initialized: false,
      running: false,
      sessionId: '',
      startedAt: 0,
      currentTask: null,
      taskQueue: [],
      activeToolCalls: 0,
      errorCount: 0,
    };
  }

  /** Unique identifier combining name and version */
  get id(): string {
    return `${this.identity.name}@${this.identity.version}`;
  }

  /** Build the manifest for export */
  generateManifest(): AgentManifest {
    const content = this.toSpec();
    const hash = this.computeHash(JSON.stringify(content));

    return {
      formatVersion: '1.0.0',
      identity: this.identity,
      components: {
        identity: this.identity.version,
        personality: this.personality.version,
        systemPrompt: this.systemPrompt.version,
        knowledge: this.knowledge.sources.length,
        memory: '1.0.0',
        skills: Array.from(this.skills.keys()),
        tools: Array.from(this.tools.keys()),
        workflows: Array.from(this.workflows.keys()),
        planner: '1.0.0',
        reflection: '1.0.0',
        permissions: this.permissions.version,
        modelRouter: '1.0.0',
        configuration: this.configuration.version,
        plugins: Array.from(this.plugins.keys()),
        apis: Array.from(this.apis.keys()),
        observability: '1.0.0',
      },
      dependencies: [],
      runtime: {
        node: '>=20.0.0',
        memory: '512MB',
        storage: '1GB',
      },
      integrityHash: hash,
      changelog: [],
    };
  }

  /** Export to AgentSpec (serializable) */
  toSpec(): LockedAgentSpec {
    return {
      manifest: this.generateManifest(),
      identity: this.identity,
      personality: this.personality,
      systemPrompt: this.systemPrompt,
      knowledge: this.knowledge,
      memory: this.memory,
      skills: Array.from(this.skills.values()),
      tools: Array.from(this.tools.values()),
      workflows: Array.from(this.workflows.values()),
      planner: this.planner,
      reflection: this.reflection,
      permissions: this.permissions,
      modelRouter: this.modelRouter,
      configuration: this.configuration,
      plugins: Array.from(this.plugins.values()),
      apis: Array.from(this.apis.values()),
      observability: this.observability,
    };
  }

  /** Validate component dependencies */
  validate(): string[] {
    const warnings: string[] = [];

    // Check skill dependencies
    for (const [name, skill] of this.skills) {
      for (const dep of skill.dependencies) {
        if (!this.skills.has(dep)) {
          warnings.push(`Skill "${name}" depends on missing skill "${dep}"`);
        }
      }
      for (const tool of skill.requiredTools) {
        if (!this.tools.has(tool)) {
          warnings.push(`Skill "${name}" requires missing tool "${tool}"`);
        }
      }
    }

    // Check workflow dependencies
    for (const [name, workflow] of this.workflows) {
      for (const skill of workflow.requiredSkills) {
        if (!this.skills.has(skill)) {
          warnings.push(`Workflow "${name}" requires missing skill "${skill}"`);
        }
      }
    }

    // Check plugin dependencies
    for (const [name, plugin] of this.plugins) {
      for (const dep of plugin.dependencies) {
        if (!this.plugins.has(dep)) {
          warnings.push(`Plugin "${name}" depends on missing plugin "${dep}"`);
        }
      }
    }

    return warnings;
  }

  /** Swap personality module at runtime */
  setPersonality(personality: AgentPersonality): void {
    this.personality = personality;
  }

  /** Update system prompt to new version */
  setSystemPrompt(prompt: VersionedSystemPrompt): void {
    this.systemPrompt = prompt;
  }

  /** Add a plugin at runtime */
  installPlugin(plugin: PluginDefinition): string[] {
    const warnings: string[] = [];
    for (const dep of plugin.dependencies) {
      if (!this.plugins.has(dep)) {
        warnings.push(`Plugin "${plugin.name}" depends on missing plugin "${dep}"`);
      }
    }
    this.plugins.set(plugin.name, plugin);
    for (const tool of plugin.tools) this.tools.set(tool.name, tool);
    for (const skill of plugin.skills) this.skills.set(skill.name, skill);
    return warnings;
  }

  /** Remove a plugin and its contributed tools/skills */
  uninstallPlugin(name: string): boolean {
    const plugin = this.plugins.get(name);
    if (!plugin) return false;
    for (const tool of plugin.tools) this.tools.delete(tool.name);
    for (const skill of plugin.skills) this.skills.delete(skill.name);
    return this.plugins.delete(name);
  }

  /** Create a JSON-serializable representation for export */
  toJSON(): AgentSpec {
    return this.toSpec();
  }

  /** Load from a parsed JSON object */
  static fromJSON(data: AgentSpec): AgentDesign {
    return new AgentDesign(data);
  }

  /** Compute a simple integrity hash */
  private computeHash(content: string): string {
    let hash = 0;
    for (let i = 0; i < content.length; i++) {
      const char = content.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash |= 0;
    }
    return Math.abs(hash).toString(16).padStart(8, '0');
  }
}

// =============================================================================
// Factory
// =============================================================================

import { DEFAULT_PERSONALITY, DEFAULT_CONFIGURATION, DEFAULT_PERMISSIONS } from './types.js';

/**
 * Create a new AgentDesign with a fluent builder API.
 */
export function createAgent(identity: AgentIdentity): AgentDesignBuilder {
  return new AgentDesignBuilder(identity);
}

/**
 * Load an AgentDesign from an AgentSpec (e.g., from a .aio file).
 */
export function loadAgent(spec: AgentSpec): AgentDesign {
  return AgentDesign.fromJSON(spec);
}
