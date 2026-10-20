/**
 * OutputAssembler — File-Native Output Generation (Phase 3.5)
 *
 * After the quality check gates pass, the OutputAssembler takes the
 * synthesized, fact-checked, quality-scored result and produces
 * structured output data suitable for file generation in multiple formats:
 *
 * - **Markdown** → Rich text with formatting, tables, code blocks
 * - **PDF Data** → Structured content data for PDF rendering
 * - **DOCX Data** → Structured content data for DOCX rendering
 * - **XLSX Data** → Tabular data for spreadsheet rendering
 *
 * This is the final step in the synthesis pipeline — transforming the
 * abstract aggregated output into concrete, file-ready content.
 *
 * Architecture:
 * - Core content assembly is format-agnostic (produces AssembledDocument)
 * - Format-specific renderers (MarkdownRenderer, etc.) convert to target format
 * - Extensible: add new renderers without modifying core logic
 */

import {
  EventBus,
  globalEventBus,
} from '@optimus/core';
import type { FanOutResult } from './fan-out-dispatcher.js';
import type { AggregationSummary } from './result-aggregator.js';

// =============================================================================
// Types
// =============================================================================

export type OutputFormat = 'markdown' | 'html' | 'json' | 'text';

export interface OutputAssemblerConfig {
  /** Default output format */
  defaultFormat: OutputFormat;
  /** Include metadata in output (scores, provenance, timing) */
  includeMetadata: boolean;
  /** Max heading depth for markdown output */
  headingDepth: number;
  /** Whether to emit events */
  emitEvents: boolean;
}

export interface AssembledDocument {
  /** Document title */
  title: string;
  /** Timestamp of assembly */
  createdAt: string;
  /** Content sections */
  sections: DocumentSection[];
  /** Metadata about the assembly process */
  metadata: DocumentMetadata;
}

export interface DocumentSection {
  /** Section heading */
  heading: string;
  /** Heading level (1-6) */
  level: number;
  /** Section content (array of content blocks) */
  content: ContentBlock[];
  /** Subsections */
  subsections?: DocumentSection[];
}

export type ContentBlock =
  | { type: 'text'; value: string; style?: 'normal' | 'bold' | 'italic' | 'code' }
  | { type: 'code'; value: string; language?: string }
  | { type: 'list'; items: string[]; ordered: boolean }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'divider' }
  | { type: 'quote'; value: string; source?: string }
  | { type: 'heading'; value: string; level: number };

export interface DocumentMetadata {
  /** Source tasks count */
  outputCount: number;
  /** Whether duplicates were removed */
  duplicatesRemoved: number;
  /** Aggregation strategy used */
  strategy: string;
  /** Quality score if available */
  qualityScore?: number;
  /** Fact-check verification score if available */
  verificationScore?: number;
  /** Contradictions found */
  contradictionsFound?: number;
  /** Contradictions resolved */
  contradictionsResolved?: number;
  /** Processing time */
  processingTimeMs: number;
}

// =============================================================================
// Default Config
// =============================================================================

const DEFAULT_CONFIG: OutputAssemblerConfig = {
  defaultFormat: 'markdown',
  includeMetadata: true,
  headingDepth: 3,
  emitEvents: true,
};

// =============================================================================
// OutputAssembler
// =============================================================================

export class OutputAssembler {
  private config: OutputAssemblerConfig;

