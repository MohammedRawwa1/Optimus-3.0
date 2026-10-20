/**
 * Plugin storage — durable per-plugin key/value with a quota.
 *
 * Mined from hermes' `plugin_storage`. Each plugin gets one JSON file under a
 * shared directory, capped at a byte quota so a runaway plugin cannot fill the
 * disk. Writes are atomic; exceeding the quota throws (the caller fails closed
 * rather than silently dropping the write).
 */

import fs from 'node:fs';
import path from 'node:path';

export interface PluginStorageOptions {
  pluginId: string;
  dir: string;
  /** Maximum serialized size in bytes. Default 1 MiB. */
  quotaBytes?: number;
}

export class PluginStorage {
  private readonly filePath: string;
  private readonly quotaBytes: number;
  private data: Record<string, unknown> = {};

  constructor(options: PluginStorageOptions) {
    if (!/^[a-zA-Z0-9._-]+$/.test(options.pluginId)) {
      throw new Error(`invalid plugin id: ${options.pluginId}`);
    }
    this.filePath = path.join(options.dir, `${options.pluginId}.json`);
    this.quotaBytes = options.quotaBytes ?? 1024 * 1024;
    this.load();
  }

  set(key: string, value: unknown): void {
    const next = { ...this.data, [key]: value };
    const size = Buffer.byteLength(JSON.stringify(next), 'utf-8');
    if (size > this.quotaBytes) {
      throw new Error(`plugin "${path.basename(this.filePath)}" storage quota exceeded: ${size} > ${this.quotaBytes} bytes`);
    }
    this.data = next;
    this.persist();
  }

  get<T = unknown>(key: string): T | undefined {
    return this.data[key] as T | undefined;
  }

  delete(key: string): boolean {
    if (!(key in this.data)) return false;
    delete this.data[key];
    this.persist();
    return true;
  }

  keys(): string[] {
    return Object.keys(this.data).sort();
  }

  usageBytes(): number {
    return Buffer.byteLength(JSON.stringify(this.data), 'utf-8');
  }

  quota(): number {
    return this.quotaBytes;
  }

  private load(): void {
    try {
      this.data = JSON.parse(fs.readFileSync(this.filePath, 'utf-8')) as Record<string, unknown>;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') throw err;
      this.data = {};
    }
  }

  private persist(): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data), 'utf-8');
    fs.renameSync(tmp, this.filePath);
  }
}

export function createPluginStorage(options: PluginStorageOptions): PluginStorage {
  return new PluginStorage(options);
}
