/**
 * HTTP Transport — Adapted from ruflo-main/v3/mcp/transport/http.ts
 *
 * HTTP/REST transport for MCP communication with JSON-RPC,
 * health check endpoints, and CORS support.
 */

import { EventEmitter } from 'events';
import * as http from 'http';
import * as url from 'url';

export interface HttpTransportConfig {
  host: string;
  port: number;
  corsEnabled?: boolean;
  maxRequestSize?: string;
}

export class HttpTransport extends EventEmitter {
  public readonly type = 'http' as const;
  private server?: http.Server;
  private running = false;
  private requestHandler?: (msg: Record<string, unknown>) => Promise<Record<string, unknown> | void>;
  private messagesReceived = 0;
  private messagesSent = 0;

  constructor(private config: HttpTransportConfig) { super(); }

  async start(): Promise<void> {
    if (this.running) throw new Error('HTTP transport already running');
    this.server = http.createServer((req, res) => this.handleRequest(req, res));
    return new Promise((resolve) => {
      this.server!.listen(this.config.port, this.config.host, () => {
        this.running = true;
        this.emit('started', `http://${this.config.host}:${this.config.port}`);
        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    if (!this.running) return;
    this.running = false;
    return new Promise((resolve) => { this.server?.close(() => resolve()); });
  }

  onRequest(handler: (msg: Record<string, unknown>) => Promise<Record<string, unknown> | void>): void {
    this.requestHandler = handler;
  }

  private handleRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
    this.setCorsHeaders(res);
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    if (req.method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Method not allowed' }));
      return;
    }

    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', async () => {
      try {
        const message = JSON.parse(body);
        this.messagesReceived++;
        if (this.requestHandler) {
          const response = await this.requestHandler(message);
          if (response) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(response));
            this.messagesSent++;
          } else {
            res.writeHead(204); res.end();
          }
        } else {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'No handler registered' }));
        }
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid JSON' }));
      }
    });
  }

  private setCorsHeaders(res: http.ServerResponse): void {
    if (this.config.corsEnabled !== false) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
  }
}

export function createHttpTransport(config: HttpTransportConfig): HttpTransport {
  return new HttpTransport(config);
}
