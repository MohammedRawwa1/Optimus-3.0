import { describe, it, expect, afterEach } from 'vitest';

import {
  detectHardware,
  detectHardwareCached,
  invalidateHardwareCache,
  HardwareProbeCache,
  defaultHardwareCacheTtlMs,
  parseNvidiaSmi,
  groupGpus,
  detectNvidia,
  detectAmd,
  detectAppleSilicon,
  detectWindowsGpus,
  type GpuInfo,
  type RunCommand,
} from './hardware-detect.js';
import {
  MODEL_CONTEXT_WINDOWS,
  DEFAULT_INPUT_TOKEN_BUDGET,
  resolveModelWindow,
  budgetIsExplicit,
  computeInputTokenBudget,
  adaptInputTokenBudget,
} from './model-window.js';
import {
  checkOutboundUrl,
  checkOutboundUrlLiteral,
  classifyAddress,
  parseIpv6,
  defaultBlockPrivate,
} from './ssrf.js';

// =============================================================================
// Hardware detection
// =============================================================================

/** Build a RunCommand from a keyed table; unknown commands return null. */
function fakeRun(table: Record<string, string>): RunCommand {
  return (command, args) => table[`${command} ${args.join(' ')}`] ?? table[command] ?? null;
}

const NVIDIA_OUTPUT = ['24564, NVIDIA GeForce RTX 4090', '24564, NVIDIA GeForce RTX 4090', '8188, NVIDIA GeForce RTX 3080'].join('\n');

describe('parseNvidiaSmi', () => {
  it('parses the memory/name query into indexed GPUs', () => {
    const { gpus, error } = parseNvidiaSmi(NVIDIA_OUTPUT);
    expect(error).toBeUndefined();
    expect(gpus).toHaveLength(3);
    expect(gpus[0]).toMatchObject({ index: 0, name: 'NVIDIA GeForce RTX 4090', vendor: 'nvidia', vramExact: true });
    expect(gpus[0].vramGb).toBeCloseTo(24, 1);
  });

  it('tolerates a unit suffix on the memory column', () => {
    const { gpus } = parseNvidiaSmi('24564 MiB, NVIDIA GeForce RTX 4090');
    expect(gpus).toHaveLength(1);
    expect(gpus[0].vramGb).toBeCloseTo(24, 1);
  });

  it('keeps a named GPU with an unreadable memory total, flagged as inexact', () => {
    const { gpus } = parseNvidiaSmi('N/A, NVIDIA H100 PCIe');
    expect(gpus).toEqual([{ index: 0, name: 'NVIDIA H100 PCIe', vramGb: 0, vendor: 'nvidia', vramExact: false }]);
  });

  it('reports nvml failures as an error instead of no GPUs', () => {
    const { gpus, error } = parseNvidiaSmi('nvidia-smi: NVML: Driver/library version mismatch');
    expect(gpus).toEqual([]);
    expect(error).toMatch(/NVML/);
  });

  it('ignores blank lines', () => {
    expect(parseNvidiaSmi('\n\n').gpus).toEqual([]);
  });
});

describe('groupGpus', () => {
  const gpu = (index: number, name: string, vramGb: number): GpuInfo => ({ index, name, vramGb, vendor: 'nvidia', vramExact: true });

  it('splits a mixed box into homogeneous pools, biggest first', () => {
    const pools = groupGpus([gpu(0, 'A100', 80), gpu(1, 'A100', 80), gpu(2, 'RTX 4090', 24)]);
    expect(pools).toHaveLength(2);
    expect(pools[0]).toMatchObject({ name: 'A100', count: 2, vramTotalGb: 160, visibleDevices: '0,1' });
    expect(pools[1]).toMatchObject({ name: 'RTX 4090', count: 1, visibleDevices: '2' });
  });

  it('groups by rounded VRAM so a reporting difference does not split a pool', () => {
    const pools = groupGpus([gpu(0, 'RTX 4090', 24.01), gpu(1, 'RTX 4090', 23.98)]);
    expect(pools).toHaveLength(1);
    expect(pools[0].indices).toEqual([0, 1]);
  });

  it('returns nothing for no GPUs', () => {
    expect(groupGpus([])).toEqual([]);
  });
});

