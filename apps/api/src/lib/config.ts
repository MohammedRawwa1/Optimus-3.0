/**
 * Pure configuration parsers for the API server.
 *
 * These were inline in `index.ts`, where importing them pulled in the whole
 * server (and every route) just to test a string transform. Keeping them here
 * makes the parsing rules directly testable and keeps the entry point focused on
 * wiring.
 */

/**
 * Resolve the CORS origin setting.
 *
 * `true` reflects whatever `Origin` the request carried, which is the only way a
 * wildcard can coexist with `credentials: true` — browsers reject a literal `*`
 * on a credentialed request, which surfaces as an opaque "Failed to fetch" on
 * sign-in. A comma-separated value is treated as an explicit allowlist.
 */
export function parseCorsOrigin(raw: string | undefined): string | string[] | boolean {
  const value = (raw ?? '').trim();
  if (!value || value === '*') return true;
  if (value.includes(',')) {
    const list = value.split(',').map((s) => s.trim()).filter(Boolean);
    if (list.length === 0 || list.includes('*')) return true;
    return list;
  }
  return value;
}

/**
 * Parse a human window like '1 minute', '30s', '2 hours' or a plain number of
 * milliseconds into milliseconds, mirroring how @fastify/rate-limit reads it.
 */
export function parseWindowMs(window: string | number): number {
  if (typeof window === 'number') return window;
  const match = /^\s*([\d.]+)\s*([a-z]*)\s*$/i.exec(window);
  if (!match) return 60_000;
  const value = parseFloat(match[1]);
  const unit = match[2].toLowerCase();
  const scale: Record<string, number> = {
    ms: 1,
    s: 1000, sec: 1000, secs: 1000, second: 1000, seconds: 1000,
    m: 60_000, min: 60_000, mins: 60_000, minute: 60_000, minutes: 60_000,
    h: 3_600_000, hr: 3_600_000, hour: 3_600_000, hours: 3_600_000,
    d: 86_400_000, day: 86_400_000, days: 86_400_000,
  };
  return Math.max(1, value * (scale[unit] ?? 1));
}
