/**
 * @optimus/skills-engine — MIMO 2.6 Skills Engine Package
 *
 * Skill loading, execution, chaining, and lifecycle management.
 *
 * Adapted from:
 * - superpowers-main: Skill architecture, brainstorming, SDD, parallel dispatch
 * - ECC-main: Command and agent skill patterns
 */

export * from './skill-registry.js';
export * from './skill-executor.js';
export * from './skill-chain.js';

// Skills
export * from './skills/cli-hub/index.js';
export { registerCLIHubSkill, CLI_HUB_SKILL } from './skills/cli-hub/register.js';

// Humanizer Skill
export * from './skills/humanizer/index.js';
export { registerHumanizerSkill, HUMANIZER_SKILL } from './skills/humanizer/register.js';

// GodMode Skill (Phase 4)
export * from './skills/godmode/index.js';
export { registerGodModeSkill, GODMODE_SKILL } from './skills/godmode/register.js';

// Ghost Browser Skill (Phase 4)
export * from './skills/ghost-browser/index.js';
export { registerGhostBrowserSkill, GHOST_BROWSER_SKILL } from './skills/ghost-browser/register.js';

// Skills-main Integration (Loop 2)
export { registerDocxSkill, DOCX_SKILL } from './skills/docx/register.js';
export { registerPdfSkill, PDF_SKILL } from './skills/pdf/register.js';
export { registerMCPBuilderSkill, MCP_BUILDER_SKILL } from './skills/mcp-builder/register.js';
export { registerFrontendDesignSkill, FRONTEND_DESIGN_SKILL } from './skills/frontend-design/register.js';
export { registerWebappTestingSkill, WEBAPP_TESTING_SKILL } from './skills/webapp-testing/register.js';
export { registerBrandGuidelinesSkill, BRAND_GUIDELINES_SKILL } from './skills/brand-guidelines/register.js';
export { registerWebArtifactsSkill, WEB_ARTIFACTS_SKILL } from './skills/web-artifacts/register.js';

// Transitions.dev Skills (Loop 3)
export { registerTransitionsDevSkill, TRANSITIONS_DEV_SKILL, TRANSITIONS_POLISH_SKILL } from './skills/transitions-dev/register.js';
