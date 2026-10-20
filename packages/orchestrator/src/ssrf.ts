/**
 * SSRF guard — one implementation, used by every outbound fetcher.
 *
 * Previously duplicated between `browser.ts` and `local-tools.ts`; the plan's
 * non-negotiable is *one SSRF guard*. A host is private when it is loopback,
 * link-local, a private RFC1918 range, a `.local`/`.internal` name, or an
 * unspecified/unique-local IPv6 address.
 */

export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (host === '0.0.0.0' || host === '::' || host === '::1') return true;
  if (host === 'metadata.google.internal') return true;

  // IPv4
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
    return false;
  }

  // IPv6 unique-local (fc00::/7) and link-local (fe80::/10)
  if (/^f[cd][0-9a-f]{2}:/.test(host) || /^fe[89ab][0-9a-f]:/.test(host)) return true;

  return false;
}

export function isPublicUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return !isPrivateHost(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * Throw unless `url` is a public http(s) URL. Callers use this to fail closed
 * before any network request.
 */
export function assertPublicUrl(url: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Invalid URL: ${url}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Only http(s) URLs are supported: ${parsed.protocol}`);
  }
  if (isPrivateHost(parsed.hostname)) {
    throw new Error(`Blocked private/loopback host: ${parsed.hostname}`);
  }
  return parsed;
}

// =============================================================================
// Local-first outbound policy
// =============================================================================
//
// `assertPublicUrl` above is the strict guard for fetching untrusted web pages.
// A local-first agent needs a second, deliberately different policy for URLs the
// *operator* supplies — a local Ollama / vLLM / llama.cpp endpoint, a LAN model
// server. Blocking private addresses there breaks the primary use case.
//
// So this policy always rejects what nobody legitimately serves from:
//
//   - a non-HTTP(S) scheme (file:, gopher:, ftp: …), and
//   - link-local (169.254.0.0/16, fe80::/10) — the cloud instance-metadata
//     credential-exfiltration vector — plus multicast, reserved and
//     unspecified addresses.
//
// Private/loopback targets are allowed by default and blocked when
// `blockPrivate` is set (env `OPTIMUS_BLOCK_PRIVATE_OUTBOUND=1`), which is the
// right setting for an exposed multi-tenant deployment.

/** Schemes any outbound fetch may use. */
export const OUTBOUND_SCHEMES = ['http:', 'https:'] as const;

export interface OutboundCheck {
  ok: boolean;
  /** Human-readable reason when `ok` is false. */
  reason: string;
  /** Resolved addresses, when the host was resolved. */
  addresses?: string[];
}

export interface OutboundOptions {
  /** Also reject private and loopback targets. Defaults to the env setting. */
  blockPrivate?: boolean;
  /** Injectable resolver so callers and tests can avoid real DNS. */
  resolver?: (host: string) => string[] | Promise<string[]>;
}

/** Whether private/loopback outbound targets are blocked by configuration. */
export function defaultBlockPrivate(): boolean {
  const raw = (process.env.OPTIMUS_BLOCK_PRIVATE_OUTBOUND ?? '').trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}

/** Strip an IPv6 zone id (`fe80::1%eth0`) and surrounding brackets. */
function bareHost(host: string): string {
  return host.replace(/^\[|\]$/g, '').split('%')[0];
}

function classifyIpv4(octets: number[], blockPrivate: boolean): string | null {
  const [a, b] = octets;
  const addr = octets.join('.');
  if (a === 0) return `unspecified or reserved address blocked: ${addr}`;
  if (a === 169 && b === 254) return `link-local address blocked (SSRF metadata risk): ${addr}`;
  if (a >= 224) return `multicast or reserved address blocked: ${addr}`;
  if (
    blockPrivate &&
    (a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127))
  ) {
    return `private or loopback address blocked: ${addr}`;
  }
  return null;
}

/** Expand an IPv6 literal to 8 groups, or null when it is not one. */
export function parseIpv6(input: string): number[] | null {
  const host = bareHost(input);
  if (!host.includes(':')) return null;

  const expand = (part: string): number[] | null => {
    if (!part) return [];
    const segments = part.split(':');
    const groups: number[] = [];
    for (let i = 0; i < segments.length; i += 1) {
      const segment = segments[i];
      if (segment.includes('.')) {
        if (i !== segments.length - 1) return null; // embedded IPv4 must be last
        const v4 = segment.split('.').map(Number);
        if (v4.length !== 4 || v4.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
        groups.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(segment)) return null;
        groups.push(parseInt(segment, 16));
      }
    }
    return groups;
  };

  const doubleColon = host.indexOf('::');
  const head = expand(doubleColon >= 0 ? host.slice(0, doubleColon) : host);
  if (!head) return null;
  if (doubleColon < 0) return head.length === 8 ? head : null;

  const tail = expand(host.slice(doubleColon + 2));
  if (!tail) return null;
  if (head.length + tail.length > 8) return null;
  return [...head, ...new Array(8 - head.length - tail.length).fill(0), ...tail];
}

/**
 * Classify one address. Returns a rejection reason, or null when allowed.
 * Returns null for a hostname that is not an IP literal — the caller resolves it.
 */
export function classifyAddress(address: string, options: { blockPrivate?: boolean } = {}): string | null {
  const blockPrivate = options.blockPrivate ?? defaultBlockPrivate();
  const host = bareHost(address);

  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const octets = v4.slice(1, 5).map(Number);
    if (octets.some((n) => n > 255)) return `invalid IPv4 address: ${host}`;
    return classifyIpv4(octets, blockPrivate);
  }

  const groups = parseIpv6(host);
  if (!groups) return null;

  // IPv4-mapped (::ffff:169.254.169.254) — judge the embedded v4. Only the
  // 0xffff form: `::1` is loopback, not 0.0.0.1.
  const firstFiveZero = groups.slice(0, 5).every((g) => g === 0);
  if (firstFiveZero && groups[5] === 0xffff) {
    return classifyIpv4([groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff], blockPrivate);
  }

  const first = groups[0];
  if ((first & 0xffc0) === 0xfe80) return `link-local address blocked (SSRF metadata risk): ${host}`;
  if (groups.every((g) => g === 0)) return `unspecified address blocked: ${host}`;
  if ((first & 0xff00) === 0xff00) return `multicast address blocked: ${host}`;
  if (blockPrivate && (first & 0xfe00) === 0xfc00) return `private address blocked: ${host}`;
  if (blockPrivate && groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return `loopback address blocked: ${host}`;
  if (blockPrivate && groups.slice(0, 7).every((g) => g === 0) && groups[7] === 0) return `unspecified address blocked: ${host}`;
  return null;
}

/**
 * Validate an outbound URL without DNS. IP literals are classified directly;
 * a hostname is accepted as `addresses: []` and must be resolved by
 * `checkOutboundUrl` before it is trusted.
 */
export function checkOutboundUrlLiteral(url: string, options: OutboundOptions = {}): OutboundCheck {
  if (typeof url !== 'string' || !url.trim()) return { ok: false, reason: 'URL is required' };

  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return { ok: false, reason: `unparseable URL: ${url}` };
  }

  if (!(OUTBOUND_SCHEMES as readonly string[]).includes(parsed.protocol)) {
    return { ok: false, reason: `scheme must be http or https, got '${parsed.protocol.replace(':', '') || '(none)'}'` };
  }

  const host = bareHost(parsed.hostname);
  if (!host) return { ok: false, reason: 'URL has no host' };

  const literal = classifyAddress(host, options);
  if (literal) return { ok: false, reason: literal };

  const isIpLiteral = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || parseIpv6(host) !== null;
  return { ok: true, reason: 'ok', addresses: isIpLiteral ? [host] : [] };
}

/** Default resolver: every address the host maps to (A + AAAA). */
async function resolveHost(host: string): Promise<string[]> {
  const { lookup } = await import('node:dns/promises');
  const results = await lookup(host, { all: true });
  return results.map((r) => r.address);
}

/**
 * Validate a user-supplied outbound URL, resolving the host first. Fails closed:
 * a host that does not resolve, or any address that is disallowed, rejects the URL.
 */
export async function checkOutboundUrl(url: string, options: OutboundOptions = {}): Promise<OutboundCheck> {
  const literal = checkOutboundUrlLiteral(url, options);
  if (!literal.ok) return literal;
  if (literal.addresses && literal.addresses.length > 0) return literal;

  const host = bareHost(new URL(url.trim()).hostname);
  const resolve = options.resolver ?? resolveHost;

  let addresses: string[];
  try {
    addresses = await resolve(host);
  } catch (err) {
    return { ok: false, reason: `host does not resolve: ${err instanceof Error ? err.message : String(err)}` };
  }
  if (addresses.length === 0) return { ok: false, reason: 'host does not resolve' };

  for (const address of addresses) {
    const reason = classifyAddress(address, options);
    if (reason) return { ok: false, reason, addresses };
  }
  return { ok: true, reason: 'ok', addresses };
}
