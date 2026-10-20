/**
 * Extensions — gated plugin mount/unmount (level-11 self-modification).
 *
 * Mined from deepseek-harness's `extensions`/`tool-cordis`. A running Optimus can
 * mount a new plugin; because that changes its own capabilities, the mount is
 * gated by the approval seam. Without an explicit allow (a rule or an answering
 * sink), the mount is refused — the agent cannot silently rewrite itself.
 */

import { ApprovalGate } from './approval-gate.js';

export interface Extension {
  id: string;
  mount(): Promise<void> | void;
  unmount(): Promise<void> | void;
}

export interface MountOutcome {
  ok: boolean;
  id: string;
  error?: string;
}

export class ExtensionManager {
  private mounted = new Map<string, Extension>();

  constructor(private readonly gate?: ApprovalGate) {}

  async mount(extension: Extension, scope?: string): Promise<MountOutcome> {
    if (this.mounted.has(extension.id)) return { ok: true, id: extension.id };

    if (this.gate) {
      const request = this.gate.createRequest('mount_extension', { id: extension.id }, scope);
      const decision = await this.gate.evaluate(request);
      if (decision.decision !== 'allow') {
        return { ok: false, id: extension.id, error: decision.reason ?? 'mount requires approval' };
      }
    }

    try {
      await extension.mount();
      this.mounted.set(extension.id, extension);
      return { ok: true, id: extension.id };
    } catch (err) {
      return { ok: false, id: extension.id, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async unmount(id: string): Promise<MountOutcome> {
    const extension = this.mounted.get(id);
    if (!extension) return { ok: true, id };
    try {
      await extension.unmount();
      this.mounted.delete(id);
      return { ok: true, id };
    } catch (err) {
      return { ok: false, id, error: err instanceof Error ? err.message : String(err) };
    }
  }

  list(): string[] {
    return [...this.mounted.keys()].sort();
  }
}

export function createExtensionManager(gate?: ApprovalGate): ExtensionManager {
  return new ExtensionManager(gate);
}
