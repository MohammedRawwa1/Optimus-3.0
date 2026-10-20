/**
 * Job Scheduler — cron/interval automations for the agent runtime.
 *
 * Schedules are persisted to disk so they survive restarts. A scheduler owns
 * no agent logic: it is given a `runner` callback (typically one that drives an
 * `AgentLoop`) and decides *when* to invoke it.
 *
 * Ported from the deepseek-harness `jobs`/`schedule` packages and hermes'
 * cron automation loop.
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

// =============================================================================
// Types
// =============================================================================

export type JobSchedule =
  | { type: 'interval'; everyMs: number }
  | { type: 'cron'; expression: string };

export type ScheduledJobStatus = 'success' | 'error' | 'running';

export interface ScheduledJob {
  id: string;
  name: string;
  prompt: string;
  model?: string;
  schedule: JobSchedule;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  runCount: number;
  maxRuns?: number;
  lastRunAt?: string;
  lastStatus?: ScheduledJobStatus;
  lastError?: string;
  lastOutput?: string;
  nextRunAt?: string;
}

export interface JobRunResult {
  jobId: string;
  status: ScheduledJobStatus;
  output?: string;
  error?: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
}

export type JobRunner = (job: ScheduledJob) => Promise<{ output: string }>;

export interface JobSchedulerOptions {
  runner: JobRunner;
  storePath?: string;
  /** Tick cadence for the internal timer (ms). Default 30_000. */
  tickIntervalMs?: number;
  /** Injectable clock for tests. */
  now?: () => number;
  onRun?: (result: JobRunResult) => void;
}

const DEFAULT_STORE = path.join(os.homedir(), '.optimus', 'jobs.json');

// =============================================================================
// Cron parsing
// =============================================================================

const CRON_FIELDS: Array<{ min: number; max: number }> = [
  { min: 0, max: 59 }, // minute
  { min: 0, max: 23 }, // hour
  { min: 1, max: 31 }, // day of month
  { min: 1, max: 12 }, // month
  { min: 0, max: 6 },  // day of week (0 = Sunday)
];

/** Parse a single cron field into the set of matching values. */
export function parseCronField(field: string, min: number, max: number): Set<number> {
  const result = new Set<number>();
  for (const part of field.split(',')) {
    const piece = part.trim();
    if (piece === '') throw new Error(`Invalid cron field: "${field}"`);
    const [rangePart, stepPart] = piece.split('/');
    const step = stepPart === undefined ? 1 : Number(stepPart);
    if (!Number.isInteger(step) || step <= 0) throw new Error(`Invalid cron step: "${piece}"`);

    let start: number;
    let end: number;
    if (rangePart === '*') {
      start = min;
      end = max;
    } else if (rangePart.includes('-')) {
      const [a, b] = rangePart.split('-').map(Number);
      if (!Number.isInteger(a) || !Number.isInteger(b)) throw new Error(`Invalid cron range: "${piece}"`);
      start = a;
      end = b;
    } else {
      const single = Number(rangePart);
      if (!Number.isInteger(single)) throw new Error(`Invalid cron value: "${piece}"`);
      start = single;
      end = stepPart === undefined ? single : max;
    }
    if (start < min || end > max || start > end) throw new Error(`Cron value out of range: "${piece}"`);

    for (let v = start; v <= end; v += step) result.add(v);
  }
  return result;
}

export interface CronFields {
  minute: Set<number>;
  hour: Set<number>;
  dayOfMonth: Set<number>;
  month: Set<number>;
  dayOfWeek: Set<number>;
}

export function parseCron(expression: string): CronFields {
  const parts = expression.trim().split(/\s+/);
  if (parts.length !== 5) throw new Error(`Cron expression must have 5 fields, got ${parts.length}: "${expression}"`);
  return {
    minute: parseCronField(parts[0], CRON_FIELDS[0].min, CRON_FIELDS[0].max),
    hour: parseCronField(parts[1], CRON_FIELDS[1].min, CRON_FIELDS[1].max),
    dayOfMonth: parseCronField(parts[2], CRON_FIELDS[2].min, CRON_FIELDS[2].max),
    month: parseCronField(parts[3], CRON_FIELDS[3].min, CRON_FIELDS[3].max),
    dayOfWeek: parseCronField(parts[4], CRON_FIELDS[4].min, CRON_FIELDS[4].max),
  };
}

