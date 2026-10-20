// =============================================================================
// Optimus 3.0 — Built-in extension catalog
// =============================================================================
//
// The ExtensionManager (T7 / Wave 5) lets a running Optimus mount a new plugin,
// but only through the approval gate: self-modification must be visible. This
// catalog declares the extensions the API knows how to mount, keyed by id.
//
// An extension is real, not a stub: mounting it changes live runtime state and
// unmounting reverses that change, so `/infra/extensions` reports a truth you
// can observe in `/infra/diagnostics`.

import type { Extension, DiagnosticsRegistry } from '@optimus/orchestrator';

export interface ExtensionCatalogDeps {
  diagnostics: DiagnosticsRegistry;
}

/**
 * Declare the mountable extensions. Add to this map to expose a new one over
 * `POST /api/v1/infra/extensions/mount`.
 */
export function createExtensionCatalog(deps: ExtensionCatalogDeps): Map<string, Extension> {
  const catalog = new Map<string, Extension>();

  // `runtime-beacon`: while mounted, the diagnostics dump carries a live `beacon`
  // handle gauge. It is the smallest honest self-modification — proof that a
  // mounted extension actually alters the running process.
  let beaconUnsubscribe: (() => void) | undefined;
  catalog.set('runtime-beacon', {
    id: 'runtime-beacon',
    mount() {
      if (beaconUnsubscribe) return;
      beaconUnsubscribe = deps.diagnostics.registerHandles('beacon', () => 1);
    },
    unmount() {
      beaconUnsubscribe?.();
      beaconUnsubscribe = undefined;
    },
  });

  return catalog;
}
