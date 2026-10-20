# Humanizer Skill

> **Version:** 1.0.0
> **Category:** Data Processing & Communication
> **Author:** Optimus 3.0

## Overview

The **Humanizer** module converts raw data, structured outputs, and system information into human-readable formats. It bridges the gap between machine-oriented data and human understanding by providing intelligent formatting, summarization, and presentation capabilities.

## Features

- **Natural Language Generation** — Transform JSON, arrays, and metrics into readable sentences
- **Multiple Output Formats** — Natural language, executive summaries, markdown reports, tables, bullet points
- **Tone Control** — Professional, casual, technical, simplified, enthusiastic, or formal
- **Code Output Humanization** — Format code execution results, errors, and logs
- **Metric Formatting** — Auto-scaled values (K, M, B), percentage formatting, latency display
- **Error Humanization** — Convert technical errors into user-friendly messages
- **Smart Detection** — Auto-detects data types and applies appropriate formatting

## Usage

### Basic Conversion

```typescript
import { humanizeData } from '@optimus/skills-engine';

const result = humanizeData({
  data: {
    activeAgents: 6,
    uptime: 99.2,
    tasksCompleted: 1287,
    avgLatency: 142,
  },
  title: 'System Health Overview',
  options: {
    format: 'executive-summary',
    tone: 'professional',
  },
});

console.log(result.text);
// **System Health Overview**
// Object with 4 properties including: activeAgents, uptime, tasksCompleted, avgLatency.
```

### Executive Summary

```typescript
import { toExecutiveSummary } from '@optimus/skills-engine';

const summary = toExecutiveSummary(metrics, 'Q2 Performance');
// Generates a condensed, high-level summary of key data points
```

### Markdown Reports

```typescript
import { toMarkdownReport } from '@optimus/skills-engine';

const report = toMarkdownReport(complexData, 'Monthly Analysis');
// Generates a complete multi-section markdown document
```

### Table Formatting

```typescript
import { formatTable } from '@optimus/skills-engine';

const table = formatTable(
  ['Agent', 'Status', 'Tasks', 'Latency'],
  [
    ['Alpha-1', 'Online', '42', '1.2s'],
    ['Beta-2', 'Busy', '28', '0.8s'],
    ['Gamma-3', 'Online', '57', '1.5s'],
  ],
  'Agent Performance'
);
```

### Error Humanization

```typescript
import { humanizeError } from '@optimus/skills-engine';

const friendly = humanizeError(
  new Error('ECONNREFUSED: Connection refused at 10.0.1.5:8080'),
  'database-connection'
);
```

## Output Formats

| Format | Description | Best For |
|--------|-------------|----------|
| `natural-language` | Conversational sentences | Chat, verbal output |
| `narrative` | Story-like flow | Reports, documentation |
| `executive-summary` | Condensed key points | Dashboards, alerts |
| `markdown-report` | Multi-section document | Full reporting |
| `table` | Structured rows/columns | Data comparison |
| `bullet-points` | Quick scannable list | Overviews, summaries |
| `conversational` | Direct, friendly tone | User-facing messages |

## Tones

| Tone | Description |
|------|-------------|
| `professional` | Balanced, clear communication (default) |
| `casual` | Relaxed, approachable |
| `technical` | Detail-oriented, uses terminology |
| `simplified` | Easy to understand, non-technical |
| `enthusiastic` | Energetic and positive |
| `formal` | Structured and official |

## Integration

The Humanizer skill is automatically available when the Skills Engine is initialized:

```typescript
import { createSkillRegistry, registerHumanizerSkill } from '@optimus/skills-engine';

const registry = createSkillRegistry();
registerHumanizerSkill(registry);
```

## API Reference

### `humanizeData(input: HumanizerInput): HumanizerOutput`

Main entry point for all data humanization.

### `humanizeCodeOutput(output, language?, options?)`

Format code execution output.

### `humanizeMetrics(metrics, title?, options?)`

Format performance metrics.

### `humanizeError(error, context?, options?)`

Convert errors to user-friendly messages.

### `summarizeJson(json, title?, options?)`

Summarize JSON objects as bullet points.

### `formatTable(headers, rows, title?, options?)`

Format data as a markdown table.

### `toNaturalLanguage(data, context?, options?)`

Convert data to conversational sentences.

### `toNarrative(data, title?, options?)`

Create story-like output.

### `toExecutiveSummary(data, title?, options?)`

Generate a condensed summary.

### `toMarkdownReport(data, title?, options?)`

Create a full markdown document.

## License

Optimus 3.0 — MIT
