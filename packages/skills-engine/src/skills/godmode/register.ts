/**
 * GodMode Skill Registration
 *
 * Registers the GodMode engineering pipeline skill with the SkillRegistry
 * so it can be discovered and executed via the skills-engine.
 *
 * Inspired by godmode CLI patterns for AI-assisted engineering.
 */

import { SkillRegistry, SkillDefinition } from '../../skill-registry.js';

const GODMODE_SKILL: SkillDefinition = {
  name: 'godmode',
  description:
    'Engineering skills pipeline for AI-assisted development. Provides ' +
    'problem analysis, code generation, debugging analysis, test planning, ' +
    'and deployment planning. Run individual phases or the full pipeline.',
  version: '1.0.0',
  author: 'MIMO 3.0',
  dependencies: [],
  tags: [
    'engineering', 'problem-solving', 'code-generation', 'debugging',
    'testing', 'deployment', 'godmode', 'pipeline', 'development',
    'best-practices', 'refactoring',
  ],
  content: `
## GodMode Engineering Skills Pipeline

Five-phase engineering pipeline for AI-assisted development.

### Phases

| Phase | Description | Output |
|-------|-------------|--------|
| 1. Problem Analysis | Break down complex problems | Root cause, sub-problems, approach |
| 2. Code Generation | Generate code with best practices | Files, structure, dependencies |
| 3. Debugging | Analyze errors and suggest fixes | Root cause, fixes, prevention |
| 4. Test Planning | Generate comprehensive test plans | Test categories, cases, CI setup |
| 5. Deployment Planning | Create deployment strategies | Steps, rollback, monitoring |

### Usage

\`\`\`typescript
import { runEngineeringPipeline } from '@optimus/skills-engine';

// Full pipeline
const result = runEngineeringPipeline(
  'Implement user authentication with OAuth2',
  {
    language: 'typescript',
    framework: 'express',
    projectType: 'api',
    strictness: 'strict',
    includePatterns: true,
    includeSecurityReview: true,
  },
  { codeRequest: true }
);

// Individual phases
import { analyzeProblem, generateCode, planTests } from '@optimus/skills-engine';
const analysis = analyzeProblem('Database connection timeout after 30s');
const tests = planTests('user-auth-module', 'typescript');
\`\`\`

### Configuration

- \`language\`: Target programming language
- \`framework\`: Framework or library context
- \`projectType\`: web, api, cli, library, mobile
- \`strictness\`: strict, moderate, relaxed
- \`includePatterns\`: Apply design patterns
- \`includeSecurityReview\`: Security analysis phase
  `,
  entryPoint: 'godmode:pipeline',
};

/**
 * Register the GodMode skill in the given registry
 */
export function registerGodModeSkill(registry: SkillRegistry): void {
  registry.register(GODMODE_SKILL);
}

export { GODMODE_SKILL };
