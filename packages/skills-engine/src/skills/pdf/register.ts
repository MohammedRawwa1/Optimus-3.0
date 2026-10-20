import { SkillRegistry, SkillDefinition } from '../../skill-registry.js';

const PDF_SKILL: SkillDefinition = {
  name: 'pdf',
  description: 'Generate, parse, and manipulate PDF documents with text extraction, form filling, document merging, and digital signatures.',
  version: '1.0.0',
  author: 'MIMO 2.6 (from skills-main)',
  dependencies: [],
  tags: ['pdf', 'document-processing', 'generation', 'extraction'],
  content: `## PDF Skill
Create and manipulate PDF documents including:
- PDF generation with text, images, and formatting
- Text extraction and content parsing
- Form filling and field manipulation
- Document merging and splitting
- Digital signatures and security
- OCR and image-based PDF processing
- Page manipulation (reorder, rotate, delete)`,
  entryPoint: 'pdf:generate',
};

export function registerPdfSkill(registry: SkillRegistry): void { registry.register(PDF_SKILL); }
export { PDF_SKILL };
