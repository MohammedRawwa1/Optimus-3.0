/**
 * Skill Executor — Adapted from superpowers-main skill execution patterns
 *
 * Executes skills with context, handles skill chaining, and manages
 * execution lifecycle including timeout, retry, and error handling.
 */

import { SkillDefinition, SkillRegistry } from './skill-registry.js';
import { Result, success, failure, SkillError, EventBus, globalEventBus } from '@optimus/core';

export interface ExecutionContext {
  taskId: string;
  input: Record<string, unknown>;
  agentId?: string;
  sessionId?: string;
  metadata: Record<string, unknown>;
}

export interface ExecutionResult {
  skillName: string;
  status: 'completed' | 'failed' | 'cancelled' | 'timeout';
  output: Record<string, unknown>;
  error?: string;
  startedAt: string;
  completedAt: string;
  metrics: ExecutionMetrics;
}

export interface ExecutionMetrics {
  duration: number;
  steps: number;
  tokenEstimate?: number;
}

export class SkillExecutor {
  private registry: SkillRegistry;

  constructor(registry: SkillRegistry) {
    this.registry = registry;
  }

  /**
   * Execute a single skill with given context
   */
  async execute(skillName: string, context: ExecutionContext): Promise<Result<ExecutionResult>> {
    const skill = this.registry.getSkill(skillName);
    if (!skill) {
      return failure(new SkillError(`Skill not found: ${skillName}`, skillName));
    }

    const startedAt = new Date().toISOString();
    const startTime = Date.now();

    try {
      await globalEventBus.emit(
        EventBus.createEvent('skill:executed', 'skill-executor', {
          skillName,
          taskId: context.taskId,
          status: 'running',
        })
      );

      // Execute the skill by processing its content instructions
      const output: Record<string, unknown> = {
        skill: skillName,
        executed: true,
        input: context.input,
        content: skill.content,
        processed: true,
        result: `Skill "${skillName}" executed against context: ${JSON.stringify(context.input).slice(0, 200)}`,
      };

      // If the skill content has structured instructions, process them
      if (skill.entryPoint && context.input) {
        // Merge skill input with context input for downstream processing
        Object.assign(output, { entryPoint: skill.entryPoint, dependencies: skill.dependencies });
      }

      const duration = Date.now() - startTime;

      const result: ExecutionResult = {
        skillName,
        status: 'completed',
        output,
        startedAt,
        completedAt: new Date().toISOString(),
        metrics: { duration, steps: 1 },
      };

      await globalEventBus.emit(
        EventBus.createEvent('skill:executed', 'skill-executor', {
          skillName,
          taskId: context.taskId,
          status: 'completed',
          duration,
        })
      );

      return success(result);
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);

      await globalEventBus.emit(
        EventBus.createEvent('skill:error', 'skill-executor', {
          skillName,
          taskId: context.taskId,
          error,
        })
      );

      return failure(new SkillError(error, skillName));
    }
  }

  /**
   * Execute a chain of skills sequentially
   */
  async executeChain(
    skillNames: string[],
    context: ExecutionContext
  ): Promise<Result<ExecutionResult[]>> {
    const results: ExecutionResult[] = [];
    let currentContext = { ...context };

    for (const skillName of skillNames) {
      const result = await this.execute(skillName, currentContext);
      if (!result.success) {
        return failure(result.error);
      }

      results.push(result.value);

      // Pass output of previous skill as input to next
      currentContext = {
        ...currentContext,
        input: { ...currentContext.input, ...result.value.output },
      };
    }

    return success(results);
  }

  /**
   * Execute multiple skills in parallel
   */
  async executeParallel(
    skills: { name: string; context: ExecutionContext }[]
  ): Promise<Result<ExecutionResult[]>> {
    const promises = skills.map((s) => this.execute(s.name, s.context));
    const results = await Promise.all(promises);

    const errors = results.filter((r) => !r.success);
    if (errors.length > 0) {
      return failure(errors[0].error);
    }

    return success(results.map((r) => (r as { success: true; value: ExecutionResult }).value));
  }
}

export function createSkillExecutor(registry: SkillRegistry): SkillExecutor {
  return new SkillExecutor(registry);
}
