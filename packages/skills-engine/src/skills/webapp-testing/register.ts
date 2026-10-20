import { SkillRegistry, SkillDefinition } from '../../skill-registry.js';

const WEBAPP_TESTING_SKILL: SkillDefinition = {
  name: 'webapp-testing',
  description: 'Comprehensive web application testing including unit tests, integration tests, E2E testing, accessibility audits, performance testing, and test automation setup.',
  version: '1.0.0',
  author: 'MIMO 2.6 (from skills-main)',
  dependencies: [],
  tags: ['testing', 'webapp', 'e2e', 'unit-test', 'integration', 'accessibility'],
  content: `## WebApp Testing Skill
Test web applications thoroughly:
- Unit tests with Vitest/Jest
- Integration tests for API and services
- E2E tests with Playwright/Cypress
- Accessibility audits (a11y)
- Performance and load testing
- Visual regression testing
- Test coverage analysis
- CI/CD pipeline integration
- Mock service configuration`,
  entryPoint: 'webapp-testing:test',
};

export function registerWebappTestingSkill(registry: SkillRegistry): void { registry.register(WEBAPP_TESTING_SKILL); }
export { WEBAPP_TESTING_SKILL };
