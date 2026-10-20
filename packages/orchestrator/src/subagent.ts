/**
 * Subagents — specialised child agents spawned by the parent runtime.
 *
 * A subagent is a named configuration (system prompt, model, tool allow-list,
 * step budget) that runs its own `AgentLoop` for a single delegated task and
 * returns a structured result. Ported from the deepseek-harness `subagent`
 * packages.
 */

import { randomUUID } from 'node:crypto';
import { EventBus, globalEventBus } from '@optimus/core';
import type { AgentLoop } from './agent-loop.js';

// =============================================================================
// Types
// =============================================================================

export interface SubagentSpec {
  id: string;
  name: string;
  description: string;
  systemPrompt: string;
  /** Tool names the subagent may use; omit for all tools. */
  allowedTools?: string[];
  model?: string;
  maxSteps?: number;
  builtin?: boolean;
}

export interface SubagentRun {
  id: string;
  specId: string;
  specName: string;
  task: string;
  output: string;
  steps: number;
  stopReason: string;
  model?: string;
  ok: boolean;
  error?: string;
  startedAt: string;
  durationMs: number;
}

export interface SpawnOptions {
  maxSteps?: number;
  model?: string;
  context?: string;
}

// =============================================================================
// Built-in subagents
// =============================================================================

export const BUILTIN_SUBAGENTS: SubagentSpec[] = [
  {
    id: 'researcher',
    name: 'Researcher',
    description: 'Gathers grounded facts from the knowledge base, workspace, and web.',
    systemPrompt: [
      'You are the Researcher subagent.',
      'Collect only facts you can verify with tools: search the knowledge base,',
      'read workspace files, and fetch URLs. Report findings with explicit',
      'citations (file paths or URLs) and flag anything you could not verify.',
    ].join(' '),
    maxSteps: 8,
    builtin: true,
  },
  {
    id: 'coder',
    name: 'Coder',
    description: 'Writes and edits code in the sandboxed workspace.',
    systemPrompt: [
      'You are the Coder subagent.',
      'Implement the requested change using read_file/write_file/list_dir.',
      'Read before you write, make the smallest change that works, and finish by',
      'summarising exactly which files changed and why.',
    ].join(' '),
    maxSteps: 12,
    builtin: true,
  },
  {
    id: 'reviewer',
    name: 'Reviewer',
    description: 'Audits code and plans for correctness, security, and clarity.',
    systemPrompt: [
      'You are the Reviewer subagent.',
      'Inspect the provided work using read_file/list_dir. Report concrete',
      'findings ordered by severity, each with a file reference and a suggested',
      'fix. Do not rewrite the code yourself.',
    ].join(' '),
    maxSteps: 8,
    builtin: true,
  },
  {
    id: 'planner',
    name: 'Planner',
    description: 'Decomposes an objective into an ordered, actionable plan.',
    systemPrompt: [
      'You are the Planner subagent.',
      'Break the objective into ordered, verifiable steps. For each step state the',
      'goal, the tool(s) needed, and the expected result. Do not execute the plan.',
    ].join(' '),
    maxSteps: 4,
    builtin: true,
  },
];

// =============================================================================
// SubagentManager
// =============================================================================

export interface SubagentManagerOptions {
  includeBuiltins?: boolean;
  defaultModel?: string;
}

export class SubagentManager {
  private loop: AgentLoop;
  private specs = new Map<string, SubagentSpec>();
  private defaultModel?: string;
  private runs: SubagentRun[] = [];

  constructor(loop: AgentLoop, options: SubagentManagerOptions = {}) {
    this.loop = loop;
    this.defaultModel = options.defaultModel;
    if (options.includeBuiltins !== false) {
      for (const spec of BUILTIN_SUBAGENTS) this.specs.set(spec.id, spec);
    }
  }

  register(spec: Omit<SubagentSpec, 'id'> & { id?: string }): SubagentSpec {
    const full: SubagentSpec = { ...spec, id: spec.id ?? `sub-${randomUUID()}` };
    this.specs.set(full.id, full);
    return full;
  }

  unregister(id: string): boolean {
    return this.specs.delete(id);
  }

  get(id: string): SubagentSpec | undefined {
    return this.specs.get(id);
  }

  list(): SubagentSpec[] {
    return Array.from(this.specs.values());
  }

  runHistory(id?: string): SubagentRun[] {
    return id ? this.runs.filter((r) => r.specId === id) : [...this.runs];
  }

  /** Delegate a task to a registered subagent and return its run record. */
  async spawn(specId: string, task: string, options: SpawnOptions = {}): Promise<SubagentRun> {
    const spec = this.specs.get(specId);
    const runId = `run-${randomUUID()}`;
    const startedMs = Date.now();
    const startedAt = new Date(startedMs).toISOString();

    if (!spec) {
      const failed: SubagentRun = {
        id: runId, specId, specName: specId, task, output: '', steps: 0,
        stopReason: 'error', ok: false, error: `Unknown subagent: ${specId}`,
        startedAt, durationMs: 0,
      };
      this.runs.push(failed);
      return failed;
    }

    await globalEventBus.emit(EventBus.createEvent('agent:spawned', 'subagent-manager', {
      action: 'spawn', subagent: spec.id, task: task.slice(0, 200),
    }));

    // Only override values that are actually set, so the loop's defaults apply.
    const model = options.model ?? spec.model ?? this.defaultModel;
    const maxSteps = options.maxSteps ?? spec.maxSteps;
    try {
      const result = await this.loop.run(task, {
        systemPrompt: spec.systemPrompt,
        ...(options.context !== undefined ? { context: options.context } : {}),
        allowedTools: spec.allowedTools,
        ...(model !== undefined ? { model } : {}),
        ...(maxSteps !== undefined ? { maxSteps } : {}),
      });
      const run: SubagentRun = {
        id: runId,
        specId: spec.id,
        specName: spec.name,
        task,
        output: result.output,
        steps: result.steps.length,
        stopReason: result.stopReason,
        model: result.model,
        ok: result.stopReason !== 'max-steps',
        startedAt,
        durationMs: Date.now() - startedMs,
      };
      this.runs.push(run);
      await globalEventBus.emit(EventBus.createEvent('agent:task-completed', 'subagent-manager', {
        action: 'spawn:complete', subagent: spec.id, steps: run.steps,
      }));
      return run;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const run: SubagentRun = {
        id: runId, specId: spec.id, specName: spec.name, task, output: '',
        steps: 0, stopReason: 'error', ok: false, error: message,
        startedAt, durationMs: Date.now() - startedMs,
      };
      this.runs.push(run);
      await globalEventBus.emit(EventBus.createEvent('agent:error', 'subagent-manager', {
        action: 'spawn:error', subagent: spec.id, error: message,
      }));
      return run;
    }
  }
}