  constructor(config?: Partial<OutputAssemblerConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Assemble a final document from the aggregated output and metadata.
   *
   * @param output - The synthesized, aggregated output object
   * @param metadata - Assembly metadata (scores, counts, timing)
   * @returns An AssembledDocument with sections and content blocks
   */
  assemble(
    output: Record<string, unknown>,
    metadata: Partial<DocumentMetadata> & { title?: string }
  ): AssembledDocument {
    const startTime = Date.now();

    const sections = this.buildSections(output, metadata.title || 'Synthesis Report');
    const meta: DocumentMetadata = {
      outputCount: metadata.outputCount ?? 0,
      duplicatesRemoved: metadata.duplicatesRemoved ?? 0,
      strategy: metadata.strategy ?? 'concatenate',
      qualityScore: metadata.qualityScore,
      verificationScore: metadata.verificationScore,
      contradictionsFound: metadata.contradictionsFound,
      contradictionsResolved: metadata.contradictionsResolved,
      processingTimeMs: Date.now() - startTime + (metadata.processingTimeMs ?? 0),
    };

    const doc: AssembledDocument = {
      title: metadata.title || 'Synthesis Report',
      createdAt: new Date().toISOString(),
      sections,
      metadata: meta,
    };

    return doc;
  }

  /**
   * Render an AssembledDocument to the specified output format.
   */
  render(
    doc: AssembledDocument,
    format?: OutputFormat
  ): string {
    const fmt = format || this.config.defaultFormat;

    switch (fmt) {
      case 'markdown':
        return this.renderMarkdown(doc);
      case 'html':
        return this.renderHtml(doc);
      case 'json':
        return JSON.stringify(doc, null, 2);
      case 'text':
        return this.renderText(doc);
      default:
        return this.renderMarkdown(doc);
    }
  }

  /**
   * Convenience: assemble + render in one call.
   */
  assembleAndRender(
    output: Record<string, unknown>,
    metadata: Partial<DocumentMetadata> & { title?: string },
    format?: OutputFormat
  ): string {
    const doc = this.assemble(output, metadata);
    return this.render(doc, format);
  }

  /**
   * Update configuration at runtime
   */
  updateConfig(update: Partial<OutputAssemblerConfig>): void {
    this.config = { ...this.config, ...update };
  }

  /**
   * Get current configuration
   */
  getConfig(): OutputAssemblerConfig {
    return { ...this.config };
  }

  // =========================================================================
  // Private: Section Builder
  // =========================================================================

  /**
   * Build document sections from the aggregated output object.
   * Intelligently handles different output shapes:
   * - Top-level keys → sections
   * - 'content' or 'text' keys → body text
   * - Arrays → lists or tables
   * - Nested objects → subsections
   */
  private buildSections(
    output: Record<string, unknown>,
    title: string
  ): DocumentSection[] {
    const sections: DocumentSection[] = [];

    // Build an executive summary from the merged content
    const contentBlocks: ContentBlock[] = [];
    let hasBody = false;

    for (const [key, value] of Object.entries(output)) {
      // Skip metadata keys (prefixed with _)
      if (key.startsWith('_')) continue;

      // Special handling for known keys
      if (key === 'title' || key === 'content' || key === 'text' || key === 'synthesis') {
        if (typeof value === 'string') {
          contentBlocks.push(...this.textToBlocks(value));
          hasBody = true;
        }
        continue;
      }

      // Array values
      if (Array.isArray(value)) {
        sections.push(this.buildListSection(key, value));
        continue;
      }

      // Object values (nested)
      if (typeof value === 'object' && value !== null) {
        sections.push(this.buildObjectSection(key, value as Record<string, unknown>));
        continue;
      }

      // Scalar values
      if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
        contentBlocks.push({
          type: 'text',
          value: `${key}: ${String(value)}`,
        });
        hasBody = true;
      }
    }

    // Executive summary as first section
    if (contentBlocks.length > 0) {
      sections.unshift({
        heading: 'Executive Summary',
        level: 1,
        content: contentBlocks,
      });
    }

    // If we only got metadata back, create a simple content section
    if (sections.length === 0) {
      sections.push({
        heading: title,
        level: 1,
        content: [{ type: 'text', value: 'No structured content available.' }],
      });
    }

    return sections;
  }

  /**
   * Build a section from an array value
   */
  private buildListSection(key: string, value: unknown[]): DocumentSection {
    // Check if items are objects (table potential)
    if (value.length > 0 && typeof value[0] === 'object' && value[0] !== null) {
      return this.buildTableSection(key, value);
    }

    return {
      heading: this.humanizeKey(key),
      level: 2,
      content: [
        {
          type: 'list',
          items: value.map(v => typeof v === 'string' ? v : JSON.stringify(v)),
          ordered: false,
        },
      ],
    };
  }

