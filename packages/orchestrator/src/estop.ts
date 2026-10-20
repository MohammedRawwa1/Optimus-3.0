/**
 * EmergencyStop — a kill switch for agent work.
 *
 * When a run goes wrong (runaway loop, unexpected spend, wrong workspace), an
 * operator needs to halt it immediately and durably. This mirrors the `estop`
 * facility in hermes-agent and the guard/deadline enforcement in
 * deepseek-harness.
 *
 * Stops are scoped: a stop on `'*'` halts everything, while a stop on a tenant
 * or agent id halts only that scope. Scopes are checked before every step so a
 * tripped stop takes effect at the next iteration boundary and never mid-tool.
 */

export interface EstopState {
  scope: string;
  tripped: boolean;
  reason?: string;
  at?: string;
}

export class EmergencyStop {
  private states = new Map<string, EstopState>();

  /** Trip the stop for a scope (`'*'` for global). */
  trip(scope = '*', reason?: string): EstopState {
    const state: EstopState = { scope, tripped: true, reason, at: new Date().toISOString() };
    this.states.set(scope, state);
    return state;
  }

  /** Clear the stop for a scope. */
  reset(scope = '*'): void {
    this.states.delete(scope);
  }

  /** Clear every stop. */
  resetAll(): void {
    this.states.clear();
  }

  /** True when the scope, or the global scope, is stopped. */
  isStopped(scope = '*'): boolean {
    return Boolean(this.states.get('*')?.tripped || this.states.get(scope)?.tripped);
  }

  /** The effective state for a scope, preferring the global stop. */
  getState(scope = '*'): EstopState {
    return this.states.get('*') ?? this.states.get(scope) ?? { scope, tripped: false };
  }

  /** All currently tripped scopes. */
  list(): EstopState[] {
    return [...this.states.values()].filter((s) => s.tripped);
  }
}

/** Process-wide stop, shared by every agent runtime in this node. */
export const globalEstop = new EmergencyStop();

export function createEmergencyStop(): EmergencyStop {
  return new EmergencyStop();
}
