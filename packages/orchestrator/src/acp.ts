/**
 * ACP seam — Agent Client Protocol, transport-agnostic.
 *
 * Mined from deepseek-harness's `acp` and hermes' editor integration. Optimus can
 * *serve* ACP so editors (VS Code/Zed) drive it, and *drive* an external agent
 * (Codex/Claude Code) as a subagent over the same protocol. The transport is
 * injected, so the protocol layer is tested without a real editor or subprocess.
 *
 * Fail closed: an unknown method returns a JSON-RPC error, never a half-result.
 */

export interface AcpAgent {
  initialize(params: unknown): Promise<{ name: string; version: string; capabilities: string[] }>;
  newSession(params: { cwd?: string }): Promise<{ sessionId: string }>;
  prompt(params: { sessionId: string; text: string }): Promise<{ content: string; stopReason: string }>;
  cancel?(sessionId: string): void;
}

export interface AcpTransport {
  send(message: unknown): void;
  onMessage(handler: (message: unknown) => void): void;
}

interface AcpRequest {
  jsonrpc?: string;
  id?: number | string;
  method?: string;
  params?: Record<string, unknown>;
}

export interface AcpInitializeResult {
  protocolVersion: number;
  agent: { name: string; version: string };
  capabilities: { prompt: boolean; cancel: boolean; tools: string[] };
}

/** Serves an `AcpAgent` over a transport. Requires an explicit `initialize`. */
export class AcpServer {
  private initialised = false;

  constructor(private readonly agent: AcpAgent, private readonly transport: AcpTransport) {
    this.transport.onMessage((message) => { void this.handle(message); });
  }

  async handle(message: unknown): Promise<void> {
    const req = message as AcpRequest;
    if (!req || req.id === undefined || typeof req.method !== 'string') return; // notification
    try {
      const result = await this.dispatch(req.method, req.params ?? {});
      this.transport.send({ jsonrpc: '2.0', id: req.id, result });
    } catch (err) {
      this.transport.send({
        jsonrpc: '2.0',
        id: req.id,
        error: { code: -32000, message: err instanceof Error ? err.message : String(err) },
      });
    }
  }

  private async dispatch(method: string, params: Record<string, unknown>): Promise<unknown> {
    if (method !== 'initialize' && !this.initialised) {
      throw new Error('ACP session used before initialize');
    }
    switch (method) {
      case 'initialize': {
        const info = await this.agent.initialize(params);
        this.initialised = true;
        const result: AcpInitializeResult = {
          protocolVersion: 1,
          agent: { name: info.name, version: info.version },
          capabilities: { prompt: true, cancel: !!this.agent.cancel, tools: info.capabilities },
        };
        return result;
      }
      case 'session/new':
        return this.agent.newSession(params as { cwd?: string });
      case 'session/prompt':
        return this.agent.prompt(params as { sessionId: string; text: string });
      case 'session/cancel':
        this.agent.cancel?.(String(params.sessionId));
        return {};
      default:
        throw new Error(`unknown ACP method: ${method}`);
    }
  }
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** Drives an external ACP agent (e.g. as a subagent driver). */
export class AcpClient {
  private nextId = 1;
  private pending = new Map<number | string, Pending>();

  constructor(private readonly transport: AcpTransport, private readonly timeoutMs = 30_000) {
    this.transport.onMessage((message) => this.onMessage(message));
  }

  request(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const id = this.nextId++;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`ACP request "${method}" timed out after ${this.timeoutMs}ms`));
      }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.transport.send({ jsonrpc: '2.0', id, method, params });
    });
  }

  initialize(): Promise<AcpInitializeResult> {
    return this.request('initialize', {}) as Promise<AcpInitializeResult>;
  }

  prompt(sessionId: string, text: string): Promise<{ content: string; stopReason: string }> {
    return this.request('session/prompt', { sessionId, text }) as Promise<{ content: string; stopReason: string }>;
  }

  private onMessage(message: unknown): void {
    const msg = message as { id?: number | string; result?: unknown; error?: { message: string } };
    if (msg.id === undefined) return;
    const pending = this.pending.get(msg.id);
    if (!pending) return;
    this.pending.delete(msg.id);
    clearTimeout(pending.timer);
    if (msg.error) pending.reject(new Error(msg.error.message));
    else pending.resolve(msg.result);
  }
}

export function createAcpServer(agent: AcpAgent, transport: AcpTransport): AcpServer {
  return new AcpServer(agent, transport);
}

export function createAcpClient(transport: AcpTransport, timeoutMs?: number): AcpClient {
  return new AcpClient(transport, timeoutMs);
}