describe('detectNvidia', () => {
  it('uses the PATH command when it answers', () => {
    const result = detectNvidia(fakeRun({ 'nvidia-smi --query-gpu=memory.total,name --format=csv,noheader,nounits': NVIDIA_OUTPUT }));
    expect(result.present).toBe(true);
    expect(result.gpus).toHaveLength(3);
  });

  it('falls back to an absolute path when the minimal PATH hides nvidia-smi', () => {
    const result = detectNvidia(
      fakeRun({ '/usr/lib/wsl/lib/nvidia-smi --query-gpu=memory.total,name --format=csv,noheader,nounits': '24564, NVIDIA GeForce RTX 4090' }),
    );
    expect(result.gpus).toHaveLength(1);
  });

  it('distinguishes "installed but no devices" from "not installed"', () => {
    const installed = detectNvidia(fakeRun({ 'nvidia-smi --version': 'NVIDIA-SMI version 555' }));
    expect(installed.present).toBe(true);
    expect(installed.error).toMatch(/reported no devices/);

    const missing = detectNvidia(() => null);
    expect(missing).toMatchObject({ gpus: [], present: false });
    expect(missing.error).toBeUndefined();
  });
});

describe('detectAmd', () => {
  it('reads VRAM and product name from rocm-smi JSON', () => {
    const json = JSON.stringify({ card0: { 'Card series': 'Radeon RX 7900 XTX', 'VRAM Total Memory (B)': String(24 * 1024 ** 3) } });
    const result = detectAmd(fakeRun({ 'rocm-smi --showmeminfo vram --showproductname --json': json }));
    expect(result.gpus).toEqual([{ index: 0, name: 'Radeon RX 7900 XTX', vramGb: 24, vendor: 'amd', vramExact: true }]);
  });

  it('reports an unparseable payload instead of pretending there is no GPU', () => {
    const result = detectAmd(fakeRun({ 'rocm-smi --showmeminfo vram --showproductname --json': 'not json' }));
    expect(result.gpus).toEqual([]);
    expect(result.error).toMatch(/could not be parsed/);
  });
});

describe('detectAppleSilicon', () => {
  it('uses the wired limit when the kernel reports one', () => {
    const result = detectAppleSilicon(fakeRun({ 'sysctl -n machdep.cpu.brand_string': 'Apple M4 Max', 'sysctl -n iogpu.wired_limit_mb': '49152' }), 64);
    expect(result.gpus[0]).toMatchObject({ name: 'Apple M4 Max (unified)', vramGb: 48, vramExact: true, vendor: 'apple' });
    expect(result.warnings).toEqual([]);
    expect(result.unifiedMemory).toBe(true);
  });

  it('estimates from RAM and says so when no limit is reported', () => {
    const result = detectAppleSilicon(fakeRun({ 'sysctl -n machdep.cpu.brand_string': 'Apple M2' }), 16);
    expect(result.gpus[0]).toMatchObject({ vramGb: 12, vramExact: false });
    expect(result.warnings[0]).toMatch(/estimate/);
  });
});

describe('detectWindowsGpus', () => {
  it('parses the CIM CSV fallback', () => {
    const csv = ['"Name","AdapterRAM"', '"NVIDIA GeForce RTX 4070","12872110080"'].join('\r\n');
    const result = detectWindowsGpus((cmd, args) => (cmd === 'powershell' && args.join(' ').includes('Win32_VideoController') ? csv : null));
    expect(result.gpus).toHaveLength(1);
    expect(result.gpus[0]).toMatchObject({ name: 'NVIDIA GeForce RTX 4070', vendor: 'nvidia' });
    expect(result.gpus[0].vramGb).toBeCloseTo(12, 0);
  });
});

