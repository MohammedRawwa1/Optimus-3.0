import { describe, it, expect, vi } from 'vitest';
import { ServiceRegistry, ServiceNotFoundError } from './service-registry.js';

interface Llm {
  name: string;
}

describe('ServiceRegistry', () => {
  it('defines a seam idempotently', () => {
    const registry = new ServiceRegistry();
    const a = registry.define<Llm>('llm', 'language models');
    const b = registry.define<Llm>('llm', 'ignored');
    expect(a).toBe(b);
    expect(registry.size).toBe(1);
  });

  it('resolves a provider, lazily and cached', async () => {
    const registry = new ServiceRegistry();
    registry.define<Llm>('llm');
    const create = vi.fn(async () => ({ name: 'openai' }));
    registry.provide<Llm>({ name: 'openai', service: 'llm', create });

    expect(create).not.toHaveBeenCalled();
    const first = await registry.resolve<Llm>('llm');
    const second = await registry.resolve<Llm>('llm');
    expect(first).toBe(second);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('fails closed when no provider is registered', async () => {
    const registry = new ServiceRegistry();
    registry.define<Llm>('llm');
    expect(registry.has('llm')).toBe(false);
    await expect(registry.resolve<Llm>('llm')).rejects.toBeInstanceOf(ServiceNotFoundError);
    await expect(registry.tryResolve<Llm>('llm')).resolves.toBeUndefined();
    await expect(registry.resolve<Llm>('missing')).rejects.toBeInstanceOf(ServiceNotFoundError);
  });

  it('prefers the highest-priority provider', async () => {
    const registry = new ServiceRegistry();
    registry.define<Llm>('llm');
    registry.provide<Llm>({ name: 'fallback', service: 'llm', priority: 0, create: async () => ({ name: 'fallback' }) });
    registry.provide<Llm>({ name: 'primary', service: 'llm', priority: 10, create: async () => ({ name: 'primary' }) });

    expect(registry.providers('llm')).toEqual(['primary', 'fallback']);
    expect((await registry.resolve<Llm>('llm')).name).toBe('primary');
  });

  it('unregistering the active provider promotes the next and disposes', async () => {
    const registry = new ServiceRegistry();
    registry.define<Llm>('llm');
    const disposePrimary = vi.fn();
    const removeFallback = registry.provide<Llm>({ name: 'fallback', service: 'llm', priority: 0, create: async () => ({ name: 'fallback' }) });
    const removePrimary = registry.provide<Llm>({
      name: 'primary', service: 'llm', priority: 10,
      create: async () => ({ name: 'primary' }),
      dispose: disposePrimary,
    });

    expect((await registry.resolve<Llm>('llm')).name).toBe('primary');
    await removePrimary();
    expect(disposePrimary).toHaveBeenCalledWith({ name: 'primary' });
    expect((await registry.resolve<Llm>('llm')).name).toBe('fallback');

    await removeFallback();
    expect(registry.has('llm')).toBe(false);
  });

  it('applying the unregister effect twice is safe (reversible effect)', async () => {
    const registry = new ServiceRegistry();
    registry.define<Llm>('llm');
    const dispose = vi.fn();
    const remove = registry.provide<Llm>({ name: 'x', service: 'llm', create: async () => ({ name: 'x' }), dispose });
    await registry.resolve<Llm>('llm');
    await remove();
    await remove();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('rejects providing an undefined service', () => {
    const registry = new ServiceRegistry();
    expect(() => registry.provide<Llm>({ name: 'x', service: 'nope', create: async () => ({ name: 'x' }) })).toThrow(
      /not defined/,
    );
  });

  it('lists descriptors and disposes all', async () => {
    const registry = new ServiceRegistry();
    registry.define<Llm>('llm', 'models');
    registry.define('fs', 'filesystem');
    const dispose = vi.fn();
    registry.provide<Llm>({ name: 'memory', service: 'llm', create: async () => ({ name: 'memory' }), dispose });
    await registry.resolve<Llm>('llm');

    const descriptors = registry.list();
    expect(descriptors).toHaveLength(2);
    const llm = descriptors.find((d) => d.name === 'llm')!;
    expect(llm.active).toBe('memory');
    expect(llm.instantiated).toBe(true);

    await registry.disposeAll();
    expect(dispose).toHaveBeenCalledTimes(1);
  });
});
