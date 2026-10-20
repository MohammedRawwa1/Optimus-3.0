/**
 * Composition — profiles, bundles, and ordered patches.
 *
 * Mined from deepseek-harness's `interaction`/`preset` packages. Configuration
 * is expressed as a base plus an *ordered* list of patches; later patches win.
 * This makes a deployment's effective config reproducible and diffable instead
 * of an opaque merge. Pure and deterministic.
 */

export interface ProfilePatch {
  id: string;
  /** Applied to the running config; return the next config. */
  apply(config: Record<string, unknown>): Record<string, unknown>;
}

export interface Profile {
  id: string;
  base: Record<string, unknown>;
  patches: ProfilePatch[];
}

/** A named value patch (shallow set of top-level keys). */
export function valuePatch(id: string, values: Record<string, unknown>): ProfilePatch {
  return { id, apply: (config) => ({ ...config, ...values }) };
}

export interface CompositionStep {
  patch: string;
  changed: string[];
}

export interface CompositionResult {
  profileId: string;
  config: Record<string, unknown>;
  applied: string[];
}

export function composeProfile(profile: Profile): CompositionResult {
  let config = deepClone(profile.base);
  const applied: string[] = [];
  for (const patch of profile.patches) {
    config = patch.apply(config);
    applied.push(patch.id);
  }
  return { profileId: profile.id, config, applied };
}

/** A bundle is an ordered profile list; later profiles override earlier ones. */
export interface Bundle {
  id: string;
  profiles: Profile[];
}

export function composeBundle(bundle: Bundle): CompositionResult {
  let config: Record<string, unknown> = {};
  const applied: string[] = [];
  for (const profile of bundle.profiles) {
    const composed = composeProfile(profile);
    config = { ...config, ...composed.config };
    applied.push(...composed.applied);
  }
  return { profileId: bundle.id, config, applied };
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
