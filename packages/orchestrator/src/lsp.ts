/**
 * LSP Seam — language-server navigation as a first-class capability.
 *
 * A minimal, correct Language Server Protocol client: JSON-RPC 2.0 messages
 * framed with `Content-Length` headers over a transport (stdio by default). It
 * supports the navigation primitives an agent actually uses — go-to-definition,
 * find-references, hover — and **fails closed**: if no server command is
 * configured or the process cannot be started, calls reject rather than
 * returning fabricated results.
 *
 * The transport is injectable so the protocol layer is testable without
 * spawning a real language server.
 */

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';

// =============================================================================
// Types
// =============================================================================

export interface LspPosition {
  line: number;
  character: number;
}

export interface LspRange {
  start: LspPosition;
  end: LspPosition;
}

export interface LspLocation {
  uri: string;
  range: LspRange;
}

export interface LspServerSpec {
  /** Executable, e.g. `typescript-language-server`. */
  command: string;
  args?: string[];
  /** Workspace root advertised in `initialize`. */
  rootPath?: string;
  /** Default language id used when opening documents. */
  languageId?: string;
  /** Milliseconds to wait for a response. Default 10000. */
  requestTimeoutMs?: number;
}

export interface LspTransport {
  send(message: unknown): void;
  onMessage(handler: (message: LspNotification) => void): void;
  onError(handler: (error: Error) => void): void;
  close(): void;
}

interface LspNotification {
  id?: number | string;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string };
}

// =============================================================================
// Framing
// =============================================================================

/** Encode one JSON-RPC message with the `Content-Length` header LSP requires. */
export function encodeLspMessage(message: unknown): string {
  const body = JSON.stringify(message);
  return `Content-Length: ${Buffer.byteLength(body, 'utf-8')}\r\n\r\n${body}`;
}

/**
 * Decode as many complete framed messages as `buffer` holds, returning the
 * remaining bytes so a caller can keep streaming.
 */
export function decodeLspMessages(buffer: string): { messages: LspNotification[]; rest: string } {
  const messages: LspNotification[] = [];
  let rest = buffer;

  while (true) {
    const headerEnd = rest.indexOf('\r\n\r\n');
    if (headerEnd === -1) break;
    const header = rest.slice(0, headerEnd);
    const match = /Content-Length:\s*(\d+)/i.exec(header);
    if (!match) {
      // Malformed header — drop it to avoid an infinite loop.
      rest = rest.slice(headerEnd + 4);
      continue;
    }
    const length = Number(match[1]);
    const bodyStart = headerEnd + 4;
    if (rest.length < bodyStart + length) break;
    const body = rest.slice(bodyStart, bodyStart + length);
    rest = rest.slice(bodyStart + length);
    try {
      messages.push(JSON.parse(body) as LspNotification);
    } catch {
      /* skip unparseable body */
    }
  }

  return { messages, rest };
}

// =============================================================================
// Stdio transport
// =============================================================================

export function createStdioTransport(spec: LspServerSpec): LspTransport {
  let child: ChildProcessWithoutNullStreams;
  try {
    child = spawn(spec.command, spec.args ?? [], { stdio: ['pipe', 'pipe', 'pipe'] });
  } catch (err) {
    throw new Error(`Failed to start LSP server "${spec.command}": ${err instanceof Error ? err.message : String(err)}`);
  }

  const messageHandlers: Array<(m: LspNotification) => void> = [];
  const errorHandlers: Array<(e: Error) => void> = [];
  let buffer = '';

  child.stdout.setEncoding('utf-8');
  child.stdout.on('data', (chunk: string) => {
    buffer += chunk;
    const { messages, rest } = decodeLspMessages(buffer);
    buffer = rest;
    for (const message of messages) for (const handler of messageHandlers) handler(message);
  });
  child.on('error', (err) => { for (const handler of errorHandlers) handler(err); });
  child.on('exit', () => {
    for (const handler of errorHandlers) handler(new Error(`LSP server "${spec.command}" exited`));
  });

  return {
    send: (message) => child.stdin.write(encodeLspMessage(message)),
    onMessage: (handler) => { messageHandlers.push(handler); },
    onError: (handler) => { errorHandlers.push(handler); },
    close: () => { child.kill(); },
  };
}

