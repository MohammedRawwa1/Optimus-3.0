/**
 * Service Registry — the capability-seam pattern (adapted from deepseek-harness).
 *
 * A *seam* is a triple:
 *
 *   Service Definition  — an interface plus a branded name (`ctx.llm`, `ctx.fs`).
 *   Service Provider    — one implementation registered under that name.
 *   Consumer            — code that resolves the definition *by name* and never
 *                         imports a concrete provider.
 *
 * This keeps the dependency arrow pointing at stable interfaces: the agent loop
 * depends on the `llm` seam, and composition (a profile/bundle) decides whether
 * that resolves to OpenAI, a local model, or a test double. Registrations are
 * *reversible effects* — `provide()` returns an unregister function that disposes
 * the instance it created, mirroring Cordis' effect model without its runtime.
 */

// =============================================================================
// Types
// =============================================================================

/**
 * A named interface. The `__type` field is a phantom marker so `T` flows through
 * `resolve()` without ever being present at runtime.
 */
export interface ServiceDefinition<T = unknown> {
  readonly name: string;
  readonly description: string;
  /** Phantom type marker — never set at runtime. */
  readonly __type?: T;
}

/** Context handed to a provider's `create` when the service is first resolved. */
export interface ServiceContext {
  readonly registry: ServiceRegistry;
  log: (message: string, data?: Record<string, unknown>) => void;
}

/** A concrete implementation of a service definition. */
export interface ServiceProvider<T = unknown> {
  /** Provider name, e.g. `redis`, `memory`, `openai`. */
  readonly name: string;
  /** Name of the service definition this provides. */
  readonly service: string;
  /** Higher wins when several providers target the same seam. Default 0. */
  readonly priority?: number;
  /** Build the instance — called once, lazily, on first resolve. */
  create: (ctx: ServiceContext) => T | Promise<T>;
  /** Optional teardown, called on unregister/override/disposeAll. */
  dispose?: (instance: T) => void | Promise<void>;
}

export interface ServiceDescriptor {
  name: string;
  description: string;
  /** All registered provider names, highest priority first. */
  providers: string[];
  /** Provider currently serving `resolve()`, if any. */
  active?: string;
  /** Whether an instance has been constructed and cached. */
  instantiated: boolean;
}

export class ServiceNotFoundError extends Error {
  constructor(name: string) {
    super(`No provider registered for service "${name}"`);
    this.name = 'ServiceNotFoundError';
  }
}

// =============================================================================
// Registry
// =============================================================================

interface ProviderEntry<T = unknown> {
  provider: ServiceProvider<T>;
  instance?: T;
  instantiated: boolean;
  /** Guards against a second concurrent create. */
  pending?: Promise<T>;
}

interface ServiceEntry {
  definition: ServiceDefinition;
  providers: ProviderEntry[];
}

export class ServiceRegistry {
  private services: Map<string, ServiceEntry> = new Map();
  private context: ServiceContext;

  constructor() {
    this.context = {
      registry: this,
      log: (message, data) => {
        if (data) console.log(`[services] ${message}`, data);
        else console.log(`[services] ${message}`);
      },
    };
  }

  /**
   * Declare a seam. Idempotent: re-declaring a name returns the existing
   * definition so providers and consumers can import a shared `defineService`.
   */
  define<T>(name: string, description = ''): ServiceDefinition<T> {
    const existing = this.services.get(name);
    if (existing) return existing.definition as ServiceDefinition<T>;
    const definition: ServiceDefinition<T> = { name, description };
    this.services.set(name, { definition, providers: [] });
    return definition;
  }

