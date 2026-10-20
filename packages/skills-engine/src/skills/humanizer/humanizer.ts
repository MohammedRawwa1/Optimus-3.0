/**
 * Humanizer — Converts raw data into human-readable formats
 *
 * Features:
 * - Natural language summaries from structured data
 * - Code output humanization (errors, logs, results)
 * - Metrics and KPI formatting
 * - Table generation
 * - Executive summaries
 * - Narrative generation
 * - Error message humanization
 * - Markdown report generation
 */

// =============================================================================
// Types
// =============================================================================

export type OutputFormat =
  | 'natural-language'
  | 'narrative'
  | 'executive-summary'
  | 'markdown-report'
  | 'table'
  | 'bullet-points'
  | 'conversational';

export type Tone =
  | 'professional'
  | 'casual'
  | 'conversational'
  | 'technical'
  | 'simplified'
  | 'enthusiastic'
  | 'formal';

export interface HumanizerOptions {
  format?: OutputFormat;
  tone?: Tone;
  maxLength?: number;
  includeMetadata?: boolean;
  includeTimestamps?: boolean;
  locale?: string;
}

export interface HumanizerInput {
  data: unknown;
  title?: string;
  context?: string;
  options?: HumanizerOptions;
}

export interface HumanizerOutput {
  text: string;
  format: OutputFormat;
  tone: Tone;
  length: number;
  wordCount: number;
  metadata?: Record<string, unknown>;
}

// =============================================================================
// Default Options
// =============================================================================

const DEFAULT_OPTIONS: Required<HumanizerOptions> = {
  format: 'natural-language',
  tone: 'professional',
  maxLength: 2000,
  includeMetadata: false,
  includeTimestamps: true,
  locale: 'en-US',
};

// =============================================================================
// Main Humanizer Function
// =============================================================================

export function humanizeData(input: HumanizerInput): HumanizerOutput {
  const opts = { ...DEFAULT_OPTIONS, ...input.options } as Required<HumanizerOptions>;
  const text = formatByType(input.data, opts, input.title, input.context);
  const truncated = text.length > opts.maxLength
    ? text.slice(0, opts.maxLength) + '...'
    : text;

  return {
    text: truncated,
    format: opts.format,
    tone: opts.tone,
    length: truncated.length,
    wordCount: truncated.split(/\s+/).length,
    metadata: opts.includeMetadata ? {
      title: input.title,
      context: input.context,
      timestamp: new Date().toISOString(),
      dataType: typeof input.data,
      isArray: Array.isArray(input.data),
    } : undefined,
  };
}

export function humanizeCodeOutput(
  output: string,
  language?: string,
  options?: HumanizerOptions
): HumanizerOutput {
  return humanizeData({
    data: output,
    title: language ? `${language} Output` : 'Code Output',
    context: 'code-execution',
    options: { format: 'natural-language', tone: 'technical', ...options },
  });
}

export function humanizeMetrics(
  metrics: Record<string, number | string>,
  title?: string,
  options?: HumanizerOptions
): HumanizerOutput {
  return humanizeData({
    data: metrics,
    title: title || 'Performance Metrics',
    context: 'metrics',
    options: { format: 'executive-summary', ...options },
  });
}

export function humanizeError(
  error: Error | string,
  context?: string,
  options?: HumanizerOptions
): HumanizerOutput {
  const message = typeof error === 'string' ? error : error.message;
  return humanizeData({
    data: message,
    title: 'Error',
    context: context || 'error',
    options: { format: 'natural-language', tone: 'simplified', ...options },
  });
}

export function summarizeJson(
  json: Record<string, unknown>,
  title?: string,
  options?: HumanizerOptions
): HumanizerOutput {
  return humanizeData({
    data: json,
    title: title || 'Data Summary',
    context: 'json-summary',
    options: { format: 'bullet-points', ...options },
  });
}

export function formatTable(
  headers: string[],
  rows: string[][],
  title?: string,
  options?: HumanizerOptions
): HumanizerOutput {
  const tableData = { headers, rows };
  return humanizeData({
    data: tableData,
    title: title || 'Data Table',
    context: 'table',
    options: { format: 'table', ...options },
  });
}

export function toNaturalLanguage(
  data: unknown,
  context?: string,
  options?: HumanizerOptions
): HumanizerOutput {
  return humanizeData({
    data,
    context,
    options: { format: 'natural-language', ...options },
  });
}

export function toNarrative(
  data: unknown,
  title?: string,
  options?: HumanizerOptions
): HumanizerOutput {
  return humanizeData({
    data,
    title,
    options: { format: 'narrative', ...options },
  });
}