// =============================================================================
// Client
// =============================================================================

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class LspClient {
  private transport: LspTransport;
  private spec: LspServerSpec;
  private nextId = 1;
  private pending: Map<number, Pending> = new Map();
  private opened: Set<string> = new Set();
  private initialized = false;
  private closed = false;

  constructor(spec: LspServerSpec, transport?: LspTransport) {
    this.spec = spec;
    this.transport = transport ?? createStdioTransport(spec);
    this.transport.onMessage((message) => this.handleMessage(message));
    this.transport.onError((error) => this.failAll(error));
  }

  /** Perform the LSP handshake. Safe to call more than once. */
  async start(): Promise<void> {
    if (this.initialized) return;
    const rootPath = this.spec.rootPath ?? process.cwd();
    await this.request('initialize', {
      processId: process.pid,
      rootUri: pathToUri(rootPath),
      capabilities: {
        textDocument: {
          definition: { linkSupport: false },
          references: {},
          hover: { contentFormat: ['markdown', 'plaintext'] },
        },
      },
    });
    this.notify('initialized', {});
    this.initialized = true;
  }

  async definition(uri: string, line: number, character: number): Promise<LspLocation[]> {
    await this.ensureOpen(uri);
    const result = await this.request('textDocument/definition', { textDocument: { uri }, position: { line, character } });
    return normalizeLocations(result);
  }

  async references(uri: string, line: number, character: number): Promise<LspLocation[]> {
    await this.ensureOpen(uri);
    const result = await this.request('textDocument/references', {
      textDocument: { uri },
      position: { line, character },
      context: { includeDeclaration: true },
    });
    return normalizeLocations(result);
  }

  async hover(uri: string, line: number, character: number): Promise<string | null> {
    await this.ensureOpen(uri);
    const result = (await this.request('textDocument/hover', { textDocument: { uri }, position: { line, character } })) as
      | { contents?: unknown }
      | null;
    if (!result?.contents) return null;
    return typeof result.contents === 'string' ? result.contents : JSON.stringify(result.contents);
  }

  close(): void {
    this.closed = true;
    this.failAll(new Error('LSP client closed'));
    this.transport.close();
  }

  // ── Internals ──────────────────────────────────────────────────────────

  private async ensureOpen(uri: string): Promise<void> {
    await this.start();
    if (this.opened.has(uri)) return;
    this.opened.add(uri);
    this.notify('textDocument/didOpen', {
      textDocument: { uri, languageId: this.spec.languageId ?? 'plaintext', version: 1, text: '' },
    });
  }

  private notify(method: string, params: unknown): void {
    this.transport.send({ jsonrpc: '2.0', method, params });
  }

  private request(method: string, params: unknown): Promise<unknown> {
    if (this.closed) return Promise.reject(new Error('LSP client closed'));
    const id = this.nextId++;
    const timeout = this.spec.requestTimeoutMs ?? 10_000;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`LSP request "${method}" timed out after ${timeout}ms`));
      }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      this.transport.send({ jsonrpc: '2.0', id, method, params });
    });
  }

  private handleMessage(message: LspNotification): void {
    if (message.id === undefined) return; // server→client notification; ignore
    const pending = this.pending.get(Number(message.id));
    if (!pending) return;
    this.pending.delete(Number(message.id));
    clearTimeout(pending.timer);
    if (message.error) pending.reject(new Error(message.error.message));
    else pending.resolve(message.result);
  }

  private failAll(error: Error): void {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(error);
      this.pending.delete(id);
    }
  }
}

// =============================================================================
// Helpers
// =============================================================================

function normalizeLocations(result: unknown): LspLocation[] {
  if (!result) return [];
  const items = Array.isArray(result) ? result : [result];
  const locations: LspLocation[] = [];
  for (const item of items as Array<Record<string, unknown>>) {
    // LocationLink uses targetUri/targetRange; Location uses uri/range.
    const uri = (item.uri ?? item.targetUri) as string | undefined;
    const range = (item.range ?? item.targetRange) as LspRange | undefined;
    if (uri && range) locations.push({ uri, range });
  }
  return locations;
}

function pathToUri(target: string): string {
  let p = target.replace(/\\/g, '/');
  if (!p.startsWith('/')) p = `/${p}`;
  return `file://${encodeURI(p)}`;
}

export function createLspClient(spec: LspServerSpec): LspClient {
  return new LspClient(spec);
}
