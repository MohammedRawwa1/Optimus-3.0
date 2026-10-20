import { SkillRegistry, SkillDefinition } from '../../skill-registry.js';

const BRAND_GUIDELINES_SKILL: SkillDefinition = {
  name: 'brand-guidelines',
  description: 'Create comprehensive brand guidelines including logo usage, color palettes, typography, voice and tone, imagery guidelines, and brand asset management.',
  version: '1.0.0',
  author: 'MIMO 2.6 (from skills-main)',
  dependencies: [],
  tags: ['brand', 'guidelines', 'design-system', 'branding', 'style-guide'],
  content: `## Brand Guidelines Skill
Create professional brand guidelines:
- Logo usage, clear space, and variations
- Color palette with hex/RGB/CMYK values
- Typography system with hierarchy
- Voice and tone guidelines
- Imagery and iconography standards
- Brand asset templates and management
- Application guidelines (print, digital, social)
- Brand governance and approval process`,
  entryPoint: 'brand-guidelines:create',
};

export function registerBrandGuidelinesSkill(registry: SkillRegistry): void { registry.register(BRAND_GUIDELINES_SKILL); }
export { BRAND_GUIDELINES_SKILL };
