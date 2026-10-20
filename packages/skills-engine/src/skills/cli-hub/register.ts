/**
 * CLI-Hub Skill Registration
 *
 * Registers the CLI-Hub skill with the SkillRegistry so it can be
 * discovered and executed via the skills-engine.
 */

import { SkillRegistry, SkillDefinition } from '../../skill-registry.js';
import { generateHarness, refineHarness, getPipelineSummary } from './harness-generator.js';

const CLI_HUB_SKILL: SkillDefinition = {
  name: 'cli-hub',
  description:
    'Generate agent-native CLIs from any code repository using a 7-phase pipeline. ' +
    'Transforms GUI applications, web services, and libraries into structured, agent-controllable CLI tools.',
  version: '1.0.0',
  author: 'MIMO 2.6',
  dependencies: [],
  tags: ['cli-generation', 'agent-native', 'harness', 'pipeline', 'automation'],
  content: `
## CLI-Hub: Agent-Native CLI Generator

Follow the 7-phase pipeline to generate a CLI:

1. **Codebase Analysis** — Scan repo structure, identify backend engine
2. **Architecture Design** — Define command groups and interaction model
3. **Implementation** — Build the CLI with REPL + subcommand support
4. **Test Planning** — Create test plan with coverage targets
5. **Test Implementation** — Write unit and E2E tests
6. **Documentation** — Generate SKILL.md, README.md
7. **Publishing** — Package for distribution

Usage: /cli-hub <repository-path> [options]
  `,
  entryPoint: 'cli-hub:generate',
};

/**
 * Register the CLI-Hub skill in the given registry
 */
export function registerCLIHubSkill(registry: SkillRegistry): void {
  registry.register(CLI_HUB_SKILL);
}

export { CLI_HUB_SKILL };
