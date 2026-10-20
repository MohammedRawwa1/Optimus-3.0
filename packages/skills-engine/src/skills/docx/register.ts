/**
 * DOCX Skill Registration — Adapted from skills-main/docx
 */
import { SkillRegistry, SkillDefinition } from '../../skill-registry.js';

const DOCX_SKILL: SkillDefinition = {
  name: 'docx',
  description: 'Generate, edit, and format Microsoft Word (.docx) documents with full control over styles, tables, images, headers, footers, and formatting. Use when users need to create professional Word documents, reports, contracts, or formatted text output.',
  version: '1.0.0',
  author: 'MIMO 2.6 (from skills-main)',
  dependencies: [],
  tags: ['document-generation', 'word', 'docx', 'office', 'formatting'],
  content: `## DOCX Skill
Create professional Word documents with:
- Custom styles, fonts, colors, and formatting
- Tables with merged cells, borders, and styling
- Images with positioning and sizing
- Headers, footers, page numbers
- Sections with different layouts
- Templates and mail merge
- Bullet/numbered lists, hyperlinks
- Bookmarks and cross-references`,
  entryPoint: 'docx:generate',
};

export function registerDocxSkill(registry: SkillRegistry): void {
  registry.register(DOCX_SKILL);
}
export { DOCX_SKILL };
