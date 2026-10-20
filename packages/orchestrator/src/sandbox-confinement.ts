/**
 * Sandbox Confinement — turn a sandbox policy into a real OS confinement plan.
 *
 * Borrows deepseek-harness's backend model: bwrap/Landlock on Linux, Seatbelt
 * (`sandbox-exec`) on macOS, a job object on Windows. The key non-negotiable is
 * **fail closed**: when a policy *requires* confinement and no backend is
 * available, planning is refused — the command is never silently run
 * unconfined. Detection is injectable so it is testable on any host.
 */

export type SandboxBackend = 'bwrap' | 'landlock' | 'seatbelt' | 'windows-job' | 'none';

export interface SandboxPolicy {
  /** When true, refuse to run if no confinement backend is available. */
  required?: boolean;
  /** Preferred backend, or `auto` to detect. Default `auto`. */
  backend?: SandboxBackend | 'auto';
  /** Writable workspace root (bind-mounted rw; rest of the FS is read-only). */
  workspaceRoot?: string;
  /** Allow network access inside the sandbox. Default false. */
  allowNetwork?: boolean;
  /** Extra paths to expose read-only. */
  readOnlyPaths?: string[];
}

export type ConfinementPlan =
  | { allowed: true; argv: string[]; backend: SandboxBackend; confined: boolean; reason?: string }
  | { allowed: false; backend: SandboxBackend; reason: string };

export interface ConfinementDeps {
  platform?: NodeJS.Platform;
  /** Returns true when a backend's tooling exists on the host. */
  isAvailable?: (backend: SandboxBackend) => boolean;
}

/** Backends that make sense for a platform, best first. */
export function candidateBackends(platform: NodeJS.Platform): SandboxBackend[] {
  if (platform === 'linux') return ['bwrap', 'landlock'];
  if (platform === 'darwin') return ['seatbelt'];
  if (platform === 'win32') return ['windows-job'];
  return [];
}

export function detectSandboxBackends(deps: ConfinementDeps = {}): SandboxBackend[] {
  const platform = deps.platform ?? process.platform;
  const isAvailable = deps.isAvailable ?? defaultIsAvailable;
  return candidateBackends(platform).filter(isAvailable);
}

/** Resolve the backend a policy will use (or `none`). */
export function resolveBackend(policy: SandboxPolicy, deps: ConfinementDeps = {}): SandboxBackend {
  if (policy.backend && policy.backend !== 'auto') {
    return (deps.isAvailable ?? defaultIsAvailable)(policy.backend) ? policy.backend : 'none';
  }
  const detected = detectSandboxBackends(deps);
  return detected[0] ?? 'none';
}

/**
 * Produce the argv to execute `command` under confinement. When the policy
 * requires confinement and none is available, `allowed` is false and the caller
 * must not execute. When confinement is optional, the plain argv is returned
 * with `confined: false` and a reason, so the caller can surface that it ran
 * unconfined.
 */
export function planConfinement(
  command: string,
  args: string[],
  policy: SandboxPolicy = {},
  deps: ConfinementDeps = {},
): ConfinementPlan {
  const backend = resolveBackend(policy, deps);
  const available = backend !== 'none';

  if (!available) {
    if (policy.required) {
      return { allowed: false, backend: 'none', reason: 'No sandbox backend available and confinement is required' };
    }
    return { allowed: true, argv: [command, ...args], backend: 'none', confined: false, reason: 'ran unconfined (no backend)' };
  }

  const workspace = policy.workspaceRoot ?? process.cwd();
  const readOnly = policy.readOnlyPaths ?? [];

  switch (backend) {
    case 'bwrap': {
      const argv = ['bwrap', '--ro-bind', '/', '/', '--bind', workspace, workspace, '--dev', '/dev', '--proc', '/proc'];
      for (const p of readOnly) argv.push('--ro-bind', p, p);
      if (!policy.allowNetwork) argv.push('--unshare-net');
      argv.push('--', command, ...args);
      return { allowed: true, argv, backend, confined: true };
    }
    case 'landlock': {
      // Landlock requires a small launcher that applies the ruleset then execs.
      const argv = ['landlock-restrict', '--ro', '/', '--rw', workspace, '--', command, ...args];
      return { allowed: true, argv, backend, confined: true };
    }
    case 'seatbelt': {
      const profile = buildSeatbeltProfile(workspace, policy.allowNetwork ?? false);
      return { allowed: true, argv: ['sandbox-exec', '-p', profile, command, ...args], backend, confined: true };
    }
    case 'windows-job': {
      // Windows Job Objects are applied by the launcher, not expressible as a
      // plain argv; the caller passes the command through the job runner.
      const argv = ['optimus-job-run', '--workspace', workspace, '--', command, ...args];
      return { allowed: true, argv, backend, confined: true };
    }
    default:
      return { allowed: true, argv: [command, ...args], backend: 'none', confined: false, reason: 'ran unconfined' };
  }
}

function buildSeatbeltProfile(workspace: string, allowNetwork: boolean): string {
  return [
    '(version 1)',
    '(deny default)',
    '(allow process-exec)',
    '(allow process-fork)',
    '(allow file-read*)',
    `(allow file-write* (subpath "${workspace}"))`,
    `(allow file-write* (subpath "/tmp"))`,
    ...(allowNetwork ? ['(allow network*)'] : []),
  ].join(' ');
}

function defaultIsAvailable(backend: SandboxBackend): boolean {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { spawnSync } = require('node:child_process') as typeof import('node:child_process');
    const tool =
      backend === 'bwrap' ? 'bwrap'
      : backend === 'seatbelt' ? 'sandbox-exec'
      : backend === 'landlock' ? 'landlock-restrict'
      : backend === 'windows-job' ? 'optimus-job-run'
      : null;
    if (!tool) return false;
    const result = spawnSync(tool, ['--version'], { stdio: 'ignore', timeout: 2000 });
    return result.status === 0;
  } catch {
    return false;
  }
}