describe('detectHardware', () => {
  it('reports a working NVIDIA host end to end', () => {
    const report = detectHardware({
      platform: 'linux',
      containerized: false,
      run: fakeRun({ 'nvidia-smi --query-gpu=memory.total,name --format=csv,noheader,nounits': NVIDIA_OUTPUT }),
    });
    expect(report.vendor).toBe('nvidia');
    expect(report.gpus).toHaveLength(3);
    expect(report.gpuPools).toHaveLength(2);
    expect(report.gpuPools[0].name).toBe('NVIDIA GeForce RTX 4090');
    expect(report.totalVramGb).toBeCloseTo(56, 0);
    expect(report.ramGb).toBeGreaterThan(0);
    expect(report.cpuCores).toBeGreaterThan(0);
    expect(report.unifiedMemory).toBe(false);
  });

  it('says plainly when there is no GPU and flags a container', () => {
    const report = detectHardware({ platform: 'linux', containerized: true, run: () => null });
    expect(report.vendor).toBe('none');
    expect(report.gpus).toEqual([]);
    expect(report.warnings.some((w) => /No GPU was detected/.test(w))).toBe(true);
    expect(report.warnings.some((w) => /containerised/.test(w))).toBe(true);
  });

  it('surfaces a driver mismatch rather than claiming no GPU', () => {
    const report = detectHardware({
      platform: 'linux',
      containerized: false,
      run: fakeRun({
        'nvidia-smi --query-gpu=memory.total,name --format=csv,noheader,nounits': 'nvidia-smi: NVML: Driver/library version mismatch',
        'nvidia-smi --version': 'NVIDIA-SMI version 555',
      }),
    });
    expect(report.vendor).toBe('none');
    expect(report.warnings.some((w) => /NVML/.test(w))).toBe(true);
  });

  it('prefers the NVIDIA path over the AMD and Windows fallbacks', () => {
    const report = detectHardware({
      platform: 'win32',
      containerized: false,
      run: fakeRun({
        'nvidia-smi --query-gpu=memory.total,name --format=csv,noheader,nounits': '24564, NVIDIA GeForce RTX 4090',
        'rocm-smi --showmeminfo vram --showproductname --json': JSON.stringify({ card0: { 'Card series': 'Radeon', 'VRAM Total Memory (B)': String(8 * 1024 ** 3) } }),
      }),
    });
    expect(report.vendor).toBe('nvidia');
    expect(report.gpus).toHaveLength(1);
  });

  it('reports Apple Silicon with unified memory', () => {
    const report = detectHardware({
      platform: 'darwin',
      containerized: false,
      run: fakeRun({ 'sysctl -n machdep.cpu.brand_string': 'Apple M4 Max', 'sysctl -n iogpu.wired_limit_mb': '49152' }),
    });
    expect(report.vendor).toBe('apple');
    expect(report.unifiedMemory).toBe(true);
    expect(report.cpuName).toBe('Apple M4 Max');
  });
});

