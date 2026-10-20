/**
 * Serve Lifecycle — build → download → start → health → stop.
 *
 * Model serve lifecycle: download, start, health-check, ready. It
 * wraps the low-level `LocalModelServer` in the *sequence* a real deployment
 * needs, with an honest readiness probe: `ready` is only reached when the probe
 * passes, and any failed step stops whatever was started and lands in `failed`.
 * Steps are injected so the machine is testable without a runtime.
 */

export type ServeState = 'idle' | 'building' | 'downloading' | 'starting' | 'ready' | 'stopped' | 'failed';

export interface ServeSteps {
  build(): Promise<void> | void;
  download(): Promise<void> | void;
  start(): Promise<void> | void;
  /** Return true when the service actually answers a health check. */
  probeReady(): Promise<boolean> | boolean;
  stop(): Promise<void> | void;
}

export interface ServeLifecycleOptions {
  /** Readiness probe attempts before giving up. Default 10. */
  probeAttempts?: number;
  /** Delay between probes in ms. Default 250. */
  probeDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface ServeLifecycleStatus {
  state: ServeState;
  lastError?: string;
}

export class ServeLifecycle {
  private state: ServeState = 'idle';
  private lastError?: string;

  constructor(private readonly steps: ServeSteps, private readonly options: ServeLifecycleOptions = {}) {}

  status(): ServeLifecycleStatus {
    return { state: this.state, ...(this.lastError ? { lastError: this.lastError } : {}) };
  }

  /** Run the full bring-up sequence. Never throws; returns a failed status. */
  async up(): Promise<{ ok: boolean; state: ServeState; error?: string; probes?: number }> {
    const sleep = this.options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    const attempts = this.options.probeAttempts ?? 10;

    try {
      this.state = 'building';
      await this.steps.build();

      this.state = 'downloading';
      await this.steps.download();

      this.state = 'starting';
      await this.steps.start();

      for (let i = 0; i < attempts; i += 1) {
        if (await this.steps.probeReady()) {
          this.state = 'ready';
          this.lastError = undefined;
          return { ok: true, state: 'ready', probes: i + 1 };
        }
        if (i < attempts - 1) await sleep(this.options.probeDelayMs ?? 250);
      }
      throw new Error(`readiness probe failed after ${attempts} attempts`);
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      this.state = 'failed';
      try { await this.steps.stop(); } catch { /* best-effort cleanup */ }
      return { ok: false, state: 'failed', error: this.lastError };
    }
  }

  /** Stop the service. Never throws. */
  async down(): Promise<{ ok: boolean; state: ServeState; error?: string }> {
    try {
      await this.steps.stop();
      this.state = 'stopped';
      return { ok: true, state: 'stopped' };
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      this.state = 'failed';
      return { ok: false, state: 'failed', error: this.lastError };
    }
  }
}

export function createServeLifecycle(steps: ServeSteps, options?: ServeLifecycleOptions): ServeLifecycle {
  return new ServeLifecycle(steps, options);
}
