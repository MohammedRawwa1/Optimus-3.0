/**
 * Durable Agent Runs — long-running work that survives a process restart.
 *
 * Each run is a small record (id, prompt, status, step, checkpoint, output).
 * Records live in a single JSON file written atomically; the flush is debounced
 * and its timer is `unref()`d so bookkeeping never keeps the process alive.
 * On restart `initialize()` reloads them, and `interrupted()` returns runs that
 * were mid-flight, so a supervisor can resume or fail them deliberately.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';

export type DurableRunStatus = 'pending' | 'running' | 'completed' | 'failed' | 'aborted';

export interface DurableRun {
  id: string;
  prompt: string;
  status: DurableRunStatus;
  createdAt: string;
  updatedAt: string;
  sessionId?: string;
  model?: string;
  step?: number;
  output?: string;
  error?: string;
  checkpoint?: unknown;
  /** Free-form labels for grouping/filtering. */
  tags?: string[];
}

export interface DurableAgentStoreOptions {
  dir?: string;
  flushDebounceMs?: number;
}

export class DurableAgentStore {
  private readonly dir: string;
  private readonly file: string;
  private readonly flushDebounceMs: number;
  private runs: Map<string, DurableRun> = new Map();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private loaded = false;

  constructor(options: DurableAgentStoreOptions = {}) {
    this.dir = options.dir
      ?? process.env.OPTIMUS_RUNS_DIR
      ?? path.join(os.homedir(), '.optimus', 'runs');
    this.file = path.join(this.dir, 'runs.json');
    this.flushDebounceMs = options.flushDebounceMs ?? 500;
  }

  async initialize(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    try {
      await fs.promises.mkdir(this.dir, { recursive: true });
      const raw = await fs.promises.readFile(this.file, 'utf-8');
      const parsed = JSON.parse(raw) as DurableRun[];
      for (const run of parsed) this.runs.set(run.id, run);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        console.warn(`[DurableAgents] could not load ${this.file}: ${(err as Error).message}`);
      }
    }
  }

  create(prompt: string, options: { id?: string; model?: string; sessionId?: string; tags?: string[] } = {}): DurableRun {
    const now = new Date().toISOString();
    const run: DurableRun = {
      id: options.id ?? `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      prompt,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
      ...(options.model ? { model: options.model } : {}),
      ...(options.sessionId ? { sessionId: options.sessionId } : {}),
      ...(options.tags ? { tags: options.tags } : {}),
    };
    this.runs.set(run.id, run);
    this.scheduleFlush();
    return { ...run };
  }

  update(id: string, patch: Partial<Omit<DurableRun, 'id' | 'createdAt'>>): DurableRun | undefined {
    const existing = this.runs.get(id);
    if (!existing) return undefined;
    const updated: DurableRun = { ...existing, ...patch, id: existing.id, createdAt: existing.createdAt, updatedAt: new Date().toISOString() };
    this.runs.set(id, updated);
    this.scheduleFlush();
    return { ...updated };
  }

  get(id: string): DurableRun | undefined {
    const run = this.runs.get(id);
    return run ? { ...run } : undefined;
  }

  list(status?: DurableRunStatus): DurableRun[] {
    const all = [...this.runs.values()];
    const filtered = status ? all.filter((r) => r.status === status) : all;
    return filtered.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((r) => ({ ...r }));
  }

  /** Runs that were still in flight when the process stopped. */
  interrupted(): DurableRun[] {
    return this.list().filter((r) => r.status === 'running' || r.status === 'pending');
  }

  remove(id: string): boolean {
    const removed = this.runs.delete(id);
    if (removed) this.scheduleFlush();
    return removed;
  }

  /** Flush pending writes immediately (call on shutdown). */
  async flush(): Promise<void> {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    await this.writeFile();
  }

  get size(): number {
    return this.runs.size;
  }

  // ── Internals ──────────────────────────────────────────────────────────

  private scheduleFlush(): void {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.writeFile();
    }, this.flushDebounceMs);
    this.flushTimer.unref?.();
  }

  private async writeFile(): Promise<void> {
    try {
      await fs.promises.mkdir(this.dir, { recursive: true });
      const tmp = `${this.file}.tmp`;
      await fs.promises.writeFile(tmp, JSON.stringify([...this.runs.values()], null, 2), 'utf-8');
      await fs.promises.rename(tmp, this.file);
    } catch (err) {
      console.warn(`[DurableAgents] write failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

export function createDurableAgentStore(options?: DurableAgentStoreOptions): DurableAgentStore {
  return new DurableAgentStore(options);
}
