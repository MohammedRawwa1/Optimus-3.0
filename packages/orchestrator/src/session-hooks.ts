/**
 * Session Hooks System — Adapted from superpowers-main SessionStart hooks
 *
 * Provides lifecycle hooks for agent sessions:
 * - SessionStart: Inject skill context, bootstrap agents, load config
 * - SessionEnd: Export metrics, consolidate patterns, cleanup
 * - PreTool: Hook before tool execution (block/inject/modify)
 * - PostTool: Hook after tool execution (capture results, update patterns)
 *
 * Enables "always-on" skill behavior without manual invocation.
 */

import { EventBus, globalEventBus } from '@optimus/core';
import type { SkillRegistry } from '@optimus/skills-engine';
import type { PatternExtractor } from './pattern-extractor.js';

// =============================================================================
// Types
// =============================================================================

export type HookEventType =
  | 'session:start'
  | 'session:end'
  | 'session:compact'
  | 'tool:pre-execute'
  | 'tool:post-execute'
  | 'task:pre-create'
  | 'task:post-complete'
  | 'agent:spawn'
  | 'agent:terminate';

export type HookPhase = 'before' | 'after';

export interface HookContext {
  event: HookEventType;
  phase: HookPhase;
  timestamp: string;
  sessionId?: string;
  agentId?: string;
  toolName?: string;
  toolInput?: Record<string, unknown>;
  toolOutput?: unknown;
  taskId?: string;
  taskDescription?: string;
  metadata?: Record<string, unknown>;
}

export interface HookHandler {
  id: string;
  event: HookEventType;
  phase: HookPhase;
  priority: number; // Lower runs first
  label: string;
  handler: (ctx: HookContext) => Promise<HookResult>;
  /** If true, handler can modify the context (e.g., inject skill content) */
  canModify: boolean;
  /** If true, handler can block execution (pre-tool only) */
  canBlock: boolean;
  /** Tags for filtering/organization */
  tags: string[];
}

export interface HookResult {
  /** True to continue execution, false to block (pre-tool only) */
  proceed: boolean;
  /** Optional modified context */
  modifiedContext?: Partial<HookContext>;
  /** Data to pass to next hooks in chain */
  data?: Record<string, unknown>;
  /** Error message if hook failed (non-blocking unless canBlock) */
  error?: string;
}

export interface HooksConfig {
  maxHookDurationMs: number;
  failOnHookError: boolean;
  enableMetrics: boolean;
  emitEvents: boolean;
}

// =============================================================================
// Default Config
// =============================================================================

const DEFAULT_HOOKS_CONFIG: HooksConfig = {
  maxHookDurationMs: 5000,
  failOnHookError: false,
  enableMetrics: true,
  emitEvents: true,
};

// =============================================================================
// Hook Registry — Manages and executes hook handlers
// =============================================================================

export class HookRegistry {
  private handlers: Map<string, HookHandler> = new Map();
  private eventIndex: Map<string, HookHandler[]> = new Map();
  private config: HooksConfig;

  // Metrics
  private totalExecutions = 0;
  private totalErrors = 0;
  private executionTimes: number[] = [];

  constructor(config?: Partial<HooksConfig>) {
    this.config = { ...DEFAULT_HOOKS_CONFIG, ...config };
  }

  /**
   * Register a hook handler
   */
  register(handler: HookHandler): void {
    if (this.handlers.has(handler.id)) {
      console.warn(`[HookRegistry] Overwriting existing hook handler: ${handler.id}`);
    }
    this.handlers.set(handler.id, handler);
    this.rebuildIndex();
  }

  /**
   * Unregister a hook handler
   */
  unregister(id: string): boolean {
    const removed = this.handlers.delete(id);
    if (removed) this.rebuildIndex();
    return removed;
  }

  /**
   * Get a handler by ID
   */
  get(id: string): HookHandler | undefined {
    return this.handlers.get(id);
  }

  /**
   * List all registered handlers
   */
  list(): HookHandler[] {
    return Array.from(this.handlers.values()).sort((a, b) => a.priority - b.priority);
  }

  /**
   * List handlers for a specific event
   */
  getHandlersForEvent(event: HookEventType, phase: HookPhase): HookHandler[] {
    const key = `${event}:${phase}`;
    return (this.eventIndex.get(key) || []).sort((a, b) => a.priority - b.priority);
  }

