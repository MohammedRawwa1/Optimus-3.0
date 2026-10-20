/**
 * Where the browser should send orchestrator calls.
 *
 * Default: same-origin (`''`), so requests hit `/api/v1/...` on whatever host
 * served the page and are proxied server-side to the Fastify API by
 * `app/api/v1/[...path]/route.ts`. That keeps credentialed requests
 * same-origin — no CORS, no cross-port cookie problems, and it works unchanged
 * behind a LAN IP, a reverse proxy, or an ingress.
 *
 * Set `NEXT_PUBLIC_API_URL` to point the browser straight at a separate API
 * origin instead (e.g. a CDN-served frontend calling `https://api.example.com`).
 * When you do, the API must allow that origin via `CORS_ORIGIN` and serve
 * cookies with `Secure` over HTTPS.
 */
const configured = (process.env.NEXT_PUBLIC_API_URL || '').trim();

/** Absolute API origin, or `''` for same-origin (proxied) requests. */
export const API_BASE = configured.replace(/\/+$/, '');