export function toExecutiveSummary(
  data: unknown,
  title?: string,
  options?: HumanizerOptions
): HumanizerOutput {
  return humanizeData({
    data,
    title: title || 'Executive Summary',
    context: 'executive-summary',
    options: { format: 'executive-summary', tone: 'formal', ...options },
  });
}

export function toMarkdownReport(
  data: unknown,
  title?: string,
  options?: HumanizerOptions
): HumanizerOutput {
  return humanizeData({
    data,
    title: title || 'Report',
    options: { format: 'markdown-report', ...options },
  });
}

// =============================================================================
// Internal Formatting Logic
// =============================================================================

function formatByType(
  data: unknown,
  opts: Required<HumanizerOptions>,
  title?: string,
  context?: string
): string {
  if (data === null || data === undefined) return formatEmpty(opts, context);
  if (typeof data === 'string') return formatString(data, opts, title, context);
  if (typeof data === 'number') return formatNumber(data, opts, context);
  if (typeof data === 'boolean') return formatBoolean(data, opts);
  if (Array.isArray(data)) return formatArray(data, opts, title, context);
  if (typeof data === 'object') return formatObject(data as Record<string, unknown>, opts, title, context);
  return formatString(String(data), opts, title, context);
}

function formatEmpty(opts: Required<HumanizerOptions>, context?: string): string {
  switch (opts.format) {
    case 'natural-language':
    case 'conversational':
      return context === 'error' ? 'No error information available.' : 'No data available.';
    case 'executive-summary':
      return '**Summary:** No data was provided for analysis.';
    case 'bullet-points':
      return '- No data available';
    default:
      return 'No data';
  }
}

function formatString(
  str: string,
  opts: Required<HumanizerOptions>,
  title?: string,
  context?: string
): string {
  // Detect if this is JSON
  try {
    const parsed = JSON.parse(str);
    if (typeof parsed === 'object') {
      return formatObject(parsed, opts, title, context);
    }
  } catch {
    // Not JSON, proceed as plain text
  }

  // Detect if this is a code/error output
  if (context === 'code-execution' || context === 'error') {
    return formatCodeOutput(str, opts, title);
  }

  return formatPlainText(str, opts, title);
}

function formatNumber(num: number, opts: Required<HumanizerOptions>, context?: string): string {
  const formatted = num.toLocaleString(opts.locale);
  if (context === 'metrics') {
    return formatMetrics({ value: num }, opts);
  }
  switch (opts.format) {
    case 'natural-language':
      return `The value is ${formatted}.`;
    case 'executive-summary':
      return `**Key Metric:** ${formatted}`;
    case 'conversational':
      return `That comes out to ${formatted}.`;
    default:
      return formatted;
  }
}

function formatBoolean(bool: boolean, opts: Required<HumanizerOptions>): string {
  switch (opts.format) {
    case 'natural-language':
    case 'conversational':
      return bool ? 'Yes, that is correct.' : 'No, that is not the case.';
    case 'executive-summary':
      return `**Status:** ${bool ? 'Confirmed' : 'Not confirmed'}`;
    default:
      return bool ? 'True' : 'False';
  }
}

function formatArray(
  arr: unknown[],
  opts: Required<HumanizerOptions>,
  title?: string,
  context?: string
): string {
  const count = arr.length;
  const maxItems = 10;
  const sample = arr.slice(0, maxItems);

  switch (opts.format) {
    case 'natural-language': {
      const items = sample.map((item) => `- ${describeItem(item, opts)}`).join('\n');
      const more = count > maxItems ? `\n... and ${count - maxItems} more items` : '';
      return `${title ? `**${title}**\n\n` : ''}There are ${count} item(s):\n${items}${more}`;
    }

    case 'executive-summary': {
      const summary = summarizeArray(arr);
      return `${title ? `**${title}**\n\n` : ''}${summary}`;
    }

    case 'bullet-points': {
      const items = sample.map((item) => `- ${describeItem(item, opts)}`).join('\n');
      const more = count > maxItems ? `\n- *... ${count - maxItems} additional items*` : '';
      return `**${title || 'Items'}**\n${items}${more}`;
    }

    case 'table': {
      return formatArrayAsTable(arr, opts, title);
    }

    case 'markdown-report': {
      return formatArrayAsReport(arr, opts, title);
    }

    default:
      return `Array with ${count} item(s): ${sample.map((item) => describeItem(item, opts)).join(', ')}`;
  }
}

