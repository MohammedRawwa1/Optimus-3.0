import { SkillRegistry, SkillDefinition } from '../../skill-registry.js';

const FRONTEND_DESIGN_SKILL: SkillDefinition = {
  name: 'frontend-design',
  description: 'Design and implement beautiful, responsive frontend UI with modern CSS, animations, and component architecture. Covers layouts, typography, color systems, and interactive elements.',
  version: '1.0.0',
  author: 'MIMO 2.6 (from skills-main)',
  dependencies: [],
  tags: ['frontend', 'design', 'css', 'ui', 'responsive', 'animations'],
  content: `## Frontend Design Skill
Create stunning frontend designs:
- Responsive layouts with CSS Grid and Flexbox
- Design systems with consistent tokens
- Animations and transitions with CSS/JS
- Component architecture and composition
- Color theory and accessible palettes
- Typography systems and hierarchy
- Dark mode and theme switching
- Form design and interaction patterns
- Loading states and error handling UI`,
  entryPoint: 'frontend-design:create',
};

export function registerFrontendDesignSkill(registry: SkillRegistry): void { registry.register(FRONTEND_DESIGN_SKILL); }
export { FRONTEND_DESIGN_SKILL };
