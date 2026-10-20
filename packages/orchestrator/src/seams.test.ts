import { describe, it, expect, vi } from 'vitest';
import { ServiceRegistry } from '@optimus/plugin-system';
import {
  defineCoreSeams,
  registerCoreSeams,
  llmProvider,
  fsProvider,
  shellProvider,
  toolsProvider,
  LLM_SEAM,
  FS_SEAM,
  SHELL_SEAM,
  TOOLS_SEAM,
  type LlmService,
  type FsService,
  type ShellService,
  type ToolsService,
} from './seams.js';

function fakeToolkit(): FsService & ShellService {
  return {
    readFile: vi.fn(async (p) => ({ path: p, content: 'data' })),
    writeFile: vi.fn(async (p, content) => ({ path: p, bytesWritten: content.length })),
    listDir: vi.fn(async (p) => ({ path: p ?? '.', entries: [] })),
    run: vi.fn(async (command, args) => ({ command, args, exitCode: 0 })),
  };
}

describe('core seams', () => {
  it('declares the four seams idempotently', () => {
    const registry = new ServiceRegistry();
    defineCoreSeams(registry);
    defineCoreSeams(registry);
    expect(registry.list().map((s) => s.name).sort()).toEqual([FS_SEAM, LLM_SEAM, SHELL_SEAM, TOOLS_SEAM].sort());
  });

  it('registers and resolves every provider', async () => {
    const registry = new ServiceRegistry();
    const toolkit = fakeToolkit();
    const llm: LlmService = { execute: vi.fn(async () => ({ id: 'r', model: 'm', content: 'hi' })) };
    const tools: ToolsService = {
      listTools: () => [{ name: 'read_file', description: 'read', inputSchema: { type: 'object' } }],
      callTool: async (name) => ({ called: name }),
    };

    registerCoreSeams(registry, {
      llm: llmProvider(llm),
      fs: fsProvider(toolkit),
      shell: shellProvider(toolkit),
      tools: toolsProvider(tools),
    });

    const resolvedLlm = await registry.resolve<LlmService>(LLM_SEAM);
    expect((await resolvedLlm.execute({ model: 'm', messages: [] })).content).toBe('hi');

    const fs = await registry.resolve<FsService>(FS_SEAM);
    expect(await fs.readFile('a.txt')).toEqual({ path: 'a.txt', content: 'data' });

    const shell = await registry.resolve<ShellService>(SHELL_SEAM);
    expect(await shell.run('ls', ['-la'])).toMatchObject({ command: 'ls', exitCode: 0 });

    const seamTools = await registry.resolve<ToolsService>(TOOLS_SEAM);
    expect(seamTools.listTools()[0].name).toBe('read_file');
    expect(await seamTools.callTool('read_file', {})).toEqual({ called: 'read_file' });
  });

  it('lets a higher-priority provider override the active implementation', async () => {
    const registry = new ServiceRegistry();
    const primary: LlmService = { execute: async () => ({ id: 'p', model: 'm', content: 'primary' }) };
    const fallback: LlmService = { execute: async () => ({ id: 'f', model: 'm', content: 'fallback' }) };

    registerCoreSeams(registry, { llm: llmProvider(fallback, 'fallback', 0) });
    const removePrimary = registry.provide(llmProvider(primary, 'primary', 10));

    const active = await registry.resolve<LlmService>(LLM_SEAM);
    expect((await active.execute({ model: 'm', messages: [] })).content).toBe('primary');

    // Reverse the effect: the fallback is promoted without touching a consumer.
    await removePrimary();
    const after = await registry.resolve<LlmService>(LLM_SEAM);
    expect((await after.execute({ model: 'm', messages: [] })).content).toBe('fallback');
  });

  it('reports the seam as absent when nothing is provided', async () => {
    const registry = new ServiceRegistry();
    defineCoreSeams(registry);
    expect(registry.has(TOOLS_SEAM)).toBe(false);
    expect(await registry.tryResolve<ToolsService>(TOOLS_SEAM)).toBeUndefined();
  });

  it('disposes an llm provider on unregister', async () => {
    const registry = new ServiceRegistry();
    defineCoreSeams(registry);
    const dispose = vi.fn();
    const provider = { ...llmProvider({ execute: async () => ({ id: 'r', model: 'm', content: '' }) }), dispose };
    const remove = registry.provide(provider);
    await registry.resolve(LLM_SEAM);
    await remove();
    expect(dispose).toHaveBeenCalledTimes(1);
  });
});