  /**
   * Register a provider for a seam. Returns an unregister function — the
   * reversible effect. Unregistering the active provider promotes the next one
   * and disposes the instance it created.
   */
  provide<T>(provider: ServiceProvider<T>): () => Promise<void> {
    const entry = this.services.get(provider.service);
    if (!entry) {
      throw new Error(
        `Cannot provide "${provider.service}" from "${provider.name}": service is not defined`,
      );
    }

    const record: ProviderEntry<T> = { provider, instantiated: false };
    entry.providers.push(record as ProviderEntry);
    // Keep providers sorted high-priority first, then newest-first among equals
    // so a later registration overrides an earlier one at the same priority.
    entry.providers.sort((a, b) => {
      const pa = a.provider.priority ?? 0;
      const pb = b.provider.priority ?? 0;
      if (pa !== pb) return pb - pa;
      return 0; // stable sort preserves insertion order for equal priority
    });

    let removed = false;
    return async () => {
      if (removed) return;
      removed = true;
      const idx = entry.providers.indexOf(record as ProviderEntry);
      if (idx === -1) return;
      entry.providers.splice(idx, 1);
      if (record.instantiated) {
        await this.disposeInstance(provider, record.instance as T);
      }
    };
  }

  /** Whether at least one provider can serve this seam. */
  has(name: string): boolean {
    return (this.services.get(name)?.providers.length ?? 0) > 0;
  }

  /**
   * Resolve a seam to its active provider's instance. The instance is created
   * lazily on first call and cached. Throws `ServiceNotFoundError` when the seam
   * has no provider — absence is an error, not a silent undefined (fail closed).
   */
  async resolve<T>(name: string): Promise<T> {
    const entry = this.services.get(name);
    const active = entry?.providers[0];
    if (!entry || !active) throw new ServiceNotFoundError(name);
    return this.instantiate<T>(entry, active as ProviderEntry<T>);
  }

  /** Resolve without throwing; returns `undefined` when no provider exists. */
  async tryResolve<T>(name: string): Promise<T | undefined> {
    if (!this.has(name)) return undefined;
    return this.resolve<T>(name);
  }

  /** Synchronous peek at an already-instantiated instance (no lazy create). */
  peek<T>(name: string): T | undefined {
    const active = this.services.get(name)?.providers[0];
    return active?.instantiated ? (active.instance as T) : undefined;
  }

  /** Descriptors for every declared seam. */
  list(): ServiceDescriptor[] {
    return Array.from(this.services.values()).map((entry) => {
      const active = entry.providers[0];
      return {
        name: entry.definition.name,
        description: entry.definition.description,
        providers: entry.providers.map((p) => p.provider.name),
        active: active?.provider.name,
        instantiated: Boolean(active?.instantiated),
      };
    });
  }

  /** Provider names registered for one seam, highest priority first. */
  providers(name: string): string[] {
    return (this.services.get(name)?.providers ?? []).map((p) => p.provider.name);
  }

  /** Dispose the active instance of a seam without removing its providers. */
  async dispose(name: string): Promise<void> {
    const active = this.services.get(name)?.providers[0];
    if (active?.instantiated) {
      await this.disposeInstance(active.provider, active.instance as never);
    }
  }

  /** Tear down every instantiated service. */
  async disposeAll(): Promise<void> {
    for (const entry of this.services.values()) {
      for (const record of entry.providers) {
        if (record.instantiated) {
          await this.disposeInstance(record.provider, record.instance as never);
        }
      }
    }
  }

  get size(): number {
    return this.services.size;
  }

  // ── Internals ──────────────────────────────────────────────────────────

  private async instantiate<T>(entry: ServiceEntry, record: ProviderEntry<T>): Promise<T> {
    if (record.instantiated) return record.instance as T;
    if (record.pending) return record.pending;
    record.pending = Promise.resolve(record.provider.create(this.context)).then((instance) => {
      record.instance = instance;
      record.instantiated = true;
      record.pending = undefined;
      return instance;
    });
    return record.pending;
  }

  private async disposeInstance<T>(provider: ServiceProvider<T>, instance: T): Promise<void> {
    if (provider.dispose && instance !== undefined) {
      try {
        await provider.dispose(instance);
      } catch (err) {
        console.warn(
          `[services] dispose of "${provider.service}/${provider.name}" failed:`,
          err instanceof Error ? err.message : String(err),
        );
      }
    }
  }
}

// =============================================================================
// Convenience — a shared global registry
// =============================================================================

/** Process-wide registry. Compose services onto it with `provideDefaultServices`. */
export const globalServiceRegistry = new ServiceRegistry();

/** Consumer helper: resolve a seam from the shared registry. */
export function useService<T>(name: string): Promise<T> {
  return globalServiceRegistry.resolve<T>(name);
}
