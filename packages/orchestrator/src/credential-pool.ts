/**
 * Credential Pool — multiple API keys per provider with health-aware rotation.
 *
 * Ported from hermes-agent's credential pool: keys are selected round-robin
 * among those that are *ready*; a key that fails repeatedly is put on a cooldown
 * (exponential, capped) instead of being retried immediately. A model-level
 * cooldown lets a provider 429 on one model fall back to another model on the
 * same key without benching the whole key.
 *
 * No key material is ever logged; `status()` reports ids and state only.
 */

export interface Credential {
  id: string;
  provider: string;
  apiKey: string;
  label?: string;
}

export interface CredentialPoolOptions {
  /** Consecutive failures before a credential is cooled down. Default 3. */
  failureThreshold?: number;
  /** Base cooldown; doubles per extra failure, capped at `maxCooldownMs`. */
  cooldownMs?: number;
  maxCooldownMs?: number;
}

export type CredentialState = 'ready' | 'cooling';

export interface CredentialStatus {
  id: string;
  provider: string;
  label?: string;
  state: CredentialState;
  cooldownUntil?: string;
  successes: number;
  failures: number;
  consecutiveFailures: number;
}

export interface ProviderPoolStatus {
  provider: string;
  total: number;
  ready: number;
  cooling: number;
  credentials: CredentialStatus[];
}

interface Entry {
  credential: Credential;
  successes: number;
  failures: number;
  consecutiveFailures: number;
  cooldownUntil: number; // epoch ms, 0 when ready
  /** model → cooldown-until ms */
  modelCooldowns: Map<string, number>;
}

export class CredentialPool {
  private entries: Map<string, Entry> = new Map();
  private cursor: Map<string, number> = new Map();
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private readonly maxCooldownMs: number;
  /** Injectable clock so cooldown logic is deterministic in tests. */
  private now: () => number;

  constructor(options: CredentialPoolOptions & { now?: () => number } = {}) {
    this.failureThreshold = options.failureThreshold ?? 3;
    this.cooldownMs = options.cooldownMs ?? 15_000;
    this.maxCooldownMs = options.maxCooldownMs ?? 5 * 60_000;
    this.now = options.now ?? (() => Date.now());
  }

  /** Add or replace a credential (keyed by id). */
  add(credential: Credential): void {
    this.entries.set(credential.id, {
      credential,
      successes: 0,
      failures: 0,
      consecutiveFailures: 0,
      cooldownUntil: 0,
      modelCooldowns: new Map(),
    });
  }

  remove(id: string): boolean {
    return this.entries.delete(id);
  }

  /**
   * Pick the next ready credential for a provider, optionally for a specific
   * model. Returns `undefined` when every credential is cooling down — the
   * caller must fail closed rather than guess a key.
   */
  acquire(provider: string, model?: string): Credential | undefined {
    const ready = [...this.entries.values()].filter(
      (e) =>
        e.credential.provider === provider &&
        !this.isCooling(e) &&
        !(model ? this.isModelCooling(e, model) : false),
    );
    if (ready.length === 0) return undefined;

    const start = this.cursor.get(provider) ?? 0;
    const choice = ready[start % ready.length];
    this.cursor.set(provider, start + 1);
    return choice.credential;
  }

  /** Report the outcome of using a credential; drives cooldown state. */
  report(
    id: string,
    outcome: { ok: boolean; model?: string; retryAfterMs?: number; error?: string },
  ): void {
    const entry = this.entries.get(id);
    if (!entry) return;

    if (outcome.ok) {
      entry.successes += 1;
      entry.consecutiveFailures = 0;
      entry.cooldownUntil = 0;
      if (outcome.model) entry.modelCooldowns.delete(outcome.model);
      return;
    }

    entry.failures += 1;
    entry.consecutiveFailures += 1;

    if (outcome.retryAfterMs && outcome.retryAfterMs > 0) {
      // Honour a server-provided Retry-After.
      entry.cooldownUntil = this.now() + Math.min(outcome.retryAfterMs, this.maxCooldownMs);
    } else if (entry.consecutiveFailures >= this.failureThreshold) {
      const backoff = Math.min(
        this.cooldownMs * 2 ** (entry.consecutiveFailures - this.failureThreshold),
        this.maxCooldownMs,
      );
      entry.cooldownUntil = this.now() + backoff;
    }

    // A model-specific failure cools only that model on this key.
    if (outcome.model && entry.cooldownUntil === 0) {
      entry.modelCooldowns.set(outcome.model, this.now() + this.cooldownMs);
    }
  }

  /** Credentials for a provider with their current health. */
  providerStatus(provider: string): ProviderPoolStatus {
    const credentials = [...this.entries.values()]
      .filter((e) => e.credential.provider === provider)
      .map((e) => this.statusOf(e));
    return {
      provider,
      total: credentials.length,
      ready: credentials.filter((c) => c.state === 'ready').length,
      cooling: credentials.filter((c) => c.state === 'cooling').length,
      credentials,
    };
  }

  status(): ProviderPoolStatus[] {
    const providers = new Set([...this.entries.values()].map((e) => e.credential.provider));
    return [...providers].map((p) => this.providerStatus(p));
  }

  reset(id?: string): void {
    const targets = id ? [this.entries.get(id)].filter(Boolean) : [...this.entries.values()];
    for (const e of targets as Entry[]) {
      e.cooldownUntil = 0;
      e.consecutiveFailures = 0;
      e.modelCooldowns.clear();
    }
  }

  get size(): number {
    return this.entries.size;
  }

  // ── Internals ──────────────────────────────────────────────────────────

  private isCooling(entry: Entry): boolean {
    return entry.cooldownUntil > this.now();
  }

  private isModelCooling(entry: Entry, model: string): boolean {
    const until = entry.modelCooldowns.get(model) ?? 0;
    if (until <= this.now()) {
      entry.modelCooldowns.delete(model);
      return false;
    }
    return true;
  }

  private statusOf(entry: Entry): CredentialStatus {
    const cooling = this.isCooling(entry);
    return {
      id: entry.credential.id,
      provider: entry.credential.provider,
      label: entry.credential.label,
      state: cooling ? 'cooling' : 'ready',
      ...(cooling ? { cooldownUntil: new Date(entry.cooldownUntil).toISOString() } : {}),
      successes: entry.successes,
      failures: entry.failures,
      consecutiveFailures: entry.consecutiveFailures,
    };
  }
}

/**
 * Seed a pool from environment variables: `OPTIMUS_<PROVIDER>_API_KEYS` is a
 * comma-separated list, falling back to the single-key `OPTIMUS_<PROVIDER>_API_KEY`.
 * Provider names are upper-cased with non-alphanumerics replaced by `_`.
 */
export function createCredentialPoolFromEnv(
  providers: string[],
  options?: CredentialPoolOptions,
): CredentialPool {
  const pool = new CredentialPool(options);
  for (const provider of providers) {
    const prefix = `OPTIMUS_${provider.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`;
    const multi = process.env[`${prefix}_API_KEYS`];
    const single = process.env[`${prefix}_API_KEY`];
    const keys = (multi ? multi.split(',') : single ? [single] : [])
      .map((k) => k.trim())
      .filter(Boolean);
    keys.forEach((apiKey, i) => {
      pool.add({ id: `${provider}-${i + 1}`, provider, apiKey, label: `key ${i + 1}` });
    });
  }
  return pool;
}