  /**
   * Build a section from an object value
   */
  private buildObjectSection(
    key: string,
    value: Record<string, unknown>
  ): DocumentSection {
    const blocks: ContentBlock[] = [];
    const subsections: DocumentSection[] = [];

    for (const [k, v] of Object.entries(value)) {
      if (k.startsWith('_')) continue;

      if (Array.isArray(v)) {
        subsections.push(this.buildListSection(k, v));
      } else if (typeof v === 'object' && v !== null) {
        subsections.push(this.buildObjectSection(k, v as Record<string, unknown>));
      } else {
        blocks.push({
          type: 'text',
          value: `**${this.humanizeKey(k)}:** ${String(v)}`,
          style: 'normal',
        });
      }
    }

    return {
      heading: this.humanizeKey(key),
      level: 2,
      content: blocks,
      subsections: subsections.length > 0 ? subsections : undefined,
    };
  }

  /**
   * Try to build a table section from an array of objects
   */
  private buildTableSection(key: string, items: unknown[]): DocumentSection {
    const objects = items.filter(
      (i): i is Record<string, unknown> =>
        typeof i === 'object' && i !== null && !Array.isArray(i)
    );

    if (objects.length === 0) {
      return this.buildListSection(key, items);
    }

    // Collect all unique keys
    const headers = [...new Set(objects.flatMap(Object.keys))].filter(k => !k.startsWith('_'));
    const rows = objects.map(obj => headers.map(h => String(obj[h] ?? '')));

    return {
      heading: this.humanizeKey(key),
      level: 2,
      content: [
        { type: 'table', headers, rows },
      ],
    };
  }

  // =========================================================================
  // Private: Renderers
  // =========================================================================

  /**
   * Markdown renderer
   */
  private renderMarkdown(doc: AssembledDocument): string {
    const lines: string[] = [];

    // Title
    lines.push(`# ${doc.title}`);
    lines.push('');

    // Metadata banner
    if (this.config.includeMetadata) {
      lines.push(`> **Generated:** ${doc.createdAt}`);
      if (doc.metadata.outputCount > 0) {
        lines.push(`> **Sources:** ${doc.metadata.outputCount} output(s) | **Dedup:** ${doc.metadata.duplicatesRemoved} removed | **Strategy:** ${doc.metadata.strategy}`);
      }
      if (doc.metadata.qualityScore !== undefined) {
        lines.push(`> **Quality Score:** ${doc.metadata.qualityScore.toFixed(1)}/5`);
      }
      if (doc.metadata.verificationScore !== undefined) {
        lines.push(`> **Verification Score:** ${(doc.metadata.verificationScore * 100).toFixed(0)}% | **Contradictions:** ${doc.metadata.contradictionsFound ?? 0} found, ${doc.metadata.contradictionsResolved ?? 0} resolved`);
      }
      lines.push('');
      lines.push('---');
      lines.push('');
    }

    // Sections
    for (const section of doc.sections) {
      this.renderSectionMarkdown(section, lines);
    }

    return lines.join('\n');
  }

  private renderSectionMarkdown(section: DocumentSection, lines: string[]): void {
    const level = Math.min(section.level, this.config.headingDepth);
    lines.push(`${'#'.repeat(level)} ${section.heading}`);
    lines.push('');

    for (const block of section.content) {
      this.renderBlockMarkdown(block, lines);
    }

    // Render subsections
    if (section.subsections) {
      for (const sub of section.subsections) {
        this.renderSectionMarkdown(
          { ...sub, level: Math.min(sub.level + 1, this.config.headingDepth) },
          lines
        );
      }
    }
  }

  private renderBlockMarkdown(block: ContentBlock, lines: string[]): void {
    switch (block.type) {
      case 'text':
        if (block.style === 'bold') {
          lines.push(`**${block.value}**`);
        } else if (block.style === 'italic') {
          lines.push(`*${block.value}*`);
        } else if (block.style === 'code') {
          lines.push(`\`${block.value}\``);
        } else {
          lines.push(block.value);
        }
        lines.push('');
        break;

      case 'code':
        lines.push('```' + (block.language || ''));
        lines.push(block.value);
        lines.push('```');
        lines.push('');
        break;

      case 'list':
        for (const item of block.items) {
          lines.push(block.ordered ? `1. ${item}` : `- ${item}`);
        }
        lines.push('');
        break;

      case 'table':
        if (block.headers.length > 0) {
          lines.push('| ' + block.headers.join(' | ') + ' |');
          lines.push('| ' + block.headers.map(() => '---').join(' | ') + ' |');
          for (const row of block.rows) {
            lines.push('| ' + row.join(' | ') + ' |');
          }
          lines.push('');
        }
        break;

      case 'divider':
        lines.push('---');
        lines.push('');
        break;

      case 'quote':
        lines.push('> ' + block.value);
        if (block.source) lines.push('> — *' + block.source + '*');
        lines.push('');
        break;

      case 'heading':
        lines.push(`${'#'.repeat(block.level)} ${block.value}`);
        lines.push('');
        break;
    }
  }

