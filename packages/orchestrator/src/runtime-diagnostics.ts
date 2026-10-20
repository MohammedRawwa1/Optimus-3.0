/**
 * Runtime diagnostics — an in-process, live snapshot of the runtime.
 *
 * Mined from deepseek-harness's `runtime-diagnostics`. Modules register small
 * counter callbacks (active handles, queue depth) and `collect()` folds them
 * with real process facts (uptime, memory). Nothing is fabricated: a value with
 * no registered source is simply absent, not invented.
 */

export interface DiagnosticsSample {
  uptimeMs: number;
  memory: { rss: number; heapUsed: number; heapTotal: number; external: number };
  handles: Record<string, number>;
  queues: Record<string, number>;
  at: string;
}

type Source = () => number;

export class DiagnosticsRegistry {
  private handleSources = new Map<string, Source>();
  private queueSources = new Map<string, Source>();

  /** Register a handle/active-work counter. Returns an unsubscribe fn. */
  registerHandles(name: string, source: Source): () => void {
    this.handleSources.set(name, source);
    return () => { this.handleSources.delete(name); };
  }

  /** Register a queue-depth counter. Returns an unsubscribe fn. */
  registerQueue(name: string, source: Source): () => void {
    this.queueSources.set(name, source);
    return () => { this.queueSources.delete(name); };
  }

  collect(now: () => number = () => Date.now()): DiagnosticsSample {
    const mem = process.memoryUsage();
    return {
      uptimeMs: Math.round(process.uptime() * 1000),
      memory: { rss: mem.rss, heapUsed: mem.heapUsed, heapTotal: mem.heapTotal, external: mem.external },
      handles: gauge(this.handleSources),
      queues: gauge(this.queueSources),
      at: new Date(now()).toISOString(),
    };
  }
}

function gauge(sources: Map<string, Source>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [name, source] of sources) {
    try {
      out[name] = source();
    } catch {
      /* a broken probe must not break the dump */
    }
  }
  return out;
}

/** Minimal live-handle counter a module can increment/decrement. */
export class HandleTracker {
  private active = 0;

  track(): () => void {
    this.active += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active -= 1;
    };
  }

  get count(): number {
    return this.active;
  }
}

export function createDiagnosticsRegistry(): DiagnosticsRegistry {
  return new DiagnosticsRegistry();
}
