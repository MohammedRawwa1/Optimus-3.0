// =============================================================================
// MIMO 2.7 REST API — Upload Routes
// =============================================================================
//
// The real file-upload path that 2.6 never had. Accepts multipart/form-data,
// stores the file on disk under ~/.optimus/uploads, extracts text, and auto-indexes
// it into the RAG knowledge base so chat can retrieve it immediately.
//
//   POST   /api/v1/uploads              — upload one or more files
//   GET    /api/v1/uploads              — list uploaded files
//   GET    /api/v1/uploads/:id          — upload metadata
//   GET    /api/v1/uploads/:id/content  — stream raw file bytes
//   DELETE /api/v1/uploads/:id          — delete file + its RAG document
// =============================================================================

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { homedir } from 'node:os';
import { getApiContext } from '../lib/state.js';
import { extractText } from '../lib/file-extract.js';
import type { ApiResponse } from '../types/api.js';

// =============================================================================
// Types
// =============================================================================

export interface UploadRecord {
  id: string;
  filename: string;
  mime: string;
  size: number;
  hash: string;
  path: string;
  extracted: 'text' | 'pdf' | 'binary';
  indexed: boolean;
  chunks: number;
  warning?: string;
  createdAt: string;
}

// =============================================================================
// Helpers
// =============================================================================

function uploadDir(): string {
  return process.env.OPTIMUS_UPLOAD_DIR || join(homedir(), '.optimus', 'uploads');
}

function sanitizeName(name: string): string {
  return name.replace(/[^\w.\- ]+/g, '_').slice(0, 200) || 'upload';
}

function toRecord(doc: { id: string; metadata: Record<string, unknown>; chunkCount: number; createdAt: string }): UploadRecord {
  return {
    id: doc.id,
    filename: String(doc.metadata.filename ?? doc.id),
    mime: String(doc.metadata.mime ?? 'application/octet-stream'),
    size: Number(doc.metadata.size ?? 0),
    hash: String(doc.metadata.hash ?? ''),
    path: String(doc.metadata.path ?? ''),
    extracted: (doc.metadata.extracted as UploadRecord['extracted']) ?? 'binary',
    indexed: doc.chunkCount > 0,
    chunks: doc.chunkCount,
    warning: doc.metadata.warning ? String(doc.metadata.warning) : undefined,
    createdAt: doc.createdAt,
  };
}

// =============================================================================
// Routes
// =============================================================================

