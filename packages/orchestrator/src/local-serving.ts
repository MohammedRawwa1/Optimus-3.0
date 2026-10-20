/**
 * Local Model Serving — lifecycle for a local inference runtime (SGLang, vLLM,
 * llama.cpp, Ollama …).
 *
 * The manager starts a subprocess, tracks its pid, and stops it cleanly. It
 * **fails closed**: if the runtime binary is not present on the host, `start()`
 * returns `{ ok: false }` with a reason instead of pretending to serve. Both the
 * availability probe and the spawner are injectable for tests.
 */

import { spawn, spawnSync, type ChildProcess } from 'node:child_process';

export interface ServeSpec {
  id: string;
  /** Runtime executable, e.g. `sglang` or `llama-server`. */
  command: string;
  args?: string[];
  /** Port the server listens on (informational, passed through if templated). */
  port?: number;
  /** Health endpoint used to confirm readiness. */
  readyUrl?: string;
  env?: Record<string, string>;
}

export interface ServeStatus {
  id: string;
  state: 'stopped' | 'running';
  pid?: number;
  since?: string;
  lastError?: string;
}

export interface ServeDeps {
  isAvailable?: (command: string) => boolean;
  spawnImpl?: (command: string, args: string[], env: NodeJS.ProcessEnv) => ChildProcessLike;
}

export interface ChildProcessLike {
  pid?: number;
  on(event: 'exit', listener: (code: number | null) => void): void;
  on(event: 'error', listener: (error: Error) => void): void;
  kill(signal?: NodeJS.Signals): boolean;
}

export class LocalModelServer {
  private spec: ServeSpec;
  private deps: Required<ServeDeps>;
  private child?: ChildProcessLike;
  private startedAt?: string;
  private lastError?: string;

  constructor(spec: ServeSpec, deps: ServeDeps = {}) {
    this.spec = spec;
    this.deps = {
      isAvailable: deps.isAvailable ?? isRuntimeAvailable,
      spawnImpl: deps.spawnImpl ?? ((command, args, env) => spawn(command, args, { env, stdio: 'ignore' })),
    };
  }

  /** Start the server. Returns `{ ok: false }` when the runtime is unavailable. */
  start(): { ok: boolean; pid?: number; error?: string } {
    if (this.child) return { ok: true, pid: this.child.pid };
    if (!this.deps.isAvailable(this.spec.command)) {
      this.lastError = `runtime "${this.spec.command}" is not installed`;
      return { ok: false, error: this.lastError };
    }

    const env = { ...process.env, ...(this.spec.env ?? {}) };
    const args = [...(this.spec.args ?? [])];
    if (this.spec.port && !args.some((a) => a.includes('port'))) args.push('--port', String(this.spec.port));

    try {
      const child = this.deps.spawnImpl(this.spec.command, args, env);
      this.child = child;
      this.startedAt = new Date().toISOString();
      child.on('exit', () => { this.child = undefined; this.startedAt = undefined; });
      child.on('error', (err) => { this.lastError = err.message; this.child = undefined; });
      return { ok: true, pid: child.pid };
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      return { ok: false, error: this.lastError };
    }
  }

  stop(): { ok: boolean; error?: string } {
    if (!this.child) return { ok: true };
    try {
      this.child.kill('SIGTERM');
      this.child = undefined;
      this.startedAt = undefined;
      return { ok: true };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      this.lastError = error;
      return { ok: false, error };
    }
  }

  status(): ServeStatus {
    if (this.child) {
      return { id: this.spec.id, state: 'running', ...(this.child.pid ? { pid: this.child.pid } : {}), ...(this.startedAt ? { since: this.startedAt } : {}) };
    }
    return { id: this.spec.id, state: 'stopped', ...(this.lastError ? { lastError: this.lastError } : {}) };
  }
}

/** Probe whether a runtime binary responds to `--version`. */
export function isRuntimeAvailable(command: string): boolean {
  try {
    const result = spawnSync(command, ['--version'], { stdio: 'ignore', timeout: 3000 });
    return result.error === undefined && result.status === 0;
  } catch {
    return false;
  }
}

export function createLocalModelServer(spec: ServeSpec, deps?: ServeDeps): LocalModelServer {
  return new LocalModelServer(spec, deps);
}
