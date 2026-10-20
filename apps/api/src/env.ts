/**
 * Environment bootstrap — must be imported before anything that reads `process.env`.
 *
 * Next.js loads `.env` for the web app automatically, but the Fastify API has no
 * such mechanism, so server-side configuration silently fell back to defaults:
 * `JWT_SECRET` was auto-generated (invalidating every session on each restart,
 * which `tsx watch` triggers on every file save), and provider API keys in
 * `.env` were never seen by the orchestrator.
 *
 * `process.loadEnvFile` (Node >= 20.6) does not overwrite a variable that is
 * already set, so a real environment — Docker Compose, Kubernetes, a shell
 * export, or a CI runner — always wins over these files.
 *
 * Imported for its side effect only:
 *   import './env.js';
 */

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/** Repo root, resolved from `apps/api/src` (tsx) or `apps/api/dist` (built). */
const repoRoot = resolve(import.meta.dirname, '../../..');

/**
 * Load order = precedence (first file wins for a duplicated key).
 * An app-scoped file deliberately overrides the repo root.
 */
const CANDIDATES = [
  resolve(repoRoot, 'apps/api/.env'),
  resolve(repoRoot, '.env.local'),
  resolve(repoRoot, '.env'),
];

const keysBeforeFile = new Set(Object.keys(process.env));

const present = CANDIDATES.filter((file) => existsSync(file));
if (present.length === 0) {
  console.warn('[env] No .env file found — relying on the process environment.');
}

for (const file of present) {
  try {
    process.loadEnvFile(file);
  } catch (err) {
    console.warn(`[env] Ignoring unreadable ${file}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * A blank placeholder (`OPTIMUS_RUNS_DIR=`) means "not configured", not "set to
 * the empty string". `.env.example` is full of them, and the rest of the
 * codebase reads config as `process.env.X || default` — which a stray empty
 * string would defeat (e.g. the session log tried to `mkdir ''`).
 *
 * Only variables this file introduced are dropped, so an explicitly exported
 * empty value in the real environment is left alone.
 */
let blanked = 0;
for (const key of Object.keys(process.env)) {
  if (keysBeforeFile.has(key)) continue;
  if (process.env[key] === '') {
    delete process.env[key];
    blanked += 1;
  }
}

if (process.env.OPTIMUS_ENV_DEBUG === '1') {
  console.log(`[env] Loaded ${present.length} env file(s); cleared ${blanked} blank placeholder(s).`);
}