export function registerUploadRoutes(app: FastifyInstance): void {

  // ── POST /api/v1/uploads ────────────────────────────────────────────────
  app.post('/api/v1/uploads', {
    schema: {
      tags: ['Uploads'],
      summary: 'Upload files (multipart/form-data) and index them for RAG',
      description:
        'Accepts one or more files under the "files" field (or a single "file"). ' +
        'Each file is hashed, stored under ~/.optimus/uploads, text-extracted, and ' +
        'auto-indexed into the knowledge base. Text-like files and parseable PDFs ' +
        'become retrievable; binaries are stored only.',
      consumes: ['multipart/form-data'],
    },
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const ctx = getApiContext();
    const dir = uploadDir();
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });

    if (!request.isMultipart()) {
      return reply.status(400).send({
        success: false,
        error: { code: 'NOT_MULTIPART', message: 'Send files as multipart/form-data (field name: files)' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
      } as ApiResponse);
    }

    const records: UploadRecord[] = [];
    const errors: Array<{ filename: string; error: string }> = [];
    let autoIngest = true;

    try {
      for await (const part of request.parts()) {
        if (part.type === 'field') {
          if (part.fieldname === 'ingest') autoIngest = String(part.value) !== 'false';
          continue;
        }

        const buffer = await part.toBuffer();
        const filename = sanitizeName(part.filename || 'upload');
        const mime = part.mimetype || 'application/octet-stream';
        const hash = createHash('sha256').update(buffer).digest('hex');
        const id = `upl-${hash.slice(0, 12)}-${Date.now().toString(36)}`;
        const storedPath = join(dir, `${id}${extname(filename).toLowerCase()}`);

        try {
          writeFileSync(storedPath, buffer);

          const extracted = await extractText(buffer, filename, mime);
          let chunks = 0;

          if (autoIngest) {
            const result = await ctx.rag.ingest({
              id,
              text: extracted.text,
              source: storedPath,
              title: filename,
              mime,
              size: buffer.length,
              metadata: {
                kind: 'upload',
                uploadId: id,
                filename,
                path: storedPath,
                hash,
                mime,
                size: buffer.length,
                extracted: extracted.kind,
                warning: extracted.warning,
              },
            });
            chunks = result.chunks;
          }

          await ctx.rag.maybeSave();

          records.push({
            id,
            filename,
            mime,
            size: buffer.length,
            hash,
            path: storedPath,
            extracted: extracted.kind,
            indexed: chunks > 0,
            chunks,
            warning: extracted.warning,
            createdAt: new Date().toISOString(),
          });
        } catch (err: unknown) {
          errors.push({ filename, error: err instanceof Error ? err.message : String(err) });
        }
      }
    } catch (err: unknown) {
      return reply.status(400).send({
        success: false,
        error: { code: 'UPLOAD_FAILED', message: err instanceof Error ? err.message : 'Upload failed' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
      } as ApiResponse);
    }

    if (records.length === 0 && errors.length === 0) {
      return reply.status(400).send({
        success: false,
        error: { code: 'NO_FILES', message: 'No files were included in the request' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
      } as ApiResponse);
    }

    return reply.status(records.length > 0 ? 201 : 500).send({
      success: records.length > 0,
      data: { uploads: records, errors, indexed: records.filter((r) => r.indexed).length },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
    } as ApiResponse);
  });

  // ── GET /api/v1/uploads ─────────────────────────────────────────────────
  app.get('/api/v1/uploads', {
    schema: { tags: ['Uploads'], summary: 'List uploaded files' },
  }, async (request, reply) => {
    const ctx = getApiContext();
    const uploads = ctx.rag
      .listDocuments()
      .filter((d) => d.metadata.kind === 'upload')
      .map(toRecord);
    return reply.send({
      success: true,
      data: { uploads, total: uploads.length },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
    } as ApiResponse);
  });

  // ── GET /api/v1/uploads/:id ─────────────────────────────────────────────
  app.get('/api/v1/uploads/:id', {
    schema: { tags: ['Uploads'], summary: 'Get upload metadata' },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const doc = ctx.rag.getDocument(request.params.id);
    if (!doc || doc.metadata.kind !== 'upload') {
      return reply.status(404).send({
        success: false,
        error: { code: 'UPLOAD_NOT_FOUND', message: `Upload not found: ${request.params.id}` },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
      } as ApiResponse);
    }
    return reply.send({
      success: true,
      data: toRecord(doc),
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
    } as ApiResponse);
  });

  // ── GET /api/v1/uploads/:id/content ─────────────────────────────────────
  app.get('/api/v1/uploads/:id/content', {
    schema: { tags: ['Uploads'], summary: 'Download the raw uploaded file' },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const doc = ctx.rag.getDocument(request.params.id);
    if (!doc || doc.metadata.kind !== 'upload') {
      return reply.status(404).send({
        success: false,
        error: { code: 'UPLOAD_NOT_FOUND', message: `Upload not found: ${request.params.id}` },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
      } as ApiResponse);
    }
    const filePath = String(doc.metadata.path ?? '');
    if (!filePath || !existsSync(filePath)) {
      return reply.status(410).send({
        success: false,
        error: { code: 'FILE_MISSING', message: 'Stored file no longer exists on disk' },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
      } as ApiResponse);
    }
    reply.header('Content-Type', String(doc.metadata.mime ?? 'application/octet-stream'));
    reply.header('Content-Disposition', `inline; filename="${String(doc.metadata.filename ?? doc.id)}"`);
    return reply.send(createReadStream(filePath));
  });

  // ── DELETE /api/v1/uploads/:id ──────────────────────────────────────────
  app.delete('/api/v1/uploads/:id', {
    schema: { tags: ['Uploads'], summary: 'Delete an uploaded file and its index entry' },
  }, async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ctx = getApiContext();
    const doc = ctx.rag.getDocument(request.params.id);
    if (!doc || doc.metadata.kind !== 'upload') {
      return reply.status(404).send({
        success: false,
        error: { code: 'UPLOAD_NOT_FOUND', message: `Upload not found: ${request.params.id}` },
        meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
      } as ApiResponse);
    }
    const filePath = String(doc.metadata.path ?? '');
    if (filePath) await unlink(filePath).catch(() => { /* already gone */ });
    ctx.rag.deleteDocument(request.params.id);
    await ctx.rag.maybeSave();

    return reply.send({
      success: true,
      data: { deleted: true, id: request.params.id },
      meta: { timestamp: new Date().toISOString(), requestId: request.id as string, version: '0.2.0' },
    } as ApiResponse);
  });
}