  /**
   * HTML renderer
   */
  private renderHtml(doc: AssembledDocument): string {
    const parts: string[] = [];
    parts.push('<!DOCTYPE html>');
    parts.push('<html><head>');
    parts.push(`<meta charset="utf-8"><title>${doc.title}</title>`);
    parts.push('<style>body{font-family:system-ui,sans-serif;max-width:800px;margin:2rem auto;padding:0 1rem;line-height:1.6}');
    parts.push('h1,h2,h3{color:#1a1a2e}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ddd;padding:8px;text-align:left}th{background:#f5f5f5}code{background:#f4f4f4;padding:2px 4px;border-radius:3px}pre{background:#f4f4f4;padding:1rem;overflow-x:auto}blockquote{border-left:3px solid #ccc;margin-left:0;padding-left:1rem;color:#666}');
    parts.push('</style></head><body>');

    parts.push(`<h1>${doc.title}</h1>`);

    if (this.config.includeMetadata) {
      parts.push(`<p><small>Generated: ${doc.createdAt}</small></p>`);
      if (doc.metadata.outputCount > 0) {
        parts.push(`<p><small>Sources: ${doc.metadata.outputCount} outputs | Dedup: ${doc.metadata.duplicatesRemoved} removed | Strategy: ${doc.metadata.strategy}</small></p>`);
      }
      if (doc.metadata.qualityScore !== undefined) {
        parts.push(`<p><small>Quality Score: ${doc.metadata.qualityScore.toFixed(1)}/5</small></p>`);
      }
      parts.push('<hr>');
    }

    for (const section of doc.sections) {
      this.renderSectionHtml(section, parts);
    }

    parts.push('</body></html>');
    return parts.join('\n');
  }

  private renderSectionHtml(section: DocumentSection, parts: string[]): void {
    const level = Math.min(section.level, 6);
    parts.push(`<h${level}>${section.heading}</h${level}>`);

    for (const block of section.content) {
      this.renderBlockHtml(block, parts);
    }

    if (section.subsections) {
      for (const sub of section.subsections) {
        this.renderSectionHtml({ ...sub, level: Math.min(sub.level + 1, 6) }, parts);
      }
    }
  }

  private renderBlockHtml(block: ContentBlock, parts: string[]): void {
    switch (block.type) {
      case 'text': {
        let text = block.value;
        if (block.style === 'bold') text = `<strong>${text}</strong>`;
        else if (block.style === 'italic') text = `<em>${text}</em>`;
        else if (block.style === 'code') text = `<code>${text}</code>`;
        parts.push(`<p>${text}</p>`);
        break;
      }
      case 'code':
        parts.push(`<pre><code${block.language ? ` class="language-${block.language}"` : ''}>${block.value}</code></pre>`);
        break;
      case 'list': {
        const tag = block.ordered ? 'ol' : 'ul';
        parts.push(`<${tag}>`);
        for (const item of block.items) {
          parts.push(`  <li>${item}</li>`);
        }
        parts.push(`</${tag}>`);
        break;
      }
      case 'table': {
        parts.push('<table><thead><tr>');
        for (const h of block.headers) parts.push(`<th>${h}</th>`);
        parts.push('</tr></thead><tbody>');
        for (const row of block.rows) {
          parts.push('<tr>');
          for (const cell of row) parts.push(`<td>${cell}</td>`);
          parts.push('</tr>');
        }
        parts.push('</tbody></table>');
        break;
      }
      case 'divider':
        parts.push('<hr>');
        break;
      case 'quote':
        parts.push(`<blockquote><p>${block.value}</p>${block.source ? `<footer>— ${block.source}</footer>` : ''}</blockquote>`);
        break;
      case 'heading':
        parts.push(`<h${block.level}>${block.value}</h${block.level}>`);
        break;
    }
  }

