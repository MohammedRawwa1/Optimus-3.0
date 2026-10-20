/**
 * Humanizer Skill Registration
 *
 * Registers the Humanizer skill with the SkillRegistry so it can be
 * discovered and executed via the skills-engine.
 */

import { SkillRegistry, SkillDefinition } from '../../skill-registry.js';

const HUMANIZER_SKILL: SkillDefinition = {
  name: 'humanizer',
  description:
    'Converts raw data, code outputs, and structured information into ' +
    'human-readable formats. Supports natural language summaries, formatted ' +
    'reports, executive summaries, tables, and more.',
  version: '1.0.0',
  author: 'MIMO 2.6',
  dependencies: [],
  tags: [
    'humanizer', 'data-formatting', 'natural-language', 'reporting',
    'presentation', 'summarization', 'visualization', 'communication',
  ],
  content: `
## Humanizer Skill

Converts raw structured/unstructured data into human-readable formats.

### Capabilities

| Capability | Description | Example |
|-----------|-------------|---------|
| Natural Language | Converts data to readable sentences | "There are 42 active agents with 98.5% uptime" |
| Executive Summary | High-level summary of key points | Bullet points of critical metrics |
| Markdown Report | Full formatted report | Multi-section report with headers |
| Table Format | Structured table output | Markdown tables, CSV |
| Error Humanization | Friendly error messages | "The API request failed because..." |
| Code Output | Format code execution results | Syntax-highlighted output |
| Metrics | Format performance numbers | "Response time: 1.2s (P95: 2.8s)" |

### Usage

\`\`\`typescript
import { humanizeData, toExecutiveSummary } from '@optimus/skills-engine';

// Basic usage
const result = humanizeData({
  data: { activeAgents: 6, uptime: 0.985, tasksCompleted: 127 },
  title: 'System Overview',
  options: { format: 'executive-summary' }
});

// Direct helpers
const summary = toExecutiveSummary(systemMetrics);
const report = toMarkdownReport(analytics, 'Monthly Report');
\`\`\`

### Output Formats

- \`natural-language\` — Conversational, sentence-based output
- \`narrative\` — Story-like flowing description
- \`executive-summary\` — Condensed key points
- \`markdown-report\` — Multi-section document
- \`table\` — Structured tabular format
- \`bullet-points\` — Quick scannable list

### Tones

- \`professional\` — Balanced, clear communication
- \`casual\` — Relaxed, approachable
- \`technical\` — Detail-oriented with terminology
- \`simplified\` — Easy to understand, non-technical
- \`enthusiastic\` — Energetic and positive
- \`formal\` — Structured and official
  `,
  entryPoint: 'humanizer:convert',
};

/**
 * Register the Humanizer skill in the given registry
 */
export function registerHumanizerSkill(registry: SkillRegistry): void {
  registry.register(HUMANIZER_SKILL);
}

export { HUMANIZER_SKILL };