function matchesCron(fields: CronFields, date: Date): boolean {
  return (
    fields.minute.has(date.getMinutes()) &&
    fields.hour.has(date.getHours()) &&
    fields.dayOfMonth.has(date.getDate()) &&
    fields.month.has(date.getMonth() + 1) &&
    fields.dayOfWeek.has(date.getDay())
  );
}

/** Find the next time (>= `from`) at which a 5-field cron expression fires. */
export function nextCronTime(expression: string, from: Date = new Date()): Date {
  const fields = parseCron(expression);
  const cursor = new Date(from.getTime());
  cursor.setSeconds(0, 0);
  cursor.setMinutes(cursor.getMinutes() + 1);
  // Search up to ~2 years of minutes for a match (bounded).
  const limit = 366 * 24 * 60 * 2;
  for (let i = 0; i < limit; i++) {
    if (matchesCron(fields, cursor)) return new Date(cursor.getTime());
    cursor.setMinutes(cursor.getMinutes() + 1);
  }
  throw new Error(`Could not find a future run time for cron: "${expression}"`);
}

/** Compute the next run time for a job after `from`. */
export function computeNextRun(schedule: JobSchedule, from: Date = new Date()): Date {
  if (schedule.type === 'interval') {
    if (!Number.isFinite(schedule.everyMs) || schedule.everyMs < 1000) {
      throw new Error('interval schedules require everyMs >= 1000');
    }
    return new Date(from.getTime() + schedule.everyMs);
  }
  return nextCronTime(schedule.expression, from);
}

// =============================================================================
// JobScheduler
// =============================================================================

export interface CreateJobInput {
  name: string;
  prompt: string;
  schedule: JobSchedule;
  model?: string;
  enabled?: boolean;
  maxRuns?: number;
}

export class JobScheduler {
  private jobs = new Map<string, ScheduledJob>();
  private runner: JobRunner;
  private storePath: string;
  private tickIntervalMs: number;
  private now: () => number;
  private onRun?: (result: JobRunResult) => void;
  private timer?: ReturnType<typeof setTimeout>;
  private started = false;
  private history: JobRunResult[] = [];

  constructor(options: JobSchedulerOptions) {
    this.runner = options.runner;
    this.storePath = options.storePath ?? process.env.OPTIMUS_JOBS ?? DEFAULT_STORE;
    this.tickIntervalMs = options.tickIntervalMs ?? 30_000;
    this.now = options.now ?? (() => Date.now());
    this.onRun = options.onRun;
  }

  // ---------------------------------------------------------------------------
  // CRUD
  // ---------------------------------------------------------------------------

  add(input: CreateJobInput): ScheduledJob {
    const isoTimestamp = new Date(this.now()).toISOString();
    const job: ScheduledJob = {
      id: `job-${randomUUID()}`,
      name: input.name,
      prompt: input.prompt,
      model: input.model,
      schedule: input.schedule,
      enabled: input.enabled ?? true,
      createdAt: isoTimestamp,
      updatedAt: isoTimestamp,
      runCount: 0,
      maxRuns: input.maxRuns,
      nextRunAt: computeNextRun(input.schedule, new Date(this.now())).toISOString(),
    };
    this.jobs.set(job.id, job);
    void this.persist();
    return job;
  }

  get(id: string): ScheduledJob | undefined {
    return this.jobs.get(id);
  }

  list(): ScheduledJob[] {
    return Array.from(this.jobs.values());
  }

  update(id: string, patch: Partial<CreateJobInput>): ScheduledJob | undefined {
    const job = this.jobs.get(id);
    if (!job) return undefined;
    if (patch.name !== undefined) job.name = patch.name;
    if (patch.prompt !== undefined) job.prompt = patch.prompt;
    if (patch.model !== undefined) job.model = patch.model;
    if (patch.enabled !== undefined) job.enabled = patch.enabled;
    if (patch.maxRuns !== undefined) job.maxRuns = patch.maxRuns;
    if (patch.schedule !== undefined) {
      job.schedule = patch.schedule;
      job.nextRunAt = computeNextRun(patch.schedule, new Date(this.now())).toISOString();
    }
    job.updatedAt = new Date(this.now()).toISOString();
    void this.persist();
    return job;
  }

