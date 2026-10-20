/**
 * OutputAssembler tests — Phase 3.5 file-native output generation
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createOutputAssembler, OutputAssembler } from './output-assembler.js';
import type { AssembledDocument } from './output-assembler.js';

describe('OutputAssembler', () => {
  let assembler: OutputAssembler;

  beforeEach(() => {
    assembler = createOutputAssembler({ emitEvents: false });
  });

  it('should create with factory function', () => {
    expect(assembler).toBeDefined();
  });

  it('should assemble a simple text output', () => {
    const output = { content: 'Hello, world!' };
    const doc = assembler.assemble(output, { title: 'Test Report' });

    expect(doc.title).toBe('Test Report');
    expect(doc.createdAt).toBeDefined();
    expect(doc.sections.length).toBeGreaterThanOrEqual(1);
  });

  it('should include metadata in the document', () => {
    const output = { content: 'Analysis complete.' };
    const doc = assembler.assemble(output, {
      title: 'Meta Test',
      outputCount: 10,
      duplicatesRemoved: 2,
      strategy: 'deep-merge',
      qualityScore: 4.2,
      verificationScore: 0.85,
      processingTimeMs: 150,
    });

    expect(doc.metadata.outputCount).toBe(10);
    expect(doc.metadata.duplicatesRemoved).toBe(2);
    expect(doc.metadata.strategy).toBe('deep-merge');
    expect(doc.metadata.qualityScore).toBe(4.2);
    expect(doc.metadata.verificationScore).toBe(0.85);
  });

  it('should skip metadata keys (prefixed with _)', () => {
    const output = {
      _merged: true,
      _mergeStrategy: 'vote',
      _sourceCount: 3,
      results: ['a', 'b', 'c'],
    };
    const doc = assembler.assemble(output, { title: 'Clean Output' });

    // Should not have sections for _merged, _mergeStrategy, _sourceCount
    const mergedSection = doc.sections.find(s => s.heading === 'Merged');
    expect(mergedSection).toBeUndefined();
  });

  it('should render markdown with content sections', () => {
    const output = {
      content: 'This is the main synthesis content.',
      findings: [
        { id: 1, description: 'First finding', severity: 'high' },
        { id: 2, description: 'Second finding', severity: 'medium' },
      ],
      recommendations: ['Upgrade to v3', 'Add monitoring', 'Run tests'],
    };

    const md = assembler.assembleAndRender(output, {
      title: 'Analysis Report',
      outputCount: 5,
      qualityScore: 4.0,
    });

    expect(md).toContain('# Analysis Report');
    expect(md).toContain('Quality Score');
    expect(md).toContain('Findings');
    expect(md).toContain('Recommendations');
    expect(md).toContain('Upgrade to v3');
    expect(md).toContain('First finding');
  });

  it('should render HTML output', () => {
    const output = { content: '## Hello\nThis is HTML content.' };
    const html = assembler.assembleAndRender(output, { title: 'HTML Test' }, 'html');

    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('<h1>HTML Test</h1>');
    expect(html).toContain('</html>');
  });

  it('should render JSON output', () => {
    const output = { key: 'value', items: [1, 2, 3] };
    const json = assembler.assembleAndRender(output, { title: 'JSON Test' }, 'json');

    const parsed = JSON.parse(json);
    expect(parsed.title).toBe('JSON Test');
    expect(parsed.sections).toBeDefined();
    expect(parsed.metadata).toBeDefined();
  });

  it('should render plain text output', () => {
    const output = { content: 'Plain text content here.' };
    const text = assembler.assembleAndRender(output, { title: 'Text Test' }, 'text');

    expect(text).toContain('Text Test');
    expect(text).not.toContain('```');
    expect(text).not.toContain('#');
  });

  it('should render tables in markdown', () => {
    const output = {
      metrics: [
        { name: 'CPU', value: '45%', status: 'ok' },
        { name: 'Memory', value: '78%', status: 'warning' },
      ],
    };
    const md = assembler.assembleAndRender(output, { title: 'Metrics' });

    expect(md).toContain('|');
    expect(md).toContain('name');
    expect(md).toContain('CPU');
    expect(md).toContain('Memory');
  });

  it('should render code blocks in markdown', () => {
    const output = { code: '```typescript\nconst x = 42;\n```\n' };
    const md = assembler.assembleAndRender(output, { title: 'Code' });

    expect(md).toContain('```');
  });

  it('should render bullet lists in sections', () => {
    const output = { items: ['Alpha', 'Beta', 'Gamma'] };
    const md = assembler.assembleAndRender(output, { title: 'Items' });

    expect(md).toContain('- Alpha');
    expect(md).toContain('- Beta');
    expect(md).toContain('- Gamma');
  });

  it('should handle nested objects as subsections', () => {
    const output = {
      config: {
        host: 'localhost',
        port: 8080,
        features: ['auth', 'caching'],
      },
    };
    const md = assembler.assembleAndRender(output, { title: 'Config' });

    expect(md).toContain('Config');
    expect(md).toContain('host');
    expect(md).toContain('localhost');
  });

  it('should handle assembly with missing metadata', () => {
    const output = { content: 'Bare output.' };
    const doc = assembler.assemble(output, { title: 'Bare' });

    expect(doc.metadata.outputCount).toBe(0);
    expect(doc.sections.length).toBeGreaterThanOrEqual(1);
  });

  it('should support updateConfig', () => {
    assembler.updateConfig({ defaultFormat: 'html', includeMetadata: false });
    const config = assembler.getConfig();
    expect(config.defaultFormat).toBe('html');
    expect(config.includeMetadata).toBe(false);
  });

  it('should render inline text with styles', () => {
    const doc = assembler.assemble(
      { emphasis: 'bold text' },
      { title: 'Styles' }
    );
    const md = assembler.render(doc, 'markdown');
    expect(md).toContain('emphasis');
  });
});
