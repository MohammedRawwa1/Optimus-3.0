/**
 * Inbound gateway wire — accept verified webhooks and hand them to an agent.
 *
 * Closes the loop on outbound gateways (`gateways.ts`): a messaging surface can
 * POST a message in, and Optimus dispatches it to a handler. The request is
 * authenticated with the same verified-webhook guard (`webhook-verify.ts`) and
 * a replay guard, so a forged or replayed delivery is refused before dispatch.
 *
 * Fail closed and explicit: every outcome carries an HTTP status.
 */

import { verifyWebhook, ReplayGuard } from './webhook-verify.js';

export interface InboundRequest {
  headers: Record<string, string | undefined>;
  rawBody: string;
}

export interface InboundMessage {
  id: string;
  source: string;
  payload: unknown;
  receivedAt: string;
}

export interface InboundHandler {
  onMessage(message: InboundMessage): Promise<void> | void;
}

export interface InboundGatewayOptions {
  id: string;
  /** HMAC secret; absent ⇒ every delivery is refused. */
  secret?: string;
  /** Signature header name. Default `x-hub-signature-256` (GitHub style). */
  signatureHeader?: string;
  toleranceMs?: number;
  replayGuard?: ReplayGuard;
  now?: () => number;
}

export interface InboundOutcome {
  status: number;
  ok: boolean;
  body: Record<string, unknown>;
}

/** Default replay guards, one per gateway, so replays are caught across calls. */
const defaultGuards = new Map<string, ReplayGuard>();

function guardFor(options: InboundGatewayOptions): ReplayGuard {
  if (options.replayGuard) return options.replayGuard;
  let guard = defaultGuards.get(options.id);
  if (!guard) {
    guard = new ReplayGuard();
    defaultGuards.set(options.id, guard);
  }
  return guard;
}

export async function handleInboundWebhook(
  options: InboundGatewayOptions,
  request: InboundRequest,
  handler: InboundHandler,
): Promise<InboundOutcome> {
  const headerName = (options.signatureHeader ?? 'x-hub-signature-256').toLowerCase();
  const signature = request.headers[headerName];

  const verdict = verifyWebhook(
    { secret: options.secret, toleranceMs: options.toleranceMs },
    request.rawBody,
    signature,
    options.now?.() ?? Date.now(),
  );
  if (!verdict.ok) return { status: 401, ok: false, body: { error: verdict.reason ?? 'invalid signature' } };

  const guard = guardFor(options);
  const dedupeKey = signature ?? `${options.id}:${options.now?.() ?? Date.now()}`;
  if (!guard.check(dedupeKey)) return { status: 409, ok: false, body: { error: 'replayed delivery' } };

  let payload: unknown;
  try {
    payload = JSON.parse(request.rawBody);
  } catch {
    return { status: 400, ok: false, body: { error: 'invalid JSON body' } };
  }

  const message: InboundMessage = {
    id: dedupeKey,
    source: options.id,
    payload,
    receivedAt: new Date(options.now?.() ?? Date.now()).toISOString(),
  };

  try {
    await handler.onMessage(message);
  } catch (err) {
    return { status: 500, ok: false, body: { error: err instanceof Error ? err.message : String(err) } };
  }

  return { status: 202, ok: true, body: { accepted: true, source: options.id } };
}
