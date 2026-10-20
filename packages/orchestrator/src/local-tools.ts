/**
 * Local Agent Toolkit — Optimus 3.0
 *
 * Real, sandboxed tools a local agent can call: read/write/list files inside a
 * workspace root, run allow-listed commands, and fetch web URLs. Every tool
 * returns a structured result and enforces its own guardrails so the same
 * toolkit can be exposed over MCP or the REST API without arbitrary access.
 *
 * Patterns ported from deepseek-harness (packages/fs, packages/terminal,
 * packages/sandbox) and hermes-agent (tools/toolsets).
 */

import { EventBus, globalEventBus } from '@optimus/core';
import { isPrivateHost } from './ssrf.js';
import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

// =============================================================================
// Types
// =============================================================================

export interface LocalToolkitConfig {
  /** All file operations are confined to this directory. */
  workspaceRoot?: string;
  /** Enable the run_command tool (default: OPTIMUS_TOOLS_SHELL === 'true'). */
  allowShell?: boolean;
  /** Enable the fetch_url tool (default true). */
  allowNetwork?: boolean;
  /** Allow fetching private/loopback addresses (default: OPTIMUS_TOOLS_ALLOW_PRIVATE === 'true'). */
  allowPrivateNetwork?: boolean;
  maxReadBytes?: number;
  maxWriteBytes?: number;
  commandTimeoutMs?: number;
  maxOutputBytes?: number;
  allowedCommands?: string[];
}

export interface LocalTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (args: Record<string, unknown>) => Promise<Record<string, unknown>>;
}

const DEFAULT_ALLOWED_COMMANDS = [
  'node', 'npm', 'pnpm', 'npx', 'tsc', 'git', 'python', 'python3', 'pip', 'pip3',
  'ls', 'cat', 'echo', 'pwd', 'grep', 'find', 'head', 'tail', 'wc', 'sort', 'uniq',
  'mkdir', 'rm', 'cp', 'mv', 'touch', 'curl', 'jq',
];

// =============================================================================
// LocalToolkit
// =============================================================================

export class LocalToolkit {
  private root: string;
  private allowShell: boolean;
  private allowNetwork: boolean;
  private allowPrivateNetwork: boolean;
  private maxReadBytes: number;
  private maxWriteBytes: number;
  private commandTimeoutMs: number;
  private maxOutputBytes: number;
  private allowedCommands: Set<string>;

  constructor(config: LocalToolkitConfig = {}) {
    this.root = path.resolve(config.workspaceRoot || process.env.OPTIMUS_WORKSPACE || process.cwd());
    this.allowShell = config.allowShell ?? process.env.OPTIMUS_TOOLS_SHELL === 'true';
    this.allowNetwork = config.allowNetwork ?? true;
    this.allowPrivateNetwork = config.allowPrivateNetwork ?? process.env.OPTIMUS_TOOLS_ALLOW_PRIVATE === 'true';
    this.maxReadBytes = config.maxReadBytes ?? 1_000_000;
    this.maxWriteBytes = config.maxWriteBytes ?? 5_000_000;
    this.commandTimeoutMs = config.commandTimeoutMs ?? 20_000;
    this.maxOutputBytes = config.maxOutputBytes ?? 100_000;
    this.allowedCommands = new Set(config.allowedCommands ?? DEFAULT_ALLOWED_COMMANDS);
  }

  get workspaceRoot(): string {
    return this.root;
  }

  /** Resolve a user path inside the workspace, rejecting escapes. */
  private resolveSafe(input: unknown): string {
    const rel = typeof input === 'string' && input.length > 0 ? input : '.';
    const resolved = path.resolve(this.root, rel);
    const relToRoot = path.relative(this.root, resolved);
    if (relToRoot.startsWith('..') || path.isAbsolute(relToRoot)) {
      throw new Error(`Path escapes the workspace root: ${rel}`);
    }
    return resolved;
  }

  private truncate(text: string): { text: string; truncated: boolean } {
    if (text.length <= this.maxOutputBytes) return { text, truncated: false };
    return { text: text.slice(0, this.maxOutputBytes), truncated: true };
  }

