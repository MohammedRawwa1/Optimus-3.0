/**
 * Goal Planner — Decomposes high-level goals into executable sub-tasks
 *
 * Adapted from autoresearch-master autonomous experiment loop and
 * ruflo-main/agent-goal-planner patterns.
 *
 * Enables agents to break down complex objectives into manageable,
 * dependency-aware task plans that feed directly into the TaskOrchestrator.
 */

import { Result, success, failure, TaskPriority, EventBus, globalEventBus } from '@optimus/core';

// =============================================================================
// Types
// =============================================================================

export type GoalStatus = 'active' | 'paused' | 'completed' | 'failed';
export type SubGoalStatus = 'pending' | 'in-progress' | 'completed' | 'blocked' | 'failed' | 'skipped';

export interface GoalDefinition {
  id: string;
  title: string;
  description: string;
  priority: TaskPriority;
  status: GoalStatus;
  subGoals: SubGoal[];
  metadata: Record<string, unknown>;
  createdAt: string;
  deadline?: string;
}

export interface SubGoal {
  id: string;
  title: string;
  description: string;
  requiredCapabilities: string[];
  estimatedEffort: 'minutes' | 'hours' | 'days';
  dependsOn: string[];  // IDs of sub-goals that must complete first
  status: SubGoalStatus;
  assignedAgent?: string;
  result?: Record<string, unknown>;
}

export interface GoalPlan {
  goal: GoalDefinition;
  executionOrder: SubGoal[];  // Topologically sorted
  totalEstimatedEffort: string;
  parallelizableStages: string[][];
}

// =============================================================================
// Goal Planner
// =============================================================================

export class GoalPlanner {
  private goals: Map<string, GoalDefinition> = new Map();
  private goalCounter = 0;

  /**
   * Create a goal and decompose it into sub-tasks
   */
  async createGoal(params: {
    title: string;
    description: string;
    priority?: TaskPriority;
    deadline?: string;
    metadata?: Record<string, unknown>;
  }): Promise<Result<GoalPlan>> {
    const id = `goal-${++this.goalCounter}-${Date.now().toString(36)}`;
    const now = new Date().toISOString();

    const subGoals = await this.decomposeGoal(params.title, params.description);

    const goal: GoalDefinition = {
      id,
      title: params.title,
      description: params.description,
      priority: params.priority || 'normal',
      status: 'active',
      subGoals,
      metadata: params.metadata || {},
      createdAt: now,
      deadline: params.deadline,
    };

    this.goals.set(id, goal);

    // Emit event
    globalEventBus.emit(
      EventBus.createEvent('system:info', 'goal-planner', {
        goalId: id,
        title: params.title,
        subGoalCount: subGoals.length,
      })
    );

    const plan = this.buildExecutionPlan(goal);
    return success(plan);
  }

