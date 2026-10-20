/**
 * @/api/uploads — Next.js API Route
 *
 * Proxies multipart file uploads to the orchestrator's real upload endpoint
 * (POST /api/v1/uploads), which stores, extracts, and indexes the file for RAG.
 * GET lists previously uploaded files.
 */

import { NextRequest, NextResponse } from 'next/server';

const ORCHESTRATOR_API = process.env.ORCHESTRATOR_URL || 'http://localhost:3100';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const form = await request.formData();
    const res = await fetch(`${ORCHESTRATOR_API}/api/v1/uploads`, {
      method: 'POST',
      body: form,
    });
    const json = await res.json();
    return NextResponse.json(json, { status: res.status });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'UPLOAD_PROXY_ERROR',
          message:
            `Cannot reach the MIMO orchestrator at ${ORCHESTRATOR_API}. ` +
            `Start it with "pnpm --filter @optimus/api dev:start". ` +
            `(${err instanceof Error ? err.message : String(err)})`,
        },
      },
      { status: 502 },
    );
  }
}

export async function GET(): Promise<NextResponse> {
  try {
    const res = await fetch(`${ORCHESTRATOR_API}/api/v1/uploads`, {
      signal: AbortSignal.timeout?.(5000) ?? AbortSignal.timeout(5000),
    });
    const json = await res.json();
    return NextResponse.json(json, { status: res.status });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: { code: 'UPLOAD_PROXY_ERROR', message: err instanceof Error ? err.message : 'Fetch failed' } },
      { status: 502 },
    );
  }
}

export async function DELETE(request: NextRequest): Promise<NextResponse> {
  try {
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return NextResponse.json({ success: false, error: { message: 'id is required' } }, { status: 400 });
    const res = await fetch(`${ORCHESTRATOR_API}/api/v1/uploads/${encodeURIComponent(id)}`, { method: 'DELETE' });
    const json = await res.json();
    return NextResponse.json(json, { status: res.status });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: { code: 'UPLOAD_PROXY_ERROR', message: err instanceof Error ? err.message : 'Delete failed' } },
      { status: 502 },
    );
  }
}