function formatObject(
  obj: Record<string, unknown>,
  opts: Required<HumanizerOptions>,
  title?: string,
  context?: string
): string {
  if (context === 'metrics') return formatMetrics(obj, opts);

  const keys = Object.keys(obj);
  const maxKeys = 15;
  const sampleKeys = keys.slice(0, maxKeys);

  switch (opts.format) {
    case 'natural-language': {
      const lines = sampleKeys.map((key) => {
        const val = describeValue(obj[key], opts);
        return `- **${formatKey(key)}**: ${val}`;
      }).join('\n');
      const more = keys.length > maxKeys ? `\n- *... ${keys.length - maxKeys} additional properties*` : '';
      return `${title ? `**${title}**\n\n` : ''}Here are the details:\n${lines}${more}`;
    }

    case 'executive-summary': {
      const summary = summarizeObject(obj);
      return `${title ? `**${title}**\n\n` : ''}${summary}`;
    }

    case 'bullet-points': {
      const lines = sampleKeys.map((key) => {
        const val = describeValue(obj[key], opts);
        return `- **${formatKey(key)}**: ${val}`;
      }).join('\n');
      const more = keys.length > maxKeys ? `\n- *... ${keys.length - maxKeys} additional properties*` : '';
      return `**${title || 'Details'}**\n${lines}${more}`;
    }

    case 'table': {
      // For a single object, show key-value table
      return `**${title || 'Properties'}**\n\n| Property | Value |\n|----------|-------|\n${sampleKeys.map((k) => `| ${formatKey(k)} | ${describeValue(obj[k], opts)} |`).join('\n')}`;
    }

    case 'markdown-report': {
      return formatObjectAsReport(obj, opts, title);
    }

    default:
      return JSON.stringify(obj, null, 2);
  }
}

// =============================================================================
// Specialized Formatters
// =============================================================================

function formatMetrics(
  metrics: Record<string, unknown>,
  opts: Required<HumanizerOptions>
): string {
  const lines = Object.entries(metrics).map(([key, val]) => {
    const formatted = typeof val === 'number' ? formatMetricValue(key, val) : String(val);
    return `| ${formatKey(key)} | ${formatted} |`;
  }).join('\n');

  return `**Metrics Overview**\n\n| Metric | Value |\n|--------|-------|\n${lines}`;
}

function formatCodeOutput(
  output: string,
  opts: Required<HumanizerOptions>,
  title?: string
): string {
  const isError = output.toLowerCase().includes('error') || output.toLowerCase().includes('exception');
  const isWarning = output.toLowerCase().includes('warn');
  const prefix = isError ? '❌' : isWarning ? '⚠️' : '✅';

  return `${title ? `**${title}**\n\n` : ''}${prefix} Output:\n\n\`\`\`\n${output}\n\`\`\``;
}

function formatPlainText(
  text: string,
  opts: Required<HumanizerOptions>,
  title?: string
): string {
  const timestamp = opts.includeTimestamps
    ? `\n\n— Generated at ${new Date().toLocaleString(opts.locale)}`
    : '';

  switch (opts.tone) {
    case 'casual':
    case 'conversational':
      return `${text}${timestamp}`;
    case 'formal':
      return `${title ? `**${title}**\n\n` : ''}${text}${timestamp}`;
    default:
      return `${title ? `**${title}**\n\n` : ''}${text}${timestamp}`;
  }
}

function formatArrayAsTable(
  arr: unknown[],
  opts: Required<HumanizerOptions>,
  title?: string
): string {
  if (arr.length === 0) return '*(empty)*';

  // If array contains objects, use their keys as headers
  if (typeof arr[0] === 'object' && arr[0] !== null) {
    const headers = Object.keys(arr[0] as Record<string, unknown>);
    const headerRow = `| ${headers.map(formatKey).join(' | ')} |`;
    const separator = `| ${headers.map(() => '---').join(' | ')} |`;
    const dataRows = arr.slice(0, 10).map((item) => {
      const obj = item as Record<string, unknown>;
      return `| ${headers.map((h) => describeValue(obj[h], opts)).join(' | ')} |`;
    }).join('\n');

    return `${title ? `**${title}**\n\n` : ''}${headerRow}\n${separator}\n${dataRows}`;
  }

  // Simple array
  return `${title ? `**${title}**\n\n` : ''}| # | Value |\n|---|-------|\n${arr.slice(0, 10).map((item, i) => `| ${i + 1} | ${describeItem(item, opts)} |`).join('\n')}`;
}