describe('HardwareProbeCache', () => {
  /** Counts how many times the probe actually ran. */
  function countingRun(table: Record<string, string>): { run: RunCommand; calls: () => number } {
    let calls = 0;
    const inner = fakeRun(table);
    return {
      run: (command, args) => {
        calls += 1;
        return inner(command, args);
      },
      calls: () => calls,
    };
  }

  it('probes once and serves the memoised report inside the TTL', () => {
    const cache = new HardwareProbeCache();
    const { run, calls } = countingRun({ 'nvidia-smi --query-gpu=memory.total,name --format=csv,noheader,nounits': NVIDIA_OUTPUT });

    let clock = 1_000_000;
    const options = { run, platform: 'linux' as NodeJS.Platform, cacheNow: () => clock, ttlMs: 5000 };

    const first = cache.detect(options);
    expect(first.cached).toBe(false);
    expect(first.ageMs).toBe(0);
    const afterFirst = calls();

    clock += 1000;
    const second = cache.detect(options);
    expect(second.cached).toBe(true);
    expect(second.ageMs).toBe(1000);
    expect(second.report.gpus).toHaveLength(3);
    expect(calls()).toBe(afterFirst); // no extra probe
  });

  it('re-probes once the TTL has passed', () => {
    const cache = new HardwareProbeCache();
    const { run, calls } = countingRun({ 'nvidia-smi --query-gpu=memory.total,name --format=csv,noheader,nounits': NVIDIA_OUTPUT });

    let clock = 1_000_000;
    const options = { run, platform: 'linux' as NodeJS.Platform, cacheNow: () => clock, ttlMs: 5000 };
    cache.detect(options);
    const afterFirst = calls();

    clock += 5001;
    expect(cache.detect(options).cached).toBe(false);
    expect(calls()).toBeGreaterThan(afterFirst);
  });

  it('re-probes on demand even inside the TTL', () => {
    const cache = new HardwareProbeCache();
    const { run, calls } = countingRun({ 'nvidia-smi --query-gpu=memory.total,name --format=csv,noheader,nounits': NVIDIA_OUTPUT });
    const options = { run, platform: 'linux' as NodeJS.Platform, ttlMs: 60_000 };

    cache.detect(options);
    const afterFirst = calls();
    expect(cache.detect({ ...options, fresh: true }).cached).toBe(false);
    expect(calls()).toBeGreaterThan(afterFirst);
  });

  it('invalidating forces a probe, and a zero TTL never caches', () => {
    const cache = new HardwareProbeCache();
    const { run, calls } = countingRun({ 'nvidia-smi --query-gpu=memory.total,name --format=csv,noheader,nounits': NVIDIA_OUTPUT });
    const options = { run, platform: 'linux' as NodeJS.Platform, ttlMs: 0 };

    cache.detect(options);
    const afterFirst = calls();
    cache.detect(options);
    expect(calls()).toBeGreaterThan(afterFirst);

    cache.invalidate();
    cache.detect({ ...options, ttlMs: 60_000 });
    const afterThird = calls();
    cache.invalidate();
    cache.detect({ ...options, ttlMs: 60_000 });
    expect(calls()).toBeGreaterThan(afterThird);
  });

  it('exposes a process-wide default with an env-configurable TTL', () => {
    const original = process.env.OPTIMUS_HARDWARE_CACHE_TTL_MS;
    try {
      delete process.env.OPTIMUS_HARDWARE_CACHE_TTL_MS;
      expect(defaultHardwareCacheTtlMs()).toBe(300_000);
      process.env.OPTIMUS_HARDWARE_CACHE_TTL_MS = '1500';
      expect(defaultHardwareCacheTtlMs()).toBe(1500);
      process.env.OPTIMUS_HARDWARE_CACHE_TTL_MS = 'not-a-number';
      expect(defaultHardwareCacheTtlMs()).toBe(300_000);
    } finally {
      if (original === undefined) delete process.env.OPTIMUS_HARDWARE_CACHE_TTL_MS;
      else process.env.OPTIMUS_HARDWARE_CACHE_TTL_MS = original;
    }
  });

  it('uses the process-wide cache and can be invalidated', () => {
    const first = detectHardwareCached();
    expect(first.report.platform).toBeTruthy();
    const second = detectHardwareCached();
    expect(second.cached).toBe(true);
    invalidateHardwareCache();
    expect(detectHardwareCached().cached).toBe(false);
  });
});

// =============================================================================
// Adaptive context budget
// =============================================================================

describe('resolveModelWindow', () => {
  it('prefers a discovered window over the table', () => {
    expect(resolveModelWindow('llama3.1:8b', { discovered: 8192 })).toBe(8192);
  });

  it('matches the longest registry prefix', () => {
    expect(resolveModelWindow('gpt-4o-mini')).toBe(MODEL_CONTEXT_WINDOWS['gpt-4o']);
    expect(resolveModelWindow('gpt-4-32k')).toBe(32_768);
    expect(resolveModelWindow('claude-3-5-sonnet')).toBe(200_000);
  });

  it('ignores a provider prefix and case', () => {
    expect(resolveModelWindow('ollama/LLAMA3.1:70b')).toBe(131_072);
  });

  it('returns 0 for an unknown model — never a guess', () => {
    expect(resolveModelWindow('totally-unknown-model')).toBe(0);
    expect(resolveModelWindow('')).toBe(0);
  });

  it('ignores a non-positive discovered window', () => {
    expect(resolveModelWindow('llama3.1', { discovered: 0 })).toBe(131_072);
    expect(resolveModelWindow('llama3.1', { discovered: -5 })).toBe(131_072);
  });

  it('accepts a caller-supplied registry', () => {
    expect(resolveModelWindow('my-model', { registry: { 'my-model': 4096 } })).toBe(4096);
  });
});