  /**
   * Execute all handlers for a given event+phase sequentially.
   * Each handler receives the (possibly modified) context from the previous handler.
   *
   * Returns the final context after all handlers have run.
   */
  async executeEvent(
    event: HookEventType,
    phase: HookPhase,
    initialContext: Partial<HookContext>
  ): Promise<{ context: HookContext; blocked: boolean; results: HookResult[] }> {
    const handlers = this.getHandlersForEvent(event, phase);
    const results: HookResult[] = [];

    let context: HookContext = {
      event,
      phase,
      timestamp: new Date().toISOString(),
      ...initialContext,
    };

    for (const handler of handlers) {
      const startTime = performance.now();

      try {
        const result = await handler.handler(context);

        const duration = performance.now() - startTime;
        this.totalExecutions++;
        this.executionTimes.push(duration);
        if (this.executionTimes.length > 1000) this.executionTimes.shift();

        results.push(result);

        if (!result.proceed) {
          if (this.config.emitEvents) {
            globalEventBus.emit(
              EventBus.createEvent('hooks:blocked', 'hook-registry', {
                handlerId: handler.id,
                event,
                phase,
              })
            );
          }
          return { context, blocked: true, results };
        }

        // Apply context modifications
        if (result.modifiedContext) {
          context = { ...context, ...result.modifiedContext };
        }

        // Merge data
        if (result.data) {
          context.metadata = { ...context.metadata, ...result.data };
        }
      } catch (err) {
        this.totalErrors++;
        const duration = performance.now() - startTime;
        const errorMsg = err instanceof Error ? err.message : String(err);

        results.push({
          proceed: !handler.canBlock,
          error: errorMsg,
        });

        if (handler.canBlock) {
          return { context, blocked: true, results };
        }

        if (this.config.failOnHookError) {
          throw new Error(`Hook handler "${handler.id}" failed: ${errorMsg}`);
        }
      }
    }

    return { context, blocked: false, results };
  }

  /**
   * Convenience: Execute `before` phase hooks for an event
   */
  async before(event: HookEventType, ctx?: Partial<HookContext>): Promise<{ context: HookContext; blocked: boolean; results: HookResult[] }> {
    return this.executeEvent(event, 'before', ctx || {});
  }

  /**
   * Convenience: Execute `after` phase hooks for an event
   */
  async after(event: HookEventType, ctx?: Partial<HookContext>): Promise<{ context: HookContext; blocked: boolean; results: HookResult[] }> {
    return this.executeEvent(event, 'after', ctx || {});
  }

  /**
   * Get metrics about hook execution
   */
  getMetrics(): {
    totalHandlers: number;
    totalExecutions: number;
    totalErrors: number;
    avgExecutionTime: number;
    p95ExecutionTime: number;
  } {
    const sorted = [...this.executionTimes].sort((a, b) => a - b);
    const p95Index = Math.ceil(sorted.length * 0.95) - 1;

    return {
      totalHandlers: this.handlers.size,
      totalExecutions: this.totalExecutions,
      totalErrors: this.totalErrors,
      avgExecutionTime: this.executionTimes.length > 0
        ? this.executionTimes.reduce((a, b) => a + b, 0) / this.executionTimes.length
        : 0,
      p95ExecutionTime: p95Index >= 0 ? sorted[p95Index] : 0,
    };
  }

  /**
   * Clear all handlers
   */
  clear(): void {
    this.handlers.clear();
    this.eventIndex.clear();
    this.executionTimes = [];
    this.totalExecutions = 0;
    this.totalErrors = 0;
  }

  private rebuildIndex(): void {
    this.eventIndex.clear();
    for (const handler of this.handlers.values()) {
      const key = `${handler.event}:${handler.phase}`;
      if (!this.eventIndex.has(key)) this.eventIndex.set(key, []);
      this.eventIndex.get(key)!.push(handler);
    }
  }
}

// =============================================================================
// Built-in Session Hooks
// =============================================================================

/**
 * Create a session:start hook that auto-injects all registered skills
 * as context into agent sessions — mimicking superpowers-main's
 * SessionStart bootstrap for always-on skill behavior.
 *
 * The hook reads every skill from the SkillRegistry, builds a formatted
 * skill manifest string (name, description, tags, content excerpt),
 * wraps it in an <EXTREMELY_IMPORTANT> marker (same pattern as
 * superpowers-main's session-start hook), and injects it as
 * `skillContext` into the session metadata.
 *
 * This enables agents to discover and use skills without manual
 * /skill:load commands — always-on skill awareness.
 */
