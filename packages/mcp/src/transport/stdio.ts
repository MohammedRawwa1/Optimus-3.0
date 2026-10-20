/**
 * Stdio Transport — Adapted from ruflo-main/v3/mcp/transport/stdio.ts
 *
 * Standard I/O transport for MCP communication using JSON-RPC over stdin/stdout.
 * Implements readline-based line-by-line JSON parsing with streaming support.
 */

import { EventEmitter } from 'events';
import * as readline from 'readline';

export interface StdioTransportConfig {
  inputStream?: NodeJS.ReadableStream;
  outputStream?: NodeJS.WritableStream;
  maxMessageSize?: number;
}

export interface MessageHandler {
  (message: Record<string, unknown>): Promise<Record<string, unknown> | void>;
}

export class StdioTransport extends EventEmitter {
  public readonly type = 'stdio' as const;
  private running = false;
  private rl?: readline.Interface;
  private requestHandler?: MessageHandler;
  private messagesReceived = 0;
  private messagesSent = 0;
  private inputStream: NodeJS.ReadableStream;
  private outputStream: NodeJS.WritableStream;
  private maxMessageSize: number;

  constructor(config: StdioTransportConfig = {}) {
    super();
    this.inputStream = config.inputStream || process.stdin;
    this.outputStream = config.outputStream || process.stdout;
    this.maxMessageSize = config.maxMessageSize || 10 * 1024 * 1024;
  }

  async start(): Promise<void> {
    if (this.running) throw new Error('Stdio transport already running');
    this.rl = readline.createInterface({ input: this.inputStream, crlfDelay: Infinity });
    this.rl.on('line', (line) => this.handleLine(line));
    this.rl.on('close', () => { this.running = false; this.emit('close'); });
    this.inputStream.on('error', (err) => { this.emit('error', err); });
    this.running = true;
  }

  async stop(): Promise<void> {
    if (!this.running) return;
    this.running = false;
    this.rl?.close();
    this.rl = undefined;
  }

  onRequest(handler: MessageHandler): void {
    this.requestHandler = handler;
  }

  async send(message: Record<string, unknown>): Promise<void> {
    const json = JSON.stringify(message);
    return new Promise((resolve, reject) => {
      this.outputStream.write(json + '\n', (err) => {
        if (err) reject(err);
        else { this.messagesSent++; resolve(); }
      });
    });
  }

  private async handleLine(line: string): Promise<void> {
    if (!line.trim()) return;
    if (line.length > this.maxMessageSize) { this.emit('error', new Error('Message too large')); return; }
    try {
      const message = JSON.parse(line);
      this.messagesReceived++;
      if (this.requestHandler) {
        const response = await this.requestHandler(message);
        if (response) await this.send(response);
      }
    } catch (err) {
      this.emit('error', err);
    }
  }

  getStats() { return { messagesReceived: this.messagesReceived, messagesSent: this.messagesSent, running: this.running }; }
}

export function createStdioTransport(config?: StdioTransportConfig): StdioTransport {
  return new StdioTransport(config);
}