  /**
   * Decompose a goal description into executable sub-goals
   * Uses heuristics to break down common goal patterns
   */
  private async decomposeGoal(title: string, description: string): Promise<SubGoal[]> {
    const text = `${title} ${description}`.toLowerCase();
    const subGoals: SubGoal[] = [];
    let step = 0;

    const nextId = () => `step-${++step}-${Date.now().toString(36)}`;

    // Pattern: Code/development goals
    if (text.includes('code') || text.includes('implement') || text.includes('develop') || text.includes('build') || text.includes('create')) {
      subGoals.push(
        { id: nextId(), title: 'Requirements Analysis', description: 'Analyze requirements and define specifications', requiredCapabilities: ['architecture-design'], estimatedEffort: 'hours', dependsOn: [], status: 'pending' },
        { id: nextId(), title: 'Architecture Design', description: 'Design the architecture and component structure', requiredCapabilities: ['architecture-design'], estimatedEffort: 'hours', dependsOn: ['step-1'], status: 'pending' },
        { id: nextId(), title: 'Implementation', description: 'Implement the core functionality', requiredCapabilities: ['code-generation'], estimatedEffort: 'hours', dependsOn: ['step-2'], status: 'pending' },
        { id: nextId(), title: 'Testing', description: 'Write and run tests to verify correctness', requiredCapabilities: ['testing', 'code-review'], estimatedEffort: 'hours', dependsOn: ['step-3'], status: 'pending' },
        { id: nextId(), title: 'Code Review', description: 'Review implementation for quality and security', requiredCapabilities: ['code-review', 'quality-check'], estimatedEffort: 'minutes', dependsOn: ['step-3'], status: 'pending' },
        { id: nextId(), title: 'Deployment', description: 'Deploy the completed implementation', requiredCapabilities: ['code-generation'], estimatedEffort: 'minutes', dependsOn: ['step-4', 'step-5'], status: 'pending' },
      );
    }
    // Pattern: Research goals
    else if (text.includes('research') || text.includes('analyze') || text.includes('investigate') || text.includes('find') || text.includes('search')) {
      subGoals.push(
        { id: nextId(), title: 'Define Research Scope', description: 'Define the scope and objectives of research', requiredCapabilities: ['data-analysis'], estimatedEffort: 'minutes', dependsOn: [], status: 'pending' },
        { id: nextId(), title: 'Information Gathering', description: 'Collect relevant information from available sources', requiredCapabilities: ['web-search', 'data-analysis'], estimatedEffort: 'hours', dependsOn: ['step-1'], status: 'pending' },
        { id: nextId(), title: 'Analysis & Synthesis', description: 'Analyze findings and synthesize conclusions', requiredCapabilities: ['data-analysis'], estimatedEffort: 'hours', dependsOn: ['step-2'], status: 'pending' },
        { id: nextId(), title: 'Documentation', description: 'Document research findings and recommendations', requiredCapabilities: ['data-analysis'], estimatedEffort: 'minutes', dependsOn: ['step-3'], status: 'pending' },
      );
    }
    // Pattern: Security/audit goals
    else if (text.includes('security') || text.includes('audit') || text.includes('vulnerab') || text.includes('compliance')) {
      subGoals.push(
        { id: nextId(), title: 'Scope Definition', description: 'Define audit scope and compliance requirements', requiredCapabilities: ['security-scan', 'threat-modeling'], estimatedEffort: 'minutes', dependsOn: [], status: 'pending' },
        { id: nextId(), title: 'Vulnerability Scan', description: 'Scan for security vulnerabilities and threats', requiredCapabilities: ['security-scan'], estimatedEffort: 'hours', dependsOn: ['step-1'], status: 'pending' },
        { id: nextId(), title: 'Risk Assessment', description: 'Assess and prioritize identified risks', requiredCapabilities: ['threat-modeling'], estimatedEffort: 'hours', dependsOn: ['step-2'], status: 'pending' },
        { id: nextId(), title: 'Remediation Plan', description: 'Create a remediation plan for identified issues', requiredCapabilities: ['security-scan', 'threat-modeling'], estimatedEffort: 'minutes', dependsOn: ['step-3'], status: 'pending' },
      );
    }
    // Pattern: General/unknown goals — create a generic plan
    else {
      subGoals.push(
        { id: nextId(), title: 'Objective Analysis', description: 'Analyze the objective and define approach', requiredCapabilities: ['data-analysis'], estimatedEffort: 'minutes', dependsOn: [], status: 'pending' },
        { id: nextId(), title: 'Plan Creation', description: 'Create a detailed execution plan', requiredCapabilities: ['architecture-design'], estimatedEffort: 'minutes', dependsOn: ['step-1'], status: 'pending' },
        { id: nextId(), title: 'Execution', description: 'Execute the plan and produce results', requiredCapabilities: ['code-generation', 'data-analysis'], estimatedEffort: 'hours', dependsOn: ['step-2'], status: 'pending' },
        { id: nextId(), title: 'Review & Finalize', description: 'Review results and finalize deliverables', requiredCapabilities: ['code-review', 'quality-check'], estimatedEffort: 'minutes', dependsOn: ['step-3'], status: 'pending' },
      );
    }

    return subGoals;
  }

