// =============================================================================
// Optimus 3.0 — Workflow runner
// =============================================================================
//
// Executes a workflow definition step-by-step with real work:
//
//   trigger       — entry marker (records what started it)
//   action        — a real AgentRuntime turn (the configured provider)
//   condition     — evaluated against the previous step's output
//   wait          — actually waits (bounded)
//   notification  — sent through a real gateway when one matches, else honestly
//                   reported as "no gateway configured"
//   subflow       — recursively runs another stored workflow
//
// Runs execute in the background and are pollable, so the UI never blocks on a
// long chain. Cancellation is interruptible: each run owns an AbortController,
// so an in-flight wait or action stops immediately rather than at the next step.

import type { GatewayRegistry } from '@optimus/orchestrator';
import type { WorkflowDefinition, WorkflowStep } from './workflow-model.js';

export type RunnerNodeStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped' | 'cancelled';

export interface WorkflowRunState {
  runId: string;
  workflowId: string;
  name: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  nodeStates: Record<string, RunnerNodeStatus>;
  nodeOutputs: Record<string, string>;
  error: string | null;
  startedAt: string;
  completedAt: string | null;
  currentStepId: string | null;
}

export interface WorkflowRuntime {
  execute(request: {
    message: string;
    sessionId?: string;
    metadata?: Record<string, unknown>;
    signal?: AbortSignal;
  }): Promise<{ success: boolean; content: string; error?: string }>;
}

export interface WorkflowRunnerDeps {
  runtime: WorkflowRuntime;
  gateways?: Pick<GatewayRegistry, 'get' | 'list' | 'send'>;
  resolveWorkflow?: (id: string) => WorkflowDefinition | undefined;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

interface StepOutcome {
  status: RunnerNodeStatus;
  output?: string;
  /** Stop the chain and mark the remaining steps skipped. */
  halt?: boolean;
}

const MAX_WAIT_MS = 30_000;

/** Thrown when a run is cancelled; unwinds the current step without failing it. */
class RunCancelled extends Error {
  constructor() {
    super('workflow cancelled');
    this.name = 'RunCancelled';
  }
}

function waitMs(config: Record<string, string | number | boolean>): number {
  const duration = Number(config.duration ?? 0) || 0;
  const unit = String(config.unit ?? 'seconds');
  const factor = unit === 'ms' ? 1 : unit === 'minutes' ? 60_000 : unit === 'hours' ? 3_600_000 : 1_000;
  return Math.max(0, Math.min(duration * factor, MAX_WAIT_MS));
}

function previousOutput(outputs: Record<string, string>, previousId: string | null): string {
  return previousId ? outputs[previousId] ?? '' : '';
}

export function evaluateCondition(
  config: Record<string, string | number | boolean>,
  outputs: Record<string, string>,
  previousId: string | null
): boolean {
  const operator = String(config.operator ?? 'equals');
  const expected = config.value === undefined ? '' : String(config.value);

  const field = String(config.field ?? '');
  let actual = previousOutput(outputs, previousId);
  if (field && outputs[field] !== undefined) actual = outputs[field];

  switch (operator) {
    case 'not_equals':
      return actual !== expected;
    case 'contains':
      return expected.length === 0 ? actual.length > 0 : actual.includes(expected);
    case 'truthy':
      return actual.trim().length > 0;
    case 'falsy':
      return actual.trim().length === 0;
    case 'equals':
    default:
      return expected.length === 0 ? actual.trim().length > 0 : actual === expected;
  }
}

/** Reject as soon as `signal` aborts; otherwise resolve/reject with `promise`. */
function raceAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new RunCancelled());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new RunCancelled());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => { signal.removeEventListener('abort', onAbort); resolve(value); },
      (err) => { signal.removeEventListener('abort', onAbort); reject(err); }
    );
  });
}

export class WorkflowRunner {
  private runs = new Map<string, WorkflowRunState>();
  private controllers = new Map<string, AbortController>();