describe('budgetIsExplicit', () => {
  it('treats the default as auto, even when it was persisted', () => {
    expect(budgetIsExplicit(DEFAULT_INPUT_TOKEN_BUDGET)).toBe(false);
    expect(budgetIsExplicit(0)).toBe(false);
    expect(budgetIsExplicit(-1)).toBe(false);
  });

  it('treats any other positive value as an explicit cap', () => {
    expect(budgetIsExplicit(20_000)).toBe(true);
    expect(budgetIsExplicit(6001)).toBe(true);
  });

  it('honours a custom default', () => {
    expect(budgetIsExplicit(6000, { default: 6000 })).toBe(false);
    expect(budgetIsExplicit(6000, { default: 4000 })).toBe(true);
  });
});

describe('computeInputTokenBudget', () => {
  it('scales an auto budget to the model window with headroom', () => {
    expect(computeInputTokenBudget({ configured: 6000, contextLength: 128_000, explicit: false })).toBe(108_800);
  });

  it('caps an auto budget at the hard maximum', () => {
    expect(computeInputTokenBudget({ configured: 6000, contextLength: 1_000_000, explicit: false })).toBe(200_000);
    expect(computeInputTokenBudget({ configured: 6000, contextLength: 1_000_000, explicit: false, hardMax: 300_000 })).toBe(300_000);
  });

  it('honours an explicit budget exactly', () => {
    expect(computeInputTokenBudget({ configured: 20_000, contextLength: 128_000, explicit: true })).toBe(20_000);
    expect(computeInputTokenBudget({ configured: 20_000, contextLength: 128_000, explicit: true, hardMax: 8_000 })).toBe(20_000);
  });

  it('clamps an explicit budget to a known window', () => {
    expect(computeInputTokenBudget({ configured: 50_000, contextLength: 32_768, explicit: true })).toBe(32_768);
  });

  it('stays conservative when the window is unknown', () => {
    expect(computeInputTokenBudget({ configured: 6000, contextLength: 0, explicit: false })).toBe(DEFAULT_INPUT_TOKEN_BUDGET);
    expect(computeInputTokenBudget({ configured: 0, contextLength: 0, explicit: false })).toBe(DEFAULT_INPUT_TOKEN_BUDGET);
    expect(computeInputTokenBudget({ configured: 0, contextLength: 0, explicit: false, default: 4000 })).toBe(4000);
  });

  it('never returns a zero budget', () => {
    expect(computeInputTokenBudget({ configured: 0, contextLength: 1, explicit: false })).toBeGreaterThanOrEqual(1);
  });
});

describe('adaptInputTokenBudget', () => {
  it('unlocks a long-context model that the old fixed ceiling capped', () => {
    const adapted = adaptInputTokenBudget({ model: 'gpt-4o', configuredBudget: 6000 });
    expect(adapted).toEqual({ budget: 108_800, contextLength: 128_000, explicit: false, source: 'window' });
  });

  it('honours an explicit user cap and labels the source', () => {
    const adapted = adaptInputTokenBudget({ model: 'gpt-4o', configuredBudget: 30_000 });
    expect(adapted).toMatchObject({ budget: 30_000, explicit: true, source: 'explicit' });
  });

  it('falls back to the conservative default for an unknown model', () => {
    const adapted = adaptInputTokenBudget({ model: 'who-knows', configuredBudget: 6000 });
    expect(adapted).toMatchObject({ budget: DEFAULT_INPUT_TOKEN_BUDGET, contextLength: 0, source: 'default' });
  });

  it('scales a local model that does have a known window', () => {
    const adapted = adaptInputTokenBudget({ model: 'llama3.1:8b', configuredBudget: 6000 });
    expect(adapted.budget).toBe(111_411);
    expect(adapted.source).toBe('window');
  });
});