  /**
   * Build an execution plan from a goal (topological sort based on dependencies)
   */
  buildExecutionPlan(goal: GoalDefinition): GoalPlan {
    const sorted = this.topologicalSort(goal.subGoals);
    const stages = this.groupParallelizable(goal.subGoals);

    // Estimate total effort
    const effortCounts = { minutes: 0, hours: 0, days: 0 };
    for (const sg of goal.subGoals) {
      effortCounts[sg.estimatedEffort]++;
    }
    const parts: string[] = [];
    if (effortCounts.days > 0) parts.push(`${effortCounts.days}d`);
    if (effortCounts.hours > 0) parts.push(`${effortCounts.hours}h`);
    if (effortCounts.minutes > 0) parts.push(`${effortCounts.minutes}m`);

    return {
      goal,
      executionOrder: sorted,
      totalEstimatedEffort: parts.join(' ') || 'unknown',
      parallelizableStages: stages,
    };
  }

  /**
   * Get a goal by ID
   */
  getGoal(id: string): GoalDefinition | undefined {
    return this.goals.get(id);
  }

  /**
   * List all goals
   */
  listGoals(): GoalDefinition[] {
    return Array.from(this.goals.values());
  }

  /**
   * Update a sub-goal's status
   */
  updateSubGoalStatus(goalId: string, subGoalId: string, status: SubGoalStatus, result?: Record<string, unknown>): boolean {
    const goal = this.goals.get(goalId);
    if (!goal) return false;

    const subGoal = goal.subGoals.find((sg) => sg.id === subGoalId);
    if (!subGoal) return false;

    const prevStatus = subGoal.status;
    subGoal.status = status;
    if (result) subGoal.result = result;

    // Check if all sub-goals are completed
    if (status === 'completed' || status === 'failed') {
      const allDone = goal.subGoals.every((sg) =>
        sg.status === 'completed' || sg.status === 'failed' || sg.status === 'skipped'
      );
      if (allDone) {
        const hasFailures = goal.subGoals.some((sg) => sg.status === 'failed');
        goal.status = hasFailures ? 'failed' : 'completed';
      }
    }

    return true;
  }

  /**
   * Topological sort based on dependency chain
   */
  private topologicalSort(subGoals: SubGoal[]): SubGoal[] {
    const visited = new Set<string>();
    const sorted: SubGoal[] = [];
    const idMap = new Map(subGoals.map((sg) => [sg.id, sg]));

    const visit = (id: string) => {
      if (visited.has(id)) return;
      visited.add(id);
      const sg = idMap.get(id);
      if (!sg) return;
      for (const depId of sg.dependsOn) {
        visit(depId);
      }
      sorted.push(sg);
    };

    for (const sg of subGoals) {
      visit(sg.id);
    }

    return sorted;
  }

  /**
   * Group sub-goals into parallelizable stages
   */
  private groupParallelizable(subGoals: SubGoal[]): string[][] {
    const stages: string[][] = [];
    const processed = new Set<string>();
    const idMap = new Map(subGoals.map((sg) => [sg.id, sg]));

    while (processed.size < subGoals.length) {
      const stage: string[] = [];
      for (const sg of subGoals) {
        if (processed.has(sg.id)) continue;
        const depsMet = sg.dependsOn.every((depId) => processed.has(depId));
        if (depsMet) {
          stage.push(sg.id);
        }
      }
      if (stage.length === 0) break;
      for (const id of stage) processed.add(id);
      stages.push(stage);
    }

    return stages;
  }

  /**
   * Get agent capabilities needed across all sub-goals
   */
  getRequiredCapabilities(goalId: string): string[] {
    const goal = this.goals.get(goalId);
    if (!goal) return [];
    const caps = new Set<string>();
    for (const sg of goal.subGoals) {
      for (const cap of sg.requiredCapabilities) {
        caps.add(cap);
      }
    }
    return Array.from(caps);
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createGoalPlanner(): GoalPlanner {
  return new GoalPlanner();
}