  /**
   * Plain text renderer (strips formatting)
   */
  private renderText(doc: AssembledDocument): string {
    const lines: string[] = [];
    lines.push(doc.title);
    lines.push('='.repeat(doc.title.length));
    lines.push('');

    for (const section of doc.sections) {
      this.renderSectionText(section, lines);
    }

    return lines.join('\n');
  }

  private renderSectionText(section: DocumentSection, lines: string[]): void {
    const pad = '  '.repeat(section.level - 1);
    lines.push(`${pad}${section.heading}`);

    for (const block of section.content) {
      switch (block.type) {
        case 'text':
          lines.push(`${pad}  ${block.value}`);
          break;
        case 'list':
          for (const item of block.items) {
            lines.push(`${pad}  - ${item}`);
          }
          break;
        case 'table':
          if (block.headers.length > 0) {
            lines.push(`${pad}  ${block.headers.join(' | ')}`);
            lines.push(`${pad}  ${block.headers.map(() => '---').join(' | ')}`);
            for (const row of block.rows) {
              lines.push(`${pad}  ${row.join(' | ')}`);
            }
          }
          break;
        case 'divider':
          lines.push(`${pad}  ---`);
          break;
        case 'quote':
          lines.push(`${pad}  > ${block.value}`);
          break;
        case 'code':
          lines.push(`${pad}  [Code block: ${block.language || 'text'}]`);
          break;
        case 'heading':
          break; // Handled by section heading
      }
    }
    lines.push('');

    if (section.subsections) {
      for (const sub of section.subsections) {
        this.renderSectionText(sub, lines);
      }
    }
  }

  // =========================================================================
  // Private: Text Parsing
  // =========================================================================

  /**
   * Parse a text string into content blocks (handling markdown-like formatting)
   */
  private textToBlocks(text: string): ContentBlock[] {
    const blocks: ContentBlock[] = [];
    const paragraphs = text.split(/\n\n+/).filter(Boolean);

    for (const para of paragraphs) {
      const trimmed = para.trim();

      // Code block
      if (trimmed.startsWith('```')) {
        const lines = trimmed.split('\n');
        const lang = lines[0].replace('```', '').trim();
        const code = lines.slice(1, lines[lines.length - 1] === '```' ? -1 : undefined).join('\n');
        blocks.push({ type: 'code', value: code, language: lang || undefined });
        continue;
      }

      // List
      if (/^[-*]\s/.test(trimmed) || /^\d+\.\s/.test(trimmed)) {
        const items = trimmed.split('\n').map(l => l.replace(/^[-*\d]+\.\s+/, '')).filter(Boolean);
        blocks.push({ type: 'list', items, ordered: /^\d+\.\s/.test(trimmed) });
        continue;
      }

      // Table
      if (trimmed.includes('|') && trimmed.includes('\n')) {
        const lines = trimmed.split('\n');
        const headers = lines[0].split('|').map(h => h.trim()).filter(Boolean);
        const rows = lines.slice(2).map(l =>
          l.split('|').map(c => c.trim()).filter(Boolean)
        ).filter(r => r.length > 0);
        if (headers.length > 0) {
          blocks.push({ type: 'table', headers, rows });
          continue;
        }
      }

      // Default: text paragraph
      blocks.push({ type: 'text', value: trimmed });
    }

    return blocks;
  }

  /**
   * Convert a camelCase or snake_case key to human-readable form
   */
  private humanizeKey(key: string): string {
    return key
      .replace(/_/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
      .replace(/^\w/, c => c.toUpperCase());
  }

  private async emitEvent(type: string, data: Record<string, unknown>): Promise<void> {
    if (!this.config.emitEvents) return;
    try {
      await globalEventBus.emit(
        EventBus.createEvent(type as any, 'output-assembler', data)
      );
    } catch {
      // Best-effort
    }
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createOutputAssembler(config?: Partial<OutputAssemblerConfig>): OutputAssembler {
  return new OutputAssembler(config);
}
