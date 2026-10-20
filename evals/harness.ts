/**
 * Optimus eval harness — the shape of `hermes-agent-main/evals/`, in Optimus.
 *
 * A hermes eval is not a unit test. It is a **named failure mode**: a scenario
 * that injects a realistic fault into a real subsystem and asserts the
 * *user-visible outcome* (a refusal, a bounded result, a labelled error) rather
 * than an internal call. This harness keeps that shape:
 *
 *   - `EvalScenario` — id, the Optimus subsystem it exercises, the failure mode
 *     it guards, and a `run(ctx)` body.
 *   - `ctx.check / ctx.equals / ctx.refuses` — collect assertions without
 *     throwing, so one scenario reports every check it ran.
 *   - `runScenario` — executes the body and folds the checks into a result. A
 *     thrown error fails the scenario but is captured, never leaked.
 *
 * Scenarios drive the real orchestrator modules. Faults (fetch, transports,
 * clocks) are injected; nothing is faked where the real thing is available.
 */

export interface EvalCheck {
  name: string;
  ok: boolean;
  detail?: string;
}

export interface EvalResult {
  id: string;
  subsystem: string;
  failureMode: string;
  passed: boolean;
  checks: EvalCheck[];
  error?: string;
}

export interface EvalContext {
  /** Record a named boolean check. */
  check(name: string, ok: boolean, detail?: string): void;
  /** Record an equality check. */
  equals<T>(name: string, actual: T, expected: T): void;
  /** Assert that `fn` refuses (throws / rejects). */
  refuses(name: string, fn: () => unknown | Promise<unknown>): Promise<void>;
}

export interface EvalScenario {
  id: string;
  /** The Optimus subsystem this guards (e.g. 'approval-gate'). */
  subsystem: string;
  /** The concrete failure mode being prevented. */
  failureMode: string;
  run(ctx: EvalContext): Promise<void> | void;
}

export async function runScenario(scenario: EvalScenario): Promise<EvalResult> {
  const checks: EvalCheck[] = [];
  const ctx: EvalContext = {
    check(name, ok, detail) {
      checks.push({ name, ok, ...(detail !== undefined ? { detail } : {}) });
    },
    equals(name, actual, expected) {
      const ok = Object.is(actual, expected);
      checks.push({ name, ok, ...(ok ? {} : { detail: `expected ${String(expected)}, got ${String(actual)}` }) });
    },
    async refuses(name, fn) {
      try {
        await fn();
        checks.push({ name, ok: false, detail: 'expected a refusal, but it succeeded' });
      } catch (err) {
        checks.push({ name, ok: true, ...(err !== undefined ? { detail: msg(err) } : {}) });
      }
    },
  };

  let error: string | undefined;
  try {
    await scenario.run(ctx);
  } catch (err) {
    error = msg(err);
  }

  const passed = error === undefined && checks.length > 0 && checks.every((c) => c.ok);
  return { id: scenario.id, subsystem: scenario.subsystem, failureMode: scenario.failureMode, passed, checks, ...(error ? { error } : {}) };
}

function msg(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