  constructor(private readonly deps: WorkflowRunnerDeps) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  private sleep(ms: number): Promise<void> {
    if (this.deps.sleep) return this.deps.sleep(ms);
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /** Sleep, but reject immediately if the run is cancelled mid-wait. */
  private async interruptibleSleep(ms: number, signal: AbortSignal): Promise<void> {
    if (signal.aborted) throw new RunCancelled();
    await raceAbort(this.sleep(ms), signal);
  }

  getRun(runId: string): WorkflowRunState | undefined {
    return this.runs.get(runId);
  }

  listRuns(): WorkflowRunState[] {
    return [...this.runs.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  /** Abort the run and any nested subflow runs, interrupting in-flight steps. */
  cancel(runId: string): boolean {
    if (!this.runs.has(runId)) return false;
    this.controllers.get(runId)?.abort(new RunCancelled());
    for (const [key, controller] of this.controllers) {
      if (key.startsWith(`${runId}:`)) controller.abort(new RunCancelled());
    }
    return true;
  }

  /** Execute a definition. Resolves when the run finishes; safe to fire-and-forget. */
  async run(definition: WorkflowDefinition, runId: string): Promise<WorkflowRunState> {
    const state: WorkflowRunState = {
      runId,
      workflowId: definition.id,
      name: definition.name,
      status: 'running',
      nodeStates: Object.fromEntries(definition.steps.map((s) => [s.id, 'pending'])),
      nodeOutputs: {},
      error: null,
      startedAt: new Date(this.now()).toISOString(),
      completedAt: null,
      currentStepId: null,
    };
    this.runs.set(runId, state);

    const controller = new AbortController();
    this.controllers.set(runId, controller);
    const { signal } = controller;

    const outputs: Record<string, string> = {};
    let previousId: string | null = null;
    let halted = false;

    try {
      for (const step of definition.steps) {
        if (signal.aborted) {
          state.status = 'cancelled';
          break;
        }
        if (halted) {
          state.nodeStates[step.id] = 'skipped';
          continue;
        }

        state.currentStepId = step.id;
        state.nodeStates[step.id] = 'running';
        try {
          const outcome = await this.runStep(step, outputs, previousId, runId, signal);
          state.nodeStates[step.id] = outcome.status;
          if (outcome.output !== undefined) {
            outputs[step.id] = outcome.output;
            state.nodeOutputs[step.id] = outcome.output;
          }
          if (outcome.halt) halted = true;
          previousId = step.id;
        } catch (err) {
          if (err instanceof RunCancelled || signal.aborted) {
            state.nodeStates[step.id] = 'cancelled';
            state.status = 'cancelled';
            break;
          }
          state.nodeStates[step.id] = 'failed';
          state.error = err instanceof Error ? err.message : String(err);
          state.status = 'failed';
          previousId = step.id;
          break;
        }
      }
    } finally {
      this.controllers.delete(runId);
    }

    if (state.status === 'running') state.status = 'completed';
    state.completedAt = new Date(this.now()).toISOString();
    state.currentStepId = null;
    return state;
  }

  private async runStep(
    step: WorkflowStep,
    outputs: Record<string, string>,
    previousId: string | null,
    runId: string,
    signal: AbortSignal
  ): Promise<StepOutcome> {
    switch (step.type) {
      case 'trigger':
        return { status: 'completed', output: `trigger: ${step.config.event ?? step.config.schedule ?? 'manual'}` };

      case 'wait': {
        const ms = waitMs(step.config);
        await this.interruptibleSleep(ms, signal);
        return { status: 'completed', output: `waited ${ms}ms` };
      }

      case 'condition': {
        const met = evaluateCondition(step.config, outputs, previousId);
        return { status: met ? 'completed' : 'skipped', output: met ? 'condition met' : 'condition not met', halt: !met };
      }

      case 'notification': {
        const channel = String(step.config.channel ?? '');
        const text = String(step.config.message ?? step.description ?? step.label);
        const gateways = this.deps.gateways;
        if (gateways && channel && gateways.list().includes(channel)) {
          const result = await raceAbort(gateways.send(channel, { text, channel }), signal);
          if (!result.ok) throw new Error(result.error ?? `gateway "${channel}" send failed`);
          return { status: 'completed', output: `sent via ${channel}` };
        }
        return {
          status: 'completed',
          output: channel ? `no gateway configured for "${channel}"` : 'no notification channel configured',
        };
      }

      case 'subflow': {
        const targetId = String(step.config.workflowId ?? '');
        const target = targetId ? this.deps.resolveWorkflow?.(targetId) : undefined;
        if (!target) throw new Error(`subflow references unknown workflow "${targetId || '(none)'}"`);
        const nestedId = `${runId}:${step.id}`;
        const nested = await this.run(target, nestedId);
        if (nested.status === 'cancelled') throw new RunCancelled();
        if (nested.status !== 'completed') {
          throw new Error(`subflow "${target.name}" ${nested.status}${nested.error ? `: ${nested.error}` : ''}`);
        }
        return { status: 'completed', output: `subflow ${target.name} completed` };
      }

      case 'action':
      default: {
        const prompt = buildActionPrompt(step);
        // Pass the signal so a runtime that supports abort can truly cancel the
        // call; raceAbort guarantees we stop waiting even if it cannot.
        const response = await raceAbort(
          this.deps.runtime.execute({ message: prompt, sessionId: `wf-${runId}`, signal }),
          signal
        );
        if (!response.success) throw new Error(response.error ?? `step "${step.label}" failed`);
        return { status: 'completed', output: response.content };
      }
    }
  }
}

function buildActionPrompt(step: WorkflowStep): string {
  const agent = step.config.agent ? ` Assigned agent: ${step.config.agent}.` : '';
  const task = step.config.task ? ` Task: ${step.config.task}.` : '';
  return `You are executing an automated workflow step.\nStep: ${step.label}\n${step.description ? `${step.description}\n` : ''}${task}${agent}\nRespond with the result of this step in one or two sentences.`;
}

export function createWorkflowRunner(deps: WorkflowRunnerDeps): WorkflowRunner {
  return new WorkflowRunner(deps);
}
