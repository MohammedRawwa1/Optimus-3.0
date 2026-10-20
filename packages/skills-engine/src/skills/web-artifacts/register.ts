import { SkillRegistry, SkillDefinition } from '../../skill-registry.js';

const WEB_ARTIFACTS_SKILL: SkillDefinition = {
  name: 'web-artifacts',
  description: 'Build sophisticated web artifacts, interactive demos, component galleries, and live previews using HTML, CSS, JavaScript, and popular frameworks.',
  version: '1.0.0',
  author: 'MIMO 2.6 (from skills-main)',
  dependencies: [],
  tags: ['web', 'artifacts', 'interactive', 'demo', 'components', 'prototyping'],
  content: `## Web Artifacts Builder Skill
Create interactive web artifacts:
- Single-page interactive demos
- Component galleries and showcases
- Data visualization dashboards
- Prototypes and proof-of-concepts
- Embeddable widgets and tools
- Interactive documentation
- Live coding playgrounds
- Framework-specific artifacts (React, Vue, Svelte)`,
  entryPoint: 'web-artifacts:build',
};

export function registerWebArtifactsSkill(registry: SkillRegistry): void { registry.register(WEB_ARTIFACTS_SKILL); }
export { WEB_ARTIFACTS_SKILL };