function formatArrayAsReport(
  arr: unknown[],
  opts: Required<HumanizerOptions>,
  title?: string
): string {
  const count = arr.length;
  const lines: string[] = [];

  if (title) lines.push(`# ${title}`);
  lines.push('');
  lines.push(`**Total Items:** ${count}`);
  lines.push('');

  // Summary
  const types = new Set(arr.map((item) => typeof item));
  lines.push(`**Data Types:** ${[...types].join(', ')}`);
  lines.push('');

  // Detail
  lines.push('## Detail');
  lines.push('');
  arr.slice(0, 20).forEach((item, i) => {
    lines.push(`### Item ${i + 1}`);
    lines.push('');
    lines.push(typeof item === 'object' && item !== null
      ? JSON.stringify(item, null, 2)
      : String(item)
    );
    lines.push('');
  });

  if (count > 20) {
    lines.push(`*... ${count - 20} additional items not shown*`);
  }

  if (opts.includeTimestamps) {
    lines.push(`---`);
    lines.push(`*Generated: ${new Date().toLocaleString(opts.locale)}*`);
  }

  return lines.join('\n');
}

function formatObjectAsReport(
  obj: Record<string, unknown>,
  opts: Required<HumanizerOptions>,
  title?: string
): string {
  const lines: string[] = [];

  if (title) lines.push(`# ${title}`);
  lines.push('');

  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      lines.push(`## ${formatKey(key)}`);
      lines.push('');
      lines.push(formatObject(value as Record<string, unknown>, { ...opts, format: 'markdown-report' }));
    } else if (Array.isArray(value) && value.length > 0 && typeof value[0] === 'object') {
      lines.push(`## ${formatKey(key)}`);
      lines.push('');
      lines.push(formatArray(value, { ...opts, format: 'table' }));
    } else {
      lines.push(`**${formatKey(key)}:** ${describeValue(value, opts)}`);
    }
    lines.push('');
  }

  if (opts.includeTimestamps) {
    lines.push(`---`);
    lines.push(`*Report generated: ${new Date().toLocaleString(opts.locale)}*`);
  }

  return lines.join('\n');
}

// =============================================================================
// Summary Generators
// =============================================================================

function summarizeArray(arr: unknown[]): string {
  const count = arr.length;
  const types = new Set(arr.map((item) => typeof item));

  if (arr.length === 0) return 'No items in the collection.';
  if (arr.length === 1) return `A single item of type ${[...types][0]}.`;

  return `Collection of ${count} items (types: ${[...types].join(', ')}).`;
}

function summarizeObject(obj: Record<string, unknown>): string {
  const keys = Object.keys(obj);
  const types = new Set(Object.values(obj).map((v) => typeof v));

  if (keys.length === 0) return 'Empty object with no properties.';
  if (keys.length === 1) return `Object with 1 property (${keys[0]}).`;

  return `Object with ${keys.length} properties including: ${keys.slice(0, 5).join(', ')}${keys.length > 5 ? '...' : ''}. Data types found: ${[...types].join(', ')}.`;
}

// =============================================================================
// Helpers
// =============================================================================

function describeItem(item: unknown, opts: Required<HumanizerOptions>): string {
  if (item === null || item === undefined) return '*(empty)*';
  if (typeof item === 'string') return item.length > 80 ? item.slice(0, 80) + '...' : item;
  if (typeof item === 'number') return formatMetricValue('', item);
  if (typeof item === 'boolean') return item ? 'Yes' : 'No';
  if (Array.isArray(item)) return `[${item.length} items]`;
  if (typeof item === 'object') {
    const obj = item as Record<string, unknown>;
    const keys = Object.keys(obj);
    return `{${keys.slice(0, 3).join(', ')}${keys.length > 3 ? ', ...' : ''}}`;
  }
  return String(item);
}

function describeValue(value: unknown, opts: Required<HumanizerOptions>): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') return value.length > 100 ? value.slice(0, 100) + '...' : value;
  if (typeof value === 'number') return formatMetricValue('', value);
  if (typeof value === 'boolean') return value ? '✅ Yes' : '❌ No';
  if (Array.isArray(value)) return `[${value.length} items]`;
  if (typeof value === 'object') return `{${Object.keys(value as Record<string, unknown>).length} properties}`;
  return String(value);
}

function formatKey(key: string): string {
  return key
    .replace(/_/g, ' ')
    .replace(/([A-Z])/g, ' $1')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function formatMetricValue(key: string, value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  if (abs < 0.01 && value > 0) return value.toExponential(2);
  return value.toFixed(2);
}
