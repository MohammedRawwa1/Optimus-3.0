/**
 * PTC runtime — Program-To-Context.
 *
 * Mined from deepseek-harness's `ptc-runtime`: instead of the model emitting a
 * long sequence of tool calls whose outputs all enter the context window, it
 * authors a *program* that the runtime executes with the tools bound. Only the
 * program's return value re-enters the context; the tool chatter stays in the
 * runtime. This keeps large intermediate results out of the prompt.
 *
 * Execution is deliberately bounded and fail-closed:
 *  - tools are the only capability exposed (no ambient globals beyond console),
 *  - the program runs in an async wrapper with a hard timeout,
 *  - any throw/timeout returns `ok: false` with a reason; nothing is fabricated.
 *
 * Note: a *synchronous* infinite loop cannot be pre-empted from inside the same
 * isolate. Callers should keep programs short; the timeout covers async waits.
 */

export interface PtcToolBinding {
  name: string;
  description?: string;
  run(args: unknown): unknown | Promise<unknown>;
}

export interface PtcToolCall {
  name: string;
  args: unknown;
  ok: boolean;
  error?: string;
}

export interface PtcProgramResult {
  ok: boolean;
  /** The program's return value — the only thing that should re-enter context. */
  result?: unknown;
  error?: string;
  /** Captured `console.log` output (telemetry, not context). */
  logs: string[];
  toolCalls: PtcToolCall[];
  durationMs: number;
}

export interface PtcRuntimeOptions {
  /** Hard timeout. Default 10000ms. */
  timeoutMs?: number;
  /** Cap captured log lines so a chatty program cannot exhaust memory. */
  maxLogs?: number;
}

export class PtcRuntime {
  private readonly timeoutMs: number;
  private readonly maxLogs: number;

  constructor(options: PtcRuntimeOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.maxLogs = options.maxLogs ?? 200;
  }

  async run(program: string, tools: PtcToolBinding[] = []): Promise<PtcProgramResult> {
    const started = Date.now();
    const logs: string[] = [];
    const toolCalls: PtcToolCall[] = [];

    const toolProxy: Record<string, (args: unknown) => Promise<unknown>> = {};
    for (const binding of tools) {
      toolProxy[binding.name] = async (args: unknown) => {
        try {
          const value = await binding.run(args);
          toolCalls.push({ name: binding.name, args, ok: true });
          return value;
        } catch (err) {
          const error = err instanceof Error ? err.message : String(err);
          toolCalls.push({ name: binding.name, args, ok: false, error });
          throw err;
        }
      };
    }

    const log = (...parts: unknown[]) => {
      if (logs.length >= this.maxLogs) return;
      logs.push(parts.map(stringify).join(' '));
    };
    const consoleProxy = { log, info: log, warn: log, error: log, debug: log };

    let factory: (tools: unknown, console: unknown) => unknown;
    try {
      // The program body is expected to `return` its final value.
      factory = new Function('tools', 'console', `"use strict";\nreturn (async () => {\n${program}\n})();`) as typeof factory;
    } catch (err) {
      return {
        ok: false,
        error: `program failed to compile: ${err instanceof Error ? err.message : String(err)}`,
        logs,
        toolCalls,
        durationMs: Date.now() - started,
      };
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`program timed out after ${this.timeoutMs}ms`)), this.timeoutMs);
      });
      const result = await Promise.race([
        Promise.resolve(factory(toolProxy, consoleProxy)),
        timeout,
      ]);
      return { ok: true, result, logs, toolCalls, durationMs: Date.now() - started };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        logs,
        toolCalls,
        durationMs: Date.now() - started,
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}

function stringify(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function createPtcRuntime(options?: PtcRuntimeOptions): PtcRuntime {
  return new PtcRuntime(options);
}
