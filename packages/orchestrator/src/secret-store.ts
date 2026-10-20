/**
 * Secret store — encrypted-at-rest key/value storage.
 *
 * Encrypted secret storage. Values are encrypted with
 * AES-256-GCM (authenticated) and persisted as `{ iv, tag, data }` per key.
 * Reads on a wrong key fail (GCM auth failure) rather than returning garbage.
 * Writes are atomic (tmp file + rename) so a crash never truncates the store.
 *
 * The key is 32 bytes, supplied directly, as 64 hex chars, or base64. Loading
 * from the environment requires `OPTIMUS_SECRET_KEY`; absent it, construction
 * throws — the store never silently writes plaintext.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

interface EncryptedRecord {
  iv: string;
  tag: string;
  data: string;
}

interface StoreFile {
  v: 1;
  entries: Record<string, EncryptedRecord>;
}

export interface SecretStoreOptions {
  filePath: string;
  key: Buffer | string;
}

export class SecretStore {
  private readonly filePath: string;
  private readonly key: Buffer;
  private records: Map<string, EncryptedRecord> = new Map();

  constructor(options: SecretStoreOptions) {
    this.filePath = options.filePath;
    this.key = normaliseKey(options.key);
    this.load();
  }

  /** Build a store using `OPTIMUS_SECRET_KEY`. Throws when it is not set. */
  static fromEnv(filePath: string): SecretStore {
    const key = process.env.OPTIMUS_SECRET_KEY;
    if (!key) throw new Error('OPTIMUS_SECRET_KEY is not set');
    return new SecretStore({ filePath, key });
  }

  /** Generate a 64-hex-char key suitable for `OPTIMUS_SECRET_KEY`. */
  static generateKey(): string {
    return crypto.randomBytes(32).toString('hex');
  }

  set(name: string, value: string): void {
    this.records.set(name, this.encrypt(value));
    this.persist();
  }

  get(name: string): string | undefined {
    const record = this.records.get(name);
    if (!record) return undefined;
    return this.decrypt(record);
  }

  has(name: string): boolean {
    return this.records.has(name);
  }

  delete(name: string): boolean {
    const deleted = this.records.delete(name);
    if (deleted) this.persist();
    return deleted;
  }

  list(): string[] {
    return [...this.records.keys()].sort();
  }

  private encrypt(plain: string): EncryptedRecord {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const data = Buffer.concat([cipher.update(plain, 'utf-8'), cipher.final()]);
    return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') };
  }

  private decrypt(record: EncryptedRecord): string {
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, Buffer.from(record.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(record.tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(record.data, 'base64')), decipher.final()]).toString('utf-8');
  }

  private load(): void {
    try {
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as StoreFile;
      this.records = new Map(Object.entries(parsed.entries ?? {}));
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') throw err;
      this.records = new Map();
    }
  }

  private persist(): void {
    const file: StoreFile = { v: 1, entries: Object.fromEntries(this.records) };
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(file), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }
}

function normaliseKey(key: Buffer | string): Buffer {
  if (Buffer.isBuffer(key)) {
    if (key.length !== 32) throw new Error(`secret store key must be 32 bytes, got ${key.length}`);
    return key;
  }
  if (/^[0-9a-fA-F]{64}$/.test(key)) return Buffer.from(key, 'hex');
  const decoded = Buffer.from(key, 'base64');
  if (decoded.length === 32) return decoded;
  throw new Error('secret store key must be 32 bytes (raw), 64 hex chars, or base64');
}