  remove(id: string): boolean {
    const removed = this.jobs.delete(id);
    if (removed) void this.persist();
    return removed;
  }

  setEnabled(id: string, enabled: boolean): ScheduledJob | undefined {
    return this.update(id, { enabled });
  }

  historyFor(id?: string): JobRunResult[] {
    return id ? this.history.filter((h) => h.jobId === id) : [...this.history];
  }

  // ---------------------------------------------------------------------------
  // Execution
  // ---------------------------------------------------------------------------

  /** Execute a job immediately and record the outcome. */
  async runJob(id: string): Promise<JobRunResult | undefined> {
    const job = this.jobs.get(id);
    if (!job) return undefined;

    const startedAt = new Date(this.now()).toISOString();
    const startedMs = this.now();
    job.lastStatus = 'running';
    let result: JobRunResult;
    try {
      const { output } = await this.runner(job);
      result = {
        jobId: job.id, status: 'success', output,
        startedAt, finishedAt: new Date(this.now()).toISOString(), durationMs: this.now() - startedMs,
      };
      job.lastStatus = 'success';
      job.lastOutput = output;
      job.lastError = undefined;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      result = {
        jobId: job.id, status: 'error', error: message,
        startedAt, finishedAt: new Date(this.now()).toISOString(), durationMs: this.now() - startedMs,
      };
      job.lastStatus = 'error';
      job.lastError = message;
    }

    job.runCount += 1;
    job.lastRunAt = startedAt;
    if (job.enabled && (!job.maxRuns || job.runCount < job.maxRuns)) {
      job.nextRunAt = computeNextRun(job.schedule, new Date(this.now())).toISOString();
    } else if (job.maxRuns && job.runCount >= job.maxRuns) {
      job.enabled = false;
      job.nextRunAt = undefined;
    }
    job.updatedAt = new Date(this.now()).toISOString();

    this.history.push(result);
    if (this.history.length > 200) this.history.splice(0, this.history.length - 200);
    this.onRun?.(result);
    void this.persist();
    return result;
  }

  /** Run every job whose nextRunAt has passed. Returns the runs performed. */
  async tick(): Promise<JobRunResult[]> {
    const nowMs = this.now();
    const due = this.list().filter((job) => {
      if (!job.enabled) return false;
      if (!job.nextRunAt) return false;
      return Date.parse(job.nextRunAt) <= nowMs;
    });
    const results: JobRunResult[] = [];
    for (const job of due) {
      const result = await this.runJob(job.id);
      if (result) results.push(result);
    }
    return results;
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    const loop = async () => {
      if (!this.started) return;
      try {
        await this.tick();
      } catch { /* keep the scheduler alive */ }
      this.timer = setTimeout(loop, this.tickIntervalMs);
      this.timer.unref?.();
    };
    this.timer = setTimeout(loop, this.tickIntervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    this.started = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }

  // ---------------------------------------------------------------------------
  // Persistence
  // ---------------------------------------------------------------------------

  async load(): Promise<number> {
    try {
      const raw = await fs.readFile(this.storePath, 'utf-8');
      const parsed = JSON.parse(raw) as { jobs?: ScheduledJob[] };
      for (const job of parsed.jobs ?? []) {
        if (job && typeof job.id === 'string') this.jobs.set(job.id, job);
      }
      return this.jobs.size;
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return 0;
      throw err;
    }
  }

  async save(): Promise<void> {
    await fs.mkdir(path.dirname(this.storePath), { recursive: true });
    await fs.writeFile(this.storePath, JSON.stringify({ version: 1, jobs: this.list() }, null, 2), 'utf-8');
  }

  private persist(): Promise<void> {
    return this.save().catch(() => { /* persistence is best-effort */ });
  }
}
