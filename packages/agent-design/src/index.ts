// =============================================================================
// @optimus/agent-design — MIMO Agent Design Package
//
// Formal specification, runtime, and export format for a modular,
// versioned, portable AI Agent Operating System.
//
// Usage:
//   import { createAgent, AgentRuntime, exportToJSON } from '@optimus/agent-design';
//
//   const agent = createAgent({
//     name: 'my-agent',
//     version: '1.0.0',
//     author: 'me',
//     description: 'My custom AI agent',
//     role: 'Assistant',
//     languages: ['en'],
//     capabilities: ['coding', 'research'],
//     createdAt: new Date().toISOString(),
//     supportedModels: ['claude-sonnet-4-20250514'],
//   })
//     .withSystemPrompt(systemPrompt)
//     .withModelRouter(modelRouterConfig)
//     .addSkills([...])
//     .build();
//
//   const runtime = new AgentRuntime(agent);
//   const response = await runtime.execute({ message: 'Hello!' });
// =============================================================================

// ─── Types ──────────────────────────────────────────────────────────────────
export type {
  // Identity
  AgentIdentity,
  // Personality
  AgentPersonality,
  // System Prompt
  VersionedSystemPrompt,
  // Knowledge
  KnowledgeSource,
  KnowledgeBase,
  // Memory
  MemoryConfig,
  MemoryEntry,
  // Skills
  SkillDefinition,
  // Tools
  ToolDefinition,
  ToolPermission,
  ToolValidation,
  ToolCallResult,
  // Workflows
  WorkflowDefinition,
  WorkflowStep,
  // Planner
  PlannerConfig,
  Plan,
  PlannedTask,
  // Reflection
  ReflectionResult,
  ReflectionConfig,
  // Permissions
  PermissionMatrix,
  PermissionRule,
  // Model Router
  ModelRouterConfig,
  ModelAssignment,
  // Configuration
  AgentConfiguration,
  // Plugins
  PluginDefinition,
  // APIs
  ApiEndpoint,
  // Observability
  ObservabilityConfig,
  ObservabilityLog,
  AgentMetrics,
  // Manifest
  AgentManifest,
  // Runtime State
  RuntimeState,
  // Complete Spec
  AgentSpec,
  LockedAgentSpec,
  // LLM Executor (for runtime integration)
  LLMRequest,
  LLMResponse,
  LLMExecutor,
} from './types.js';

// ─── Runtime Types ───────────────────────────────────────────────────────────
export type {
  RuntimeRequest,
  RuntimeResponse,
  ExecutionTrace,
  UsageRecord,
  UsageSink,
  RuntimeOptions,
} from './runtime.js';

// ─── Defaults ───────────────────────────────────────────────────────────────
export {
  DEFAULT_PERSONALITY,
  DEFAULT_CONFIGURATION,
  DEFAULT_PERMISSIONS,
  DEFAULT_API_ENDPOINTS,
} from './types.js';

// ─── Agent Builder & Design ─────────────────────────────────────────────────
export {
  AgentDesignBuilder,
  AgentDesign,
  createAgent,
  loadAgent,
} from './agent.js';

// ─── Runtime ────────────────────────────────────────────────────────────────
export {
  AgentRuntime,
  createRuntime,
} from './runtime.js';

// ─── Export / Import ────────────────────────────────────────────────────────
export type {
  AIOPackage,
} from './export.js';

export {
  exportToPackage,
  exportToJSON,
  exportToFile,
  exportToAgentJSON,
  importFromPackage,
  importFromFile,
  importFromAgentJSON,
  validateSpec,
  describePackage,
} from './export.js';