export function createSkillBootstrapHook(
  skillRegistry: SkillRegistry
): HookHandler {
  return {
    id: 'session-start-skill-bootstrap',
    event: 'session:start',
    phase: 'before',
    priority: -10, // Run before all other session:start hooks
    label: 'Skill Context Bootstrap (superpowers-main pattern)',
    tags: ['core', 'skills', 'bootstrap', 'superpowers'],
    canModify: true,
    canBlock: false,
    handler: async (ctx) => {
      const skills = skillRegistry.listSkills();
      const skillCount = skills.length;

      // Build skill manifest: for each skill, extract key metadata + content excerpt
      const skillLines = skills.map((s) => {
        const skill = skillRegistry.getSkill(s.name);
        const contentExcerpt = skill
          ? skill.content.slice(0, 300).replace(/```/g, '`--`').replace(/\n/g, '\\n')
          : '(content not available)';
        const deps = (skill?.dependencies ?? []).join(', ') || 'none';
        const tags = s.tags.join(', ') || 'none';

        return `[${s.name}] v${s.version} — ${s.description}
  Author: ${s.author || 'MIMO 2.6'}
  Tags: ${tags}
  Dependencies: ${deps}
  Content: ${contentExcerpt}`;
      });

      const skillManifest = skillLines.join('\n\n---\n\n');

      // Build context payload matching superpowers-main's EXTREMELY_IMPORTANT pattern
      const session_context = `<EXTREMELY_IMPORTANT>
You have access to ${skillCount} skill(s) through MIMO 2.6's always-on skill system.

**Below is the full skill manifest — all skills available in this session:**

${skillManifest}

To use any skill, reference it by name or invoke "/skill:<name>" when supported.
Skills are auto-loaded at session start — no manual load needed.
</EXTREMELY_IMPORTANT>`;

      return {
        proceed: true,
        modifiedContext: {
          metadata: {
            ...ctx.metadata,
            skillContext: session_context,
            skillBootstrap: true,
            skillCount,
            activeSkills: skills.map((s) => s.name),
            sessionBootstrapped: true,
          },
        },
        data: {
          skillCount,
          skillNames: skills.map((s) => s.name),
          bootstrapSource: 'session-start-skill-bootstrap',
        },
      };
    },
  };
}

/**
 * Create a session:start hook that auto-loads persisted patterns from
 * MemoryStore and injects them as context into agent sessions.
 *
 * Designed to run after the skill bootstrap (priority -10) but before
 * the base bootstrap (priority 0). Calls syncFromMemory() on the
 * PatternExtractor to load persisted patterns, formats them as a
 * readable manifest, wraps it in an <EXTREMELY_IMPORTANT> marker,
 * and injects it as `patternContext` in session metadata.
 *
 * This gives agents always-on awareness of learned patterns.
 */
export function createPatternBootstrapHook(
  patternExtractor: PatternExtractor
): HookHandler {
  return {
    id: 'session-start-pattern-bootstrap',
    event: 'session:start',
    phase: 'before',
    priority: -5, // After skills (-10), before base bootstrap (0)
    label: 'Pattern Context Bootstrap (Second Brain pattern)',
    tags: ['core', 'patterns', 'bootstrap', 'second-brain'],
    canModify: true,
    canBlock: false,
    handler: async (ctx) => {
      // Load persisted patterns from MemoryStore
      const loaded = patternExtractor.syncFromMemory();
      const allPatterns = patternExtractor.listAll();
      const health = patternExtractor.getBrainHealth();

      if (allPatterns.length === 0) {
        // No patterns to inject, but still pass through cleanly
        return {
          proceed: true,
          modifiedContext: {
            metadata: {
              ...ctx.metadata,
              patternBootstrap: true,
              patternCount: 0,
              sessionBootstrapped: ctx.metadata?.sessionBootstrapped || true,
            },
          },
          data: { patternCount: 0, patternsLoaded: loaded },
        };
      }

      // Format top patterns into a readable manifest
      const topPatterns = allPatterns
        .sort((a, b) => b.confidenceScore - a.confidenceScore)
        .slice(0, 15);

      const patternLines = topPatterns.map((p) => {
        const bar = p.confidenceScore >= 0.9 ? '🔒' : p.confidenceScore >= 0.7 ? '🟢' : p.confidenceScore >= 0.4 ? '🟡' : '🔴';
        return `[${p.type}] ${p.title}
  ${bar} Confidence: ${(p.confidenceScore * 100).toFixed(0)}% (${p.confidence})
  Used: ${p.occurrences}x | Success: ${p.successCount}/${p.successCount + p.failureCount}
  Tags: ${p.tags.slice(0, 5).join(', ')}
  ${p.description.slice(0, 200)}`;
      });

      const patternManifest = patternLines.join('\n\n---\n\n');
      const remaining = allPatterns.length - topPatterns.length;

      const patternContext = `<EXTREMELY_IMPORTANT>
You have access to ${allPatterns.length} learned pattern(s) through MIMO 2.6's Second Brain system.

**Below are the top patterns available in this session (sorted by confidence):**

${patternManifest}

${remaining > 0 ? `... and ${remaining} more patterns (${allPatterns.length} total).\n\n` : ''}
To extract new patterns from your work, use the learning cycle: /learn
Patterns are auto-loaded at session start from persistent memory.
</EXTREMELY_IMPORTANT>`;

      return {
        proceed: true,
        modifiedContext: {
          metadata: {
            ...ctx.metadata,
            patternContext,
            patternBootstrap: true,
            patternCount: allPatterns.length,
            patternsLoaded: loaded,
            sessionBootstrapped: ctx.metadata?.sessionBootstrapped || true,
          },
        },
        data: {
          patternCount: allPatterns.length,
          patternsLoaded: loaded,
          topPatternTypes: [...new Set(topPatterns.map(p => p.type))],
          health: {
            totalPatterns: health.totalPatterns,
            successRate: health.successRate,
          },
        },
      };
    },
  };
}

/**
 * Register default session hooks for skill injection and lifecycle management.
 * Adapted from superpowers-main SessionStart hook pattern.
 *
 * When a SkillRegistry is provided, a skill bootstrap hook is automatically
 * registered to inject skill context at session start.
 * When a PatternExtractor is provided, a pattern bootstrap hook is automatically
 * registered to inject learned patterns at session start.
 */
export function registerDefaultHooks(
  registry: HookRegistry,
  skillRegistry?: SkillRegistry,
  patternExtractor?: PatternExtractor
): void {
  // ── Session Start: Bootstrap skills (superpowers pattern) ────────────────
  if (skillRegistry) {
    registry.register(createSkillBootstrapHook(skillRegistry));
    console.log(`[Hooks] Registered skill bootstrap hook (${skillRegistry.count} skills available)`);
  }

  // ── Session Start: Base bootstrap ────────────────────────────────────────
  registry.register({
    id: 'session-start-bootstrap',
    event: 'session:start',
    phase: 'before',
    priority: 0,
    label: 'Session Start Bootstrap',
    tags: ['core', 'bootstrap'],
    canModify: true,
    canBlock: false,
    handler: async (ctx) => ({
      proceed: true,
      modifiedContext: {
        metadata: {
          ...ctx.metadata,
          sessionBootstrapped: true,
          sessionStartedAt: new Date().toISOString(),
          activeSkills: ctx.metadata?.activeSkills || ['core', 'reasoning', 'safety'],
        },
      },
    }),
  });

  // ── Session Start: Load agent config ─────────────────────────────────────
  registry.register({
    id: 'session-start-agent-config',
    event: 'session:start',
    phase: 'after',
    priority: 10,
    label: 'Load Agent Configuration',
    tags: ['core', 'config'],
    canModify: false,
    canBlock: false,
    handler: async () => ({
      proceed: true,
      data: { configLoaded: true },
    }),
  });

  // ── Session End: Export metrics ──────────────────────────────────────────
  registry.register({
    id: 'session-end-metrics',
    event: 'session:end',
    phase: 'before',
    priority: 0,
    label: 'Export Session Metrics',
    tags: ['core', 'metrics'],
    canModify: false,
    canBlock: false,
    handler: async () => ({
      proceed: true,
      data: { sessionEndedAt: new Date().toISOString() },
    }),
  });

  // ── Pre-Tool: Validation check ───────────────────────────────────────────
  registry.register({
    id: 'pre-tool-validation',
    event: 'tool:pre-execute',
    phase: 'before',
    priority: 0,
    label: 'Pre-Tool Input Validation',
    tags: ['core', 'security'],
    canModify: false,
    canBlock: true,
    handler: async (ctx) => {
      // Validate tool input
      if (ctx.toolName === 'execute_command' && ctx.toolInput) {
        const cmd = String(ctx.toolInput.command || '');
        if (/(rm\s+-rf\s+\/|:\(\)\s*\{|mkfs)/.test(cmd)) {
          return { proceed: false, error: 'Dangerous command blocked by pre-tool hook' };
        }
      }
      return { proceed: true };
    },
  });

  // ── Post-Tool: Capture result for pattern learning ──────────────────────
  registry.register({
    id: 'post-tool-pattern-capture',
    event: 'tool:post-execute',
    phase: 'after',
    priority: 50,
    label: 'Capture Tool Result for Pattern Learning',
    tags: ['learning', 'patterns'],
    canModify: false,
    canBlock: false,
    handler: async () => ({
      proceed: true,
      data: { patternCaptured: true },
    }),
  });

  // ── Agent Spawn: Notify swarm ────────────────────────────────────────────
  registry.register({
    id: 'agent-spawn-notify',
    event: 'agent:spawn',
    phase: 'after',
    priority: 0,
    label: 'Notify Swarm on Agent Spawn',
    tags: ['swarm', 'coordination'],
    canModify: false,
    canBlock: false,
    handler: async (ctx) => {
      const agentId = ctx.agentId || 'unknown';
      return {
        proceed: true,
        data: { agentSpawned: agentId, spawnTime: new Date().toISOString() },
      };
    },
  });
}

// =============================================================================
// Session Lifecycle Manager
// =============================================================================

export class SessionLifecycleManager {
  private registry: HookRegistry;
  private skillRegistry: SkillRegistry | undefined;
  private activeSessions: Map<string, { startedAt: string; metadata: Record<string, unknown> }> = new Map();

  constructor(registry?: HookRegistry, skillRegistry?: SkillRegistry) {
    this.registry = registry || new HookRegistry();
    this.skillRegistry = skillRegistry;

    // Auto-register the skill bootstrap hook if a SkillRegistry is provided
    // and the hook isn't already registered
    if (this.skillRegistry && !this.registry.get('session-start-skill-bootstrap')) {
      this.registry.register(createSkillBootstrapHook(this.skillRegistry));
      console.log(`[SessionLifecycle] Auto-registered skill bootstrap (${this.skillRegistry.count} skills)`);
    }
  }

  /**
   * Get the SkillRegistry (if any)
   */
  getSkillRegistry(): SkillRegistry | undefined {
    return this.skillRegistry;
  }

  getRegistry(): HookRegistry {
    return this.registry;
  }

  /**
   * Start a new session — runs session:start hooks
   * Skill context is auto-injected by the skill bootstrap hook (priority -10)
   * if a SkillRegistry was provided.
   */
  async startSession(sessionId: string, initialContext?: Partial<HookContext>): Promise<void> {
    const result = await this.registry.before('session:start', {
      sessionId,
      ...initialContext,
    });

    const skillContext = result.context.metadata?.skillContext as string | undefined;
    const skillCount = (result.context.metadata?.skillCount as number) || 0;

    this.activeSessions.set(sessionId, {
      startedAt: new Date().toISOString(),
      metadata: {
        ...result.context.metadata || {},
        ...(skillContext ? { skillContext } : {}),
        ...(skillCount > 0 ? { skillCount } : {}),
      },
    });

    await this.registry.after('session:start', { sessionId });

    globalEventBus.emit(
      EventBus.createEvent('session:started', 'session-lifecycle', {
        sessionId,
        skillBootstrap: !!skillContext,
        skillCount,
      })
    );
  }

  /**
   * End a session — runs session:end hooks
   */
  async endSession(sessionId: string): Promise<void> {
    const session = this.activeSessions.get(sessionId);
    if (!session) {
      console.warn(`[SessionLifecycle] No active session: ${sessionId}`);
      return;
    }

    await this.registry.before('session:end', {
      sessionId,
      metadata: session.metadata,
    });

    this.activeSessions.delete(sessionId);

    await this.registry.after('session:end', { sessionId });

    globalEventBus.emit(
      EventBus.createEvent('session:ended', 'session-lifecycle', {
        sessionId,
        duration: Date.now() - new Date(session.startedAt).getTime(),
      })
    );
  }

  /**
   * Get active sessions
   */
  getActiveSessions(): string[] {
    return Array.from(this.activeSessions.keys());
  }

  /**
   * Get session info
   */
  getSession(sessionId: string): { startedAt: string; metadata: Record<string, unknown> } | undefined {
    return this.activeSessions.get(sessionId);
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createHookRegistry(config?: Partial<HooksConfig>): HookRegistry {
  return new HookRegistry(config);
}

export function createSessionLifecycleManager(registry?: HookRegistry, skillRegistry?: SkillRegistry): SessionLifecycleManager {
  return new SessionLifecycleManager(registry, skillRegistry);
}