// =============================================================================
// Local-first outbound URL policy
// =============================================================================

describe('parseIpv6', () => {
  it('expands a full address', () => {
    expect(parseIpv6('2001:0db8:0000:0000:0000:0000:0000:0001')).toHaveLength(8);
  });

  it('expands a double-colon shorthand', () => {
    expect(parseIpv6('fe80::1')).toEqual([0xfe80, 0, 0, 0, 0, 0, 0, 1]);
    expect(parseIpv6('::1')).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
  });

  it('handles an embedded IPv4 tail', () => {
    expect(parseIpv6('::ffff:169.254.169.254')).toEqual([0, 0, 0, 0, 0, 0xffff, 0xa9fe, 0xa9fe]);
  });

  it('returns null for non-IPv6 input', () => {
    expect(parseIpv6('192.168.1.1')).toBeNull();
    expect(parseIpv6('example.com')).toBeNull();
    expect(parseIpv6('fe80::1::2')).toBeNull();
  });
});

describe('classifyAddress', () => {
  it('always blocks the instance-metadata address', () => {
    expect(classifyAddress('169.254.169.254', { blockPrivate: false })).toMatch(/link-local/);
    expect(classifyAddress('::ffff:169.254.169.254', { blockPrivate: false })).toMatch(/link-local/);
    expect(classifyAddress('fe80::1', { blockPrivate: false })).toMatch(/link-local/);
  });

  it('blocks non-routable and multicast ranges even in local-first mode', () => {
    expect(classifyAddress('0.0.0.0', { blockPrivate: false })).toMatch(/unspecified/);
    expect(classifyAddress('255.255.255.255', { blockPrivate: false })).toMatch(/multicast or reserved/);
    expect(classifyAddress('224.0.0.1', { blockPrivate: false })).toMatch(/multicast/);
    expect(classifyAddress('ff02::1', { blockPrivate: false })).toMatch(/multicast/);
    expect(classifyAddress('::', { blockPrivate: false })).toMatch(/unspecified/);
  });

  it('allows a loopback or LAN model endpoint by default — that is the primary use case', () => {
    expect(classifyAddress('127.0.0.1', { blockPrivate: false })).toBeNull();
    expect(classifyAddress('192.168.1.50', { blockPrivate: false })).toBeNull();
    expect(classifyAddress('10.0.0.7', { blockPrivate: false })).toBeNull();
    expect(classifyAddress('::1', { blockPrivate: false })).toBeNull();
    expect(classifyAddress('fd00::1', { blockPrivate: false })).toBeNull();
  });

  it('blocks private and loopback targets in hardened mode', () => {
    for (const address of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.1', '192.168.0.1', '100.64.0.1', '::1', 'fd00::1']) {
      expect(classifyAddress(address, { blockPrivate: true })).toMatch(/blocked/);
    }
  });

  it('still allows a public address in hardened mode', () => {
    expect(classifyAddress('8.8.8.8', { blockPrivate: true })).toBeNull();
    expect(classifyAddress('2001:4860:4860::8888', { blockPrivate: true })).toBeNull();
  });

  it('does not classify a hostname as an address', () => {
    expect(classifyAddress('ollama.internal')).toBeNull();
  });

  it('rejects an out-of-range IPv4 literal', () => {
    expect(classifyAddress('999.1.1.1')).toMatch(/invalid IPv4/);
  });
});

