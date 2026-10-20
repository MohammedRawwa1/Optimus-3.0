import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalToolkit } from './local-tools.js';

let dir: string;
let toolkit: LocalToolkit;

const tool = (name: string) => toolkit.listTools().find((t) => t.name === name)!;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'optimus-tools-'));
  toolkit = new LocalToolkit({ workspaceRoot: dir, allowShell: false, allowNetwork: true, allowPrivateNetwork: false });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('LocalToolkit', () => {
  it('writes and reads files inside the workspace', async () => {
    const write = await tool('write_file').handler({ path: 'notes/hello.txt', content: 'hello optimus' });
    expect(write.bytesWritten).toBe(Buffer.byteLength('hello optimus', 'utf-8'));

    const read = await tool('read_file').handler({ path: 'notes/hello.txt' });
    expect(read.content).toBe('hello optimus');
    expect(read.truncated).toBe(false);
  });

  it('lists directories', async () => {
    await tool('write_file').handler({ path: 'a.txt', content: 'a' });
    await tool('write_file').handler({ path: 'sub/b.txt', content: 'b' });
    const listed = await tool('list_dir').handler({ path: '.' });
    const names = (listed.entries as Array<{ name: string }>).map((e) => e.name);
    expect(names).toContain('a.txt');
    expect(names).toContain('sub');
  });

  it('rejects paths that escape the workspace', async () => {
    await expect(tool('read_file').handler({ path: '../../../etc/passwd' })).rejects.toThrow(/escapes the workspace/);
    await expect(tool('write_file').handler({ path: '../evil.txt', content: 'x' })).rejects.toThrow(/escapes the workspace/);
  });

  it('disables shell by default and enables allow-listed commands', async () => {
    const disabled = await tool('run_command').handler({ command: 'node', args: ['-v'] });
    expect(String(disabled.error)).toMatch(/disabled/i);

    const enabled = new LocalToolkit({ workspaceRoot: dir, allowShell: true, allowedCommands: ['node'] });
    const run = enabled.listTools().find((t) => t.name === 'run_command')!;
    const result = await run.handler({ command: 'node', args: ['-e', 'process.stdout.write("ok")'] });
    expect(String(result.stdout)).toContain('ok');

    const blocked = await run.handler({ command: 'definitely-not-allowed' });
    expect(String(blocked.error)).toMatch(/allow-listed/);
  });

  it('blocks private/loopback URLs and rejects non-http schemes', async () => {
    const fetchTool = tool('fetch_url');
    const blocked = await fetchTool.handler({ url: 'http://localhost:3100/secret' });
    expect(String(blocked.error)).toMatch(/private|loopback/i);

    const badScheme = await fetchTool.handler({ url: 'file:///etc/passwd' });
    expect(String(badScheme.error)).toMatch(/http/i);
  });

  it('reports workspace capabilities', async () => {
    const info = await tool('workspace_info').handler({});
    expect(info.workspaceRoot).toBe(dir);
    expect(info.shellEnabled).toBe(false);
    expect(Array.isArray(info.allowedCommands)).toBe(true);
  });
});
