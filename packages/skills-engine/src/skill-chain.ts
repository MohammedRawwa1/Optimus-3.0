/**
 * Skill Chain — Adapted from superpowers-main workflow patterns
 *
 * Defines chains of skills with conditional execution, branching,
 * and parallel execution within a single workflow.
 */

import { SkillExecutor, ExecutionContext, ExecutionResult } from './skill-executor.js';
import { SkillRegistry } from './skill-registry.js';
import { Result, success, failure, SkillError } from '@optimus/core';

export type ChainCondition = 'always' | 'on-success' | 'on-failure' | 'conditional';

export interface ChainStep {
  skillName: string;
  condition: ChainCondition;
  conditionFn?: (previousResults: ExecutionResult[]) => boolean;
  input?: Record<string, unknown>;
  timeout?: number;
  retryAttempts?: number;
}

export interface SkillChain {
  name: string;
  description: string;
  steps: ChainStep[];
  onError?: 'stop' | 'continue' | 'skip';
}

export class SkillChainExecutor {
  private executor: SkillExecutor;
  private registry: SkillRegistry;

  constructor(executor: SkillExecutor, registry: SkillRegistry) {
    this.executor = executor;
    this.registry = registry;
  }

  /**
   * Execute a full skill chain
   */
  async executeChain(
    chain: SkillChain,
    context: ExecutionContext
  ): Promise<Result<ExecutionResult[]>> {
    const results: ExecutionResult[] = [];
    let allSucceeded = true;

    for (let i = 0; i < chain.steps.length; i++) {
      const step = chain.steps[i];

      // Check if this step should execute
      const shouldExecute = this.shouldExecuteStep(step, results, allSucceeded);
      if (!shouldExecute) {
        continue;
      }

      // Execute skill
      const stepContext = {
        ...context,
        input: { ...context.input, ...step.input },
      };

      const result = await this.executor.execute(step.skillName, stepContext);

      if (!result.success) {
        allSucceeded = false;

        if (chain.onError === 'stop') {
          return failure(result.error);
        } else if (chain.onError === 'skip') {
          continue;
        }
        // 'continue' — keep going
      } else {
        results.push(result.value);
      }
    }

    return success(results);
  }

  /**
   * Validate a chain definition
   */
  validateChain(chain: SkillChain): string[] {
    const errors: string[] = [];

    for (let i = 0; i < chain.steps.length; i++) {
      const step = chain.steps[i];

      if (!this.registry.hasSkill(step.skillName)) {
        errors.push(`Step ${i}: Skill "${step.skillName}" not found in registry`);
      }

      if (step.condition === 'conditional' && !step.conditionFn) {
        errors.push(`Step ${i}: Conditional step requires conditionFn`);
      }
    }

    return errors;
  }

  private shouldExecuteStep(
    step: ChainStep,
    previousResults: ExecutionResult[],
    allSucceeded: boolean
  ): boolean {
    switch (step.condition) {
      case 'always':
        return true;
      case 'on-success':
        return allSucceeded;
      case 'on-failure':
        return !allSucceeded;
      case 'conditional':
        return step.conditionFn?.(previousResults) ?? false;
      default:
        return true;
    }
  }
}
