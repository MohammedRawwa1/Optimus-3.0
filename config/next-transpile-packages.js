/**
 * Shared list of workspace packages that Next.js should transpile during
 * development. Adding a package here enables hot-reloading (HMR) when its
 * source files change.
 *
 * Import this from any config file that needs it:
 *   const TRANSPILE_PACKAGES = require('../../config/next-transpile-packages');
 *
 * @type {string[]}
 */
const TRANSPILE_PACKAGES = [
  '@optimus/ui',
  '@optimus/core',
  '@optimus/orchestrator',
  '@optimus/taste-engine',
  '@optimus/social-skills',
  '@optimus/marketing-skills',
];

module.exports = TRANSPILE_PACKAGES;