describe('checkOutboundUrlLiteral', () => {
  it('rejects a non-HTTP(S) scheme', () => {
    expect(checkOutboundUrlLiteral('file:///etc/passwd')).toMatchObject({ ok: false });
    expect(checkOutboundUrlLiteral('file:///etc/passwd').reason).toMatch(/scheme must be http or https/);
    expect(checkOutboundUrlLiteral('ftp://example.com').ok).toBe(false);
  });

  it('rejects a missing or unparseable URL', () => {
    expect(checkOutboundUrlLiteral('').reason).toMatch(/required|unparseable/);
    expect(checkOutboundUrlLiteral('not a url').ok).toBe(false);
  });

  it('rejects the metadata endpoint', () => {
    expect(checkOutboundUrlLiteral('http://169.254.169.254/latest/meta-data/').ok).toBe(false);
  });

  it('accepts a local endpoint and reports the literal address', () => {
    expect(checkOutboundUrlLiteral('http://127.0.0.1:11434/v1')).toEqual({ ok: true, reason: 'ok', addresses: ['127.0.0.1'] });
  });

  it('accepts a hostname but leaves resolution to the caller', () => {
    expect(checkOutboundUrlLiteral('https://api.example.com/v1')).toEqual({ ok: true, reason: 'ok', addresses: [] });
  });
});

describe('checkOutboundUrl', () => {
  it('rejects a host that resolves to a link-local address', async () => {
    const result = await checkOutboundUrl('http://metadata.example.com/', { resolver: () => ['169.254.169.254'] });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/link-local/);
    expect(result.addresses).toEqual(['169.254.169.254']);
  });

  it('accepts a host that resolves to a LAN address in local-first mode', async () => {
    const result = await checkOutboundUrl('http://models.local:8000/v1', { resolver: () => ['192.168.1.20'] });
    expect(result).toEqual({ ok: true, reason: 'ok', addresses: ['192.168.1.20'] });
  });

  it('rejects the same host in hardened mode', async () => {
    const result = await checkOutboundUrl('http://models.local:8000/v1', { resolver: () => ['192.168.1.20'], blockPrivate: true });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/private or loopback/);
  });

  it('fails closed when any resolved address is disallowed', async () => {
    const result = await checkOutboundUrl('http://dual.example.com/', { resolver: () => ['8.8.8.8', 'fe80::1'] });
    expect(result.ok).toBe(false);
  });

  it('fails closed when the host does not resolve', async () => {
    const result = await checkOutboundUrl('http://nope.example.com/', { resolver: () => { throw new Error('NXDOMAIN'); } });
    expect(result).toEqual({ ok: false, reason: 'host does not resolve: NXDOMAIN' });
  });

  it('fails closed when resolution returns nothing', async () => {
    expect((await checkOutboundUrl('http://empty.example.com/', { resolver: () => [] })).ok).toBe(false);
  });

  it('does not resolve an IP literal', async () => {
    let called = 0;
    const result = await checkOutboundUrl('http://127.0.0.1:11434/', { resolver: () => { called += 1; return []; } });
    expect(result.ok).toBe(true);
    expect(called).toBe(0);
  });
});

describe('defaultBlockPrivate', () => {
  const original = process.env.OPTIMUS_BLOCK_PRIVATE_OUTBOUND;
  afterEach(() => {
    if (original === undefined) delete process.env.OPTIMUS_BLOCK_PRIVATE_OUTBOUND;
    else process.env.OPTIMUS_BLOCK_PRIVATE_OUTBOUND = original;
  });

  it('is off unless explicitly enabled', () => {
    delete process.env.OPTIMUS_BLOCK_PRIVATE_OUTBOUND;
    expect(defaultBlockPrivate()).toBe(false);
    process.env.OPTIMUS_BLOCK_PRIVATE_OUTBOUND = 'yes';
    expect(defaultBlockPrivate()).toBe(true);
    process.env.OPTIMUS_BLOCK_PRIVATE_OUTBOUND = '0';
    expect(defaultBlockPrivate()).toBe(false);
  });

  it('is picked up by classifyAddress when blockPrivate is omitted', () => {
    process.env.OPTIMUS_BLOCK_PRIVATE_OUTBOUND = 'true';
    expect(classifyAddress('10.0.0.1')).toMatch(/blocked/);
  });
});
