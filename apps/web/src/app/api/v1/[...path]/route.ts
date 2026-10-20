/**
 * @/api/v1/[...path] — Same-origin proxy to the Optimus orchestrator.
 *
 * The browser talks to its own origin (`/api/v1/...`), and this route handler
 * forwards the call server-side to the Fastify API. Two things fall out of that:
 *
 *   1. No CORS. A credentialed cross-origin request to `http://localhost:3100`
 *      from `http://localhost:3000` depends on the API's CORS allow-list and on
 *      cookie `Secure`/`SameSite` rules. Proxying makes the request same-origin,
 *      so sign-in works behind any host, port, or ingress.
 *   2. A real error message. If the orchestrator is unreachable the client gets
 *      a diagnostic envelope instead of an opaque "Failed to fetch".
 *
 * The upstream origin is resolved at runtime from `ORCHESTRATOR_URL` (falling
 * back to `NEXT_PUBLIC_API_URL`, then localhost), so the same image works in
 * Docker (`http://api:3100`) and in local dev.
 *
 * Everything else — auth, RAG, infra, workflows, sessions, cost — is served by
 * the real orchestrator; this file contains no business logic.
 */

import { NextRequest } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Hop-by-hop headers that must not be forwarded in either direction. */
const SKIPPED_REQUEST_HEADERS = new Set(['host', 'connection', 'content-length']);

/**
 * Response headers we must not copy verbatim. `set-cookie` is handled
 * separately (it can repeat), and `content-encoding`/`content-length` refer to
 * the upstream framing, which undici has already decoded.
 */
const SKIPPED_RESPONSE_HEADERS = new Set(['set-cookie', 'content-encoding', 'content-length', 'transfer-encoding']);

function orchestratorBase(): string {
  const configured = process.env.ORCHESTRATOR_URL || process.env.NEXT_PUBLIC_API_URL || '';
  return (configured || 'http://localhost:3100').replace(/\/+$/, '');
}

function jsonError(status: number, code: string, message: string, detail?: string): Response {
  return new Response(
    JSON.stringify({
      success: false,
      error: { code, message, ...(detail ? { details: { hint: detail } } : {}) },
      meta: { timestamp: new Date().toISOString(), requestId: 'proxy', version: '3.0.0' },
    }),
    { status, headers: { 'content-type': 'application/json; charset=utf-8' } },
  );
}

async function proxy(request: NextRequest, context: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const { path } = await context.params;
  const base = orchestratorBase();
  const target = `${base}/api/v1/${path.map(encodeURIComponent).join('/')}${request.nextUrl.search}`;

  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (!SKIPPED_REQUEST_HEADERS.has(key.toLowerCase())) headers.set(key, value);
  });

  const init: RequestInit = { method: request.method, headers, redirect: 'manual' };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const body = await request.arrayBuffer();
    if (body.byteLength > 0) init.body = body;
  }

  let upstream: Response;
  try {
    upstream = await fetch(target, init);
  } catch (err) {
    // The orchestrator is down or unreachable — say so plainly instead of
    // letting the browser report a bare network failure.
    return jsonError(
      502,
      'ORCHESTRATOR_UNREACHABLE',
      `Cannot reach the Optimus API at ${base}. Start it with \`pnpm dev\` (or \`docker compose up -d api\`).`,
      err instanceof Error ? err.message : undefined,
    );
  }

  const out = new Headers();
  upstream.headers.forEach((value, key) => {
    if (!SKIPPED_RESPONSE_HEADERS.has(key.toLowerCase())) out.set(key, value);
  });
  // Cookies repeat (session + CSRF); `Headers.set` would collapse them.
  for (const cookie of upstream.headers.getSetCookie?.() ?? []) out.append('set-cookie', cookie);

  return new Response(upstream.body, { status: upstream.status, headers: out });
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
export const HEAD = proxy;
export const OPTIONS = proxy;