  // ---------------------------------------------------------------------------
  // Filesystem + shell primitives — the `fs` / `shell` seams's concrete backing.
  // The tool handlers below are thin adapters over these methods, so a consumer
  // can resolve the seam and call one operation without going through a tool.
  // ---------------------------------------------------------------------------

  /** Read a UTF-8 file inside the workspace. */
  async readFile(pathInput: unknown, maxBytes?: number): Promise<Record<string, unknown>> {
    const filePath = this.resolveSafe(pathInput);
    const stat = await fs.stat(filePath);
    if (stat.isDirectory()) return { error: 'Path is a directory — use list_dir' };
    const cap = Math.min(Number(maxBytes) || this.maxReadBytes, this.maxReadBytes);
    const handle = await fs.open(filePath, 'r');
    try {
      const buffer = Buffer.alloc(Math.min(cap, stat.size));
      await handle.read(buffer, 0, buffer.length, 0);
      return { path: pathInput, size: stat.size, truncated: stat.size > buffer.length, content: buffer.toString('utf-8') };
    } finally {
      await handle.close();
    }
  }

  /** Create or overwrite a UTF-8 file inside the workspace. */
  async writeFile(pathInput: unknown, content: string): Promise<Record<string, unknown>> {
    const bytes = Buffer.byteLength(content, 'utf-8');
    if (bytes > this.maxWriteBytes) throw new Error(`Content exceeds max write size (${this.maxWriteBytes} bytes)`);
    const filePath = this.resolveSafe(pathInput);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, content, 'utf-8');
    return { path: pathInput, bytesWritten: bytes };
  }

  /** List a directory inside the workspace. */
  async listDir(pathInput?: unknown): Promise<Record<string, unknown>> {
    const dirPath = this.resolveSafe(pathInput);
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    return {
      path: pathInput ?? '.',
      entries: entries.slice(0, 500).map((e) => ({ name: e.name, type: e.isDirectory() ? 'dir' : 'file' })),
    };
  }

  /** Run an allow-listed command (no shell) inside the workspace. */
  async run(command: string, args: unknown[] = [], cwd?: unknown): Promise<Record<string, unknown>> {
    return this.runCommand({ command, args, cwd: cwd ?? '.' });
  }

  // ---------------------------------------------------------------------------
  // Tools
  // ---------------------------------------------------------------------------

  listTools(): LocalTool[] {
    const tools: LocalTool[] = [
      {
        name: 'read_file',
        description: 'Read a UTF-8 text file from the agent workspace. Provide a path relative to the workspace root.',
        inputSchema: {
          type: 'object',
          required: ['path'],
          properties: {
            path: { type: 'string', description: 'File path relative to the workspace root' },
            maxBytes: { type: 'number', description: 'Optional cap on bytes read' },
          },
        },
        handler: async (args) => this.readFile(args.path, Number(args.maxBytes) || undefined),
      },
      {
        name: 'write_file',
        description: 'Create or overwrite a UTF-8 text file in the agent workspace.',
        inputSchema: {
          type: 'object',
          required: ['path', 'content'],
          properties: {
            path: { type: 'string', description: 'File path relative to the workspace root' },
            content: { type: 'string', description: 'File contents' },
          },
        },
        handler: async (args) => this.writeFile(args.path, String(args.content ?? '')),
      },
      {
        name: 'list_dir',
        description: 'List files and directories in the agent workspace.',
        inputSchema: {
          type: 'object',
          properties: { path: { type: 'string', description: 'Directory path relative to the workspace root (default ".")' } },
        },
        handler: async (args) => this.listDir(args.path),
      },
      {
        name: 'run_command',
        description:
          'Run an allow-listed command inside the workspace (no shell). Disabled unless OPTIMUS_TOOLS_SHELL=true. ' +
          'Pass the executable as "command" and arguments as an array.',
        inputSchema: {
          type: 'object',
          required: ['command'],
          properties: {
            command: { type: 'string', description: 'Executable name (must be allow-listed)' },
            args: { type: 'array', items: { type: 'string' }, description: 'Arguments (no shell interpolation)' },
            cwd: { type: 'string', description: 'Working directory relative to the workspace root' },
          },
        },
        handler: async (args) => this.runCommand(args),
      },
      {
        name: 'fetch_url',
        description: 'Fetch a web URL and return its text content (HTML tags stripped). SSRF-guarded.',
        inputSchema: {
          type: 'object',
          required: ['url'],
          properties: {
            url: { type: 'string', description: 'Absolute http(s) URL' },
            maxChars: { type: 'number', description: 'Max characters to return (default 20000)' },
          },
        },
        handler: async (args) => this.fetchUrl(args),
      },
      {
        name: 'workspace_info',
        description: 'Report the toolkit workspace root and which capabilities are enabled.',
        inputSchema: { type: 'object', properties: {} },
        handler: async () => ({
          workspaceRoot: this.root,
          shellEnabled: this.allowShell,
          networkEnabled: this.allowNetwork,
          allowedCommands: Array.from(this.allowedCommands),
        }),
      },
    ];

    if (!this.allowShell) {
      tools.find((t) => t.name === 'run_command')!.handler = async () => ({
        error: 'Shell execution is disabled. Set OPTIMUS_TOOLS_SHELL=true to enable run_command.',
      });
    }
    if (!this.allowNetwork) {
      tools.find((t) => t.name === 'fetch_url')!.handler = async () => ({
        error: 'Network access is disabled. Set OPTIMUS_TOOLS_NETWORK=true to enable fetch_url.',
      });
    }

    return tools;
  }

  private async runCommand(args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const command = String(args.command ?? '').trim();
    if (!command) return { error: 'command is required' };
    if (!this.allowedCommands.has(command)) {
      return { error: `Command not allow-listed: ${command}`, allowedCommands: Array.from(this.allowedCommands) };
    }
    const cmdArgs = Array.isArray(args.args) ? args.args.map((a) => String(a)) : [];
    const cwd = this.resolveSafe(args.cwd);

    try {
      const { stdout, stderr } = await execFileAsync(command, cmdArgs, {
        cwd,
        timeout: this.commandTimeoutMs,
        maxBuffer: this.maxOutputBytes * 4,
        windowsHide: true,
      });
      const out = this.truncate(stdout);
      const err = this.truncate(stderr);
      globalEventBus.emit(EventBus.createEvent('system:info', 'local-toolkit', { action: 'run_command', command, ok: true }));
      return { command, exitCode: 0, stdout: out.text, stdoutTruncated: out.truncated, stderr: err.text, stderrTruncated: err.truncated };
    } catch (err: unknown) {
      const e = err as { code?: number; stdout?: string; stderr?: string; killed?: boolean; message?: string };
      globalEventBus.emit(EventBus.createEvent('system:warn', 'local-toolkit', { action: 'run_command', command, ok: false }));
      return {
        command,
        exitCode: typeof e.code === 'number' ? e.code : 1,
        stdout: this.truncate(e.stdout ?? '').text,
        stderr: this.truncate(e.stderr ?? e.message ?? '').text,
        timedOut: e.killed === true,
      };
    }
  }

  private async fetchUrl(args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const raw = String(args.url ?? '');
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return { error: `Invalid URL: ${raw}` };
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return { error: 'Only http(s) URLs are supported' };
    }
    if (!this.allowPrivateNetwork && isPrivateHost(url.hostname)) {
      return { error: `Blocked private/loopback address: ${url.hostname}` };
    }

    const maxChars = Math.min(Number(args.maxChars) || 20000, this.maxOutputBytes);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(url, { signal: controller.signal, redirect: 'follow', headers: { 'User-Agent': 'Optimus/3.0 (+agent)' } });
      const body = await res.text();
      const text = stripHtml(body).slice(0, maxChars);
      return { url: url.toString(), status: res.status, contentType: res.headers.get('content-type') ?? '', truncated: body.length > maxChars, content: text };
    } catch (err: unknown) {
      return { url: url.toString(), error: err instanceof Error ? err.message : String(err) };
    } finally {
      clearTimeout(timer);
    }
  }
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function createLocalToolkit(config?: LocalToolkitConfig): LocalToolkit {
  return new LocalToolkit(config);
}
