/**
 * Humanizer Skill — Data-to-Human-Readable Format Converter
 *
 * Converts raw data, code outputs, and structured information into
 * human-readable formats. Supports multiple output styles including
 * natural language summaries, formatted reports, visualizations,
 * and conversational responses.
 */

export {
  humanizeData,
  humanizeCodeOutput,
  humanizeMetrics,
  humanizeError,
  summarizeJson,
  formatTable,
  toNaturalLanguage,
  toNarrative,
  toExecutiveSummary,
  toMarkdownReport,
} from './humanizer.js';

export type {
  HumanizerInput,
  HumanizerOutput,
  HumanizerOptions,
  OutputFormat,
  Tone,
} from './humanizer.js';
