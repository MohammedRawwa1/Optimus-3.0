// =============================================================================
// MIMO 2.7 — File text extraction for uploads
// =============================================================================
//
// Extracts plain text from uploaded buffers so the RAG engine can index them.
// Text-like formats are decoded directly; PDF support is optional (install
// `pdf-parse` for scanned/structured PDFs). Anything that cannot be decoded
// is stored raw and reported as binary so nothing is silently dropped.

import { createRequire } from 'node:module';
import { extname } from 'node:path';

const require = createRequire(import.meta.url);

export type ExtractKind = 'text' | 'pdf' | 'binary';

export interface ExtractResult {
  text: string;
  kind: ExtractKind;
  warning?: string;
}

const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'mdx', 'rst', 'log',
  'json', 'jsonl', 'ndjson', 'csv', 'tsv',
  'html', 'htm', 'xml', 'yaml', 'yml', 'toml', 'ini', 'env', 'properties',
  'css', 'scss', 'sass', 'less',
  'js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'mts', 'cts',
  'py', 'rb', 'go', 'rs', 'java', 'kt', 'kts', 'c', 'h', 'cpp', 'cc', 'cxx', 'hpp',
  'cs', 'php', 'swift', 'scala', 'sh', 'bash', 'zsh', 'ps1', 'bat', 'cmd',
  'sql', 'graphql', 'gql', 'proto', 'vue', 'svelte', 'astro', 'dockerfile', 'makefile',
]);

const TEXT_MIME_HINTS = ['text/', 'application/json', 'application/xml', 'application/javascript', 'application/x-yaml', '+json', '+xml'];

/** Cheap UTF-8 / printable-ratio heuristic used to accept unknown document types. */
function looksLikeText(buffer: Buffer): boolean {
  const sampleLength = Math.min(buffer.length, 8192);
  let printable = 0;
  for (let i = 0; i < sampleLength; i++) {
    const b = buffer[i];
    if (b === 9 || b === 10 || b === 13) printable++;
    else if (b >= 32 && b < 127) printable++;
    else if (b >= 0xc0) printable++; // UTF-8 continuation / lead bytes
  }
  return sampleLength > 0 && printable / sampleLength > 0.9;
}

export async function extractText(
  buffer: Buffer,
  filename: string,
  mime: string,
): Promise<ExtractResult> {
  const ext = extname(filename).toLowerCase().replace('.', '');
  const lowerMime = (mime || '').toLowerCase();

  if (ext === 'pdf' || lowerMime === 'application/pdf') {
    return extractPdf(buffer, filename);
  }

  if (ext === 'docx' || lowerMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    return extractDocx(buffer, filename);
  }

  const isTextExt = TEXT_EXTENSIONS.has(ext);
  const isTextMime = TEXT_MIME_HINTS.some((hint) => lowerMime.includes(hint));

  if (isTextExt || isTextMime || looksLikeText(buffer)) {
    return { text: buffer.toString('utf-8'), kind: 'text' };
  }

  return {
    text: '',
    kind: 'binary',
    warning: `No text extraction available for "${filename}" (${mime || 'unknown type'}). File stored but not indexed for retrieval.`,
  };
}

async function extractPdf(buffer: Buffer, filename: string): Promise<ExtractResult> {
  try {
    const pdfParse = require('pdf-parse') as (b: Buffer) => Promise<{ text: string; numpages?: number }>;
    const parsed = await pdfParse(buffer);
    return { text: parsed.text ?? '', kind: 'pdf' };
  } catch (err) {
    return {
      text: '',
      kind: 'pdf',
      warning:
        `PDF "${filename}" stored but not indexed — install optional dependency "pdf-parse" ` +
        `(pnpm add pdf-parse -F @optimus/api) to extract text. ` +
        `(${err instanceof Error ? err.message : String(err)})`,
    };
  }
}

async function extractDocx(buffer: Buffer, filename: string): Promise<ExtractResult> {
  try {
    const mammoth = require('mammoth') as { extractRawText: (input: { buffer: Buffer }) => Promise<{ value: string }> };
    const result = await mammoth.extractRawText({ buffer });
    return { text: result.value ?? '', kind: 'text' };
  } catch (err) {
    return {
      text: '',
      kind: 'binary',
      warning:
        `DOCX "${filename}" stored but not indexed — install optional dependency "mammoth" ` +
        `(pnpm add mammoth -F @optimus/api) to extract text. ` +
        `(${err instanceof Error ? err.message : String(err)})`,
    };
  }
}
