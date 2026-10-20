/**
 * Hardware detection — what is this machine actually able to serve?
 *
 * `hardware-fit.ts` ranks models against a `HardwareInfo` the caller supplies.
 * This module produces that `HardwareInfo` from the real host, and adds the two
 * things a local-model workflow needs on top of raw VRAM:
 *
 *   - **Homogeneous GPU pools.** Tensor parallel only works across identical
 *     GPUs, so a mixed box has to be split into pools that are safe to serve on
 *     together, each carrying the device indices to pin into
 *     `CUDA_VISIBLE_DEVICES`. Pools are ordered biggest-first.
 *   - **Honest failure.** Detection reports what it could *not* determine:
 *     `nvidia-smi` present but unable to talk to the driver is a driver error,
 *     not "no GPU"; a container may not see the host GPU at all. Never a
 *     fabricated device.
 *
 * Every external command runs through an injectable `RunCommand`, so the
 * parsers are unit-testable without the hardware present.
 */

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cpus, totalmem, freemem, arch, platform as osPlatform, release } from 'node:os';

export type RunCommand = (command: string, args: string[]) => string | null;

export interface GpuInfo {
  index: number;
  name: string;
  vramGb: number;
  vendor: 'nvidia' | 'amd' | 'apple' | 'unknown';
  /** False when the number is an estimate rather than a reported capacity. */
  vramExact: boolean;
}

export interface GpuPool {
  name: string;
  vramEachGb: number;
  count: number;
  indices: number[];
  vramTotalGb: number;
  /** Value for `CUDA_VISIBLE_DEVICES` / `ROCR_VISIBLE_DEVICES`. */
  visibleDevices: string;
}

export interface HardwareDetectOptions {
  run?: RunCommand;
  platform?: NodeJS.Platform;
  containerized?: boolean;
  now?: () => number;
}

export interface HardwareReport {
  platform: string;
  arch: string;
  osRelease: string;
  cpuName: string;
  cpuCores: number;
  ramGb: number;
  freeRamGb: number;
  gpus: GpuInfo[];
  /** Homogeneous pools, biggest total VRAM first. */
  gpuPools: GpuPool[];
  totalVramGb: number;
  vendor: 'nvidia' | 'amd' | 'apple' | 'none';
  /** Apple Silicon shares one memory pool between CPU and GPU. */
  unifiedMemory: boolean;
  containerized: boolean;
  /** Everything detection could not establish, stated plainly. */
  warnings: string[];
  probedAt: string;
}

/**
 * Absolute paths to try when `nvidia-smi` is not on PATH. A non-interactive
 * shell — and WSL — routinely have a minimal PATH that omits all of these, so
 * the first call silently returns nothing and a machine with GPUs looks like it
 * has none.
 */
export const NVIDIA_PATH_CANDIDATES = [
  '/usr/bin/nvidia-smi',
  '/usr/local/bin/nvidia-smi',
  '/usr/local/cuda/bin/nvidia-smi',
  '/usr/lib/wsl/lib/nvidia-smi',
];

export const NVIDIA_QUERY_ARGS = ['--query-gpu=memory.total,name', '--format=csv,noheader,nounits'];

/** Run a command, returning trimmed stdout or null. Never throws. */
export function defaultRun(command: string, args: string[]): string | null {
  try {
    const result = spawnSync(command, args, { encoding: 'utf8', timeout: 10_000, windowsHide: true });
    if (result.error || result.status !== 0) return null;
    const out = (result.stdout ?? '').trim();
    return out.length > 0 ? out : null;
  } catch {
    return null;
  }
}

const DRIVER_ERROR_MARKERS = ['nvml', 'driver/library version mismatch', 'failed to initialize', 'no devices were found'];

/**
 * Parse `nvidia-smi --query-gpu=memory.total,name`. Devices with a real name but
 * a non-numeric memory total are kept with `vramExact: false` rather than being
 * dropped.
 */
export function parseNvidiaSmi(output: string): { gpus: GpuInfo[]; error?: string } {
  const lower = output.toLowerCase();
  for (const marker of DRIVER_ERROR_MARKERS) {
    if (lower.includes(marker)) return { gpus: [], error: output.split('\n')[0].trim() };
  }

  const gpus: GpuInfo[] = [];
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const comma = trimmed.indexOf(',');
    if (comma < 0) continue;
    const memory = trimmed.slice(0, comma).trim();
    const name = trimmed.slice(comma + 1).trim();
    if (!name) continue;

    const mib = Number(memory.replace(/[^\d.]/g, ''));
    const exact = Number.isFinite(mib) && mib > 0;
    gpus.push({
      index: gpus.length,
      name,
      vramGb: exact ? Math.round((mib / 1024) * 10) / 10 : 0,
      vendor: /nvidia|geforce|quadro|tesla|rtx|a100|h100|dgx/i.test(name) ? 'nvidia' : 'unknown',
      vramExact: exact,
    });
  }
  return { gpus };
}

/**
 * Group identical GPUs by (name, rounded VRAM). Tensor parallel only works
 * across identical devices, so a mixed box must be split before serving.
 * Pools are ordered by total VRAM, descending.
 */
export function groupGpus(gpus: GpuInfo[]): GpuPool[] {
  const groups = new Map<string, GpuPool>();
  for (const gpu of gpus) {
    const key = `${gpu.name}::${Math.round(gpu.vramGb)}`;
    let pool = groups.get(key);
    if (!pool) {
      pool = { name: gpu.name, vramEachGb: Math.round(gpu.vramGb * 10) / 10, count: 0, indices: [], vramTotalGb: 0, visibleDevices: '' };
      groups.set(key, pool);
    }
    pool.count += 1;
    pool.indices.push(gpu.index);
  }
  const pools = [...groups.values()].map((pool) => ({
    ...pool,
    vramTotalGb: Math.round(pool.vramEachGb * pool.count * 10) / 10,
    visibleDevices: pool.indices.join(','),
  }));
  return pools.sort((a, b) => b.vramTotalGb - a.vramTotalGb || a.indices[0] - b.indices[0]);
}

/** NVIDIA, with the PATH / absolute-path fallbacks a minimal shell needs. */
export function detectNvidia(run: RunCommand): { gpus: GpuInfo[]; present: boolean; error?: string } {
  const direct = run('nvidia-smi', NVIDIA_QUERY_ARGS);
  if (direct) {
    const parsed = parseNvidiaSmi(direct);
    return { ...parsed, present: true };
  }

  for (const candidate of NVIDIA_PATH_CANDIDATES) {
    const out = run(candidate, NVIDIA_QUERY_ARGS);
    if (out) {
      const parsed = parseNvidiaSmi(out);
      return { ...parsed, present: true };
    }
  }

  // Distinguish "not installed" from "installed but cannot reach the driver".
  const version = run('nvidia-smi', ['--version']);
  if (version) {
    return { gpus: [], present: true, error: `nvidia-smi is installed but reported no devices: ${version.split('\n')[0].trim()}` };
  }
  return { gpus: [], present: false };
}

/** AMD via `rocm-smi`, which reports one JSON object per device. */
export function detectAmd(run: RunCommand): { gpus: GpuInfo[]; error?: string } {
  const out = run('rocm-smi', ['--showmeminfo', 'vram', '--showproductname', '--json']);
  if (!out) return { gpus: [] };

  const gpus: GpuInfo[] = [];
  try {
    const parsed = JSON.parse(out) as Record<string, Record<string, string>>;
    for (const [key, card] of Object.entries(parsed)) {
      if (!key.toLowerCase().startsWith('card')) continue;
      const name = card['Card series'] || card['Card model'] || card['Card SKU'] || key;
      const bytes = Number(card['VRAM Total Memory (B)'] ?? card['VRAM Total Memory (B)'] ?? 0);
      const mib = Number(card['VRAM Total Memory (MiB)'] ?? 0) || (Number.isFinite(bytes) && bytes > 0 ? bytes / (1024 * 1024) : 0);
      gpus.push({
        index: gpus.length,
        name,
        vramGb: mib > 0 ? Math.round((mib / 1024) * 10) / 10 : 0,
        vendor: 'amd',
        vramExact: mib > 0,
      });
    }
  } catch {
    return { gpus: [], error: 'rocm-smi returned output that could not be parsed' };
  }
  return { gpus };
}

/**
 * Apple Silicon: unified memory, so the GPU's usable budget is the wired limit
 * when the kernel reports one, and otherwise an estimate. The estimate is
 * labelled as such — an M-series machine will happily swap and lie about how
 * much it can hold.
 */
export function detectAppleSilicon(run: RunCommand, totalRamGb: number): { gpus: GpuInfo[]; name: string; unifiedMemory: boolean; warnings: string[] } {
  const warnings: string[] = [];
  const name = (run('sysctl', ['-n', 'machdep.cpu.brand_string']) ?? 'Apple Silicon').trim();

  const wiredMb = Number(run('sysctl', ['-n', 'iogpu.wired_limit_mb']) ?? 0);
  let vramGb: number;
  let exact: boolean;
  if (Number.isFinite(wiredMb) && wiredMb > 0) {
    vramGb = Math.round((wiredMb / 1024) * 10) / 10;
    exact = true;
  } else {
    // No wired limit reported: default to the OS's typical ~75% ceiling.
    vramGb = Math.round(totalRamGb * 0.75 * 10) / 10;
    exact = false;
    warnings.push('Apple GPU memory limit was not reported; the GPU budget is an estimate of unified memory, not a measured ceiling.');
  }

  return {
    gpus: [{ index: 0, name: `${name} (unified)`, vramGb, vendor: 'apple', vramExact: exact }],
    name,
    unifiedMemory: true,
    warnings,
  };
}

/** Windows GPU inventory through CIM, used when `nvidia-smi` is unavailable. */
export function detectWindowsGpus(run: RunCommand): { gpus: GpuInfo[]; error?: string } {
  const script =
    "Get-CimInstance Win32_VideoController | Where-Object { $_.AdapterRAM -gt 0 } | Select-Object Name,AdapterRAM | ConvertTo-Csv -NoTypeInformation";
  const out = run('powershell', ['-NoProfile', '-NonInteractive', '-Command', script]);
  if (!out) return { gpus: [] };

  const gpus: GpuInfo[] = [];
  for (const line of out.split(/\r?\n/).slice(1)) {
    const name = /^"([^"]*)"/.exec(line)?.[1];
    const bytes = Number(/"([^"]*)"$/.exec(line)?.[1] ?? 0);
    if (!name) continue;
    const mib = Number.isFinite(bytes) && bytes > 0 ? bytes / (1024 * 1024) : 0;
    gpus.push({
      index: gpus.length,
      name,
      vramGb: mib > 0 ? Math.round((mib / 1024) * 10) / 10 : 0,
      vendor: /nvidia|geforce|quadro|rtx/i.test(name) ? 'nvidia' : /radeon|amd/i.test(name) ? 'amd' : /intel/i.test(name) ? 'unknown' : 'unknown',
      vramExact: mib > 0,
    });
  }
  return { gpus };
}

/** True when the process looks containerised (Docker/Kubernetes markers). */
export function isContainerized(): boolean {
  if (process.env.OPTIMUS_CONTAINER) return true;
  if (process.env.KUBERNETES_SERVICE_HOST) return true;
  if (process.env.container) return true;
  try {
    return existsSync('/.dockerenv');
  } catch {
    return false;
  }
}

const round1 = (value: number) => Math.round(value * 10) / 10;

// =============================================================================
// Cached probe
// =============================================================================

/**
 * A probe shells out to `nvidia-smi` / `rocm-smi` / PowerShell, so a UI that
 * polls it would fork a process every few seconds for a value that changes when
 * hardware is plugged in. This memoises the report for a TTL.
 */
export interface CachedHardwareOptions extends HardwareDetectOptions {
  /** Cache lifetime. Default `OPTIMUS_HARDWARE_CACHE_TTL_MS`, else 5 minutes. */
  ttlMs?: number;
  /** Bypass the cache and re-probe. */
  fresh?: boolean;
  /** Injectable cache clock, for tests. */
  cacheNow?: () => number;
}

export interface CachedHardwareReport {
  report: HardwareReport;
  cached: boolean;
  /** Age of the cached report in ms; 0 for a fresh probe. */
  ageMs: number;
}

interface HardwareCacheEntry {
  report: HardwareReport;
  at: number;
}

/**
 * A one-entry memo for the probe. Exposed as a class so a caller can hold an
 * isolated cache (tests, multiple hosts) instead of sharing process state.
 */
export class HardwareProbeCache {
  private entry: HardwareCacheEntry | null = null;

  detect(options: CachedHardwareOptions = {}): CachedHardwareReport {
    const clock = options.cacheNow ?? Date.now;
    const ttlMs = options.ttlMs ?? defaultHardwareCacheTtlMs();
    const now = clock();

    if (!options.fresh && this.entry && ttlMs > 0 && now - this.entry.at <= ttlMs) {
      return { report: this.entry.report, cached: true, ageMs: now - this.entry.at };
    }

    const report = detectHardware(options);
    this.entry = { report, at: now };
    return { report, cached: false, ageMs: 0 };
  }

  /** Forget the memoised report so the next call probes again. */
  invalidate(): void {
    this.entry = null;
  }
}

const defaultProbeCache = new HardwareProbeCache();

/** Default probe cache TTL: 5 minutes. */
export function defaultHardwareCacheTtlMs(): number {
  const raw = (process.env.OPTIMUS_HARDWARE_CACHE_TTL_MS ?? '').trim();
  // A blank value must read as unset: `Number('')` is 0, which would silently
  // disable the cache instead of using the default.
  if (!raw) return 5 * 60 * 1000;
  const configured = Number(raw);
  return Number.isFinite(configured) && configured >= 0 ? configured : 5 * 60 * 1000;
}

/** Forget the process-wide memoised report so the next call probes again. */
export function invalidateHardwareCache(): void {
  defaultProbeCache.invalidate();
}

/** Probe the host through the process-wide cache, reusing a recent report. */
export function detectHardwareCached(options: CachedHardwareOptions = {}): CachedHardwareReport {
  return defaultProbeCache.detect(options);
}

/** Probe the host and produce a report that states what it could not determine. */
export function detectHardware(options: HardwareDetectOptions = {}): HardwareReport {
  const run = options.run ?? defaultRun;
  const platform = options.platform ?? osPlatform();
  const containerized = options.containerized ?? isContainerized();

  const totalRamGb = round1(totalmem() / 1024 ** 3);
  const freeRamGb = round1(freemem() / 1024 ** 3);
  const cpuList = cpus();

  const warnings: string[] = [];
  let gpus: GpuInfo[] = [];
  let vendor: HardwareReport['vendor'] = 'none';
  let unifiedMemory = false;
  let cpuName = cpuList[0]?.model?.trim() || 'unknown';

  if (platform === 'darwin') {
    const apple = detectAppleSilicon(run, totalRamGb);
    gpus = apple.gpus;
    vendor = 'apple';
    unifiedMemory = apple.unifiedMemory;
    if (apple.name) cpuName = apple.name;
    warnings.push(...apple.warnings);
  } else {
    const nvidia = detectNvidia(run);
    if (nvidia.error) warnings.push(nvidia.error);
    if (nvidia.gpus.length > 0) {
      gpus = nvidia.gpus;
      vendor = 'nvidia';
    } else if (nvidia.error) {
      vendor = 'none';
    } else {
      const amd = detectAmd(run);
      if (amd.error) warnings.push(amd.error);
      if (amd.gpus.length > 0) {
        gpus = amd.gpus;
        vendor = 'amd';
      } else if (platform === 'win32') {
        const win = detectWindowsGpus(run);
        if (win.error) warnings.push(win.error);
        if (win.gpus.length > 0) {
          gpus = win.gpus;
          vendor = win.gpus.some((g) => g.vendor === 'nvidia') ? 'nvidia' : 'amd';
        }
      }
    }
  }

  if (gpus.length === 0) {
    warnings.push('No GPU was detected. Model inference will run on CPU, or the GPU may be invisible to this process.');
  } else if (gpus.some((g) => !g.vramExact)) {
    warnings.push('One or more GPUs did not report a memory total; their VRAM is unknown (0).');
  }

  if (containerized && gpus.length === 0) {
    warnings.push('This process is containerised and cannot see a host GPU. Pass the GPU through (--gpus all / a device plugin) so the host device is available.');
  }

  const gpuPools = groupGpus(gpus);
  const totalVramGb = round1(gpus.reduce((sum, gpu) => sum + gpu.vramGb, 0));

  return {
    platform,
    arch: arch(),
    osRelease: release(),
    cpuName,
    cpuCores: cpuList.length,
    ramGb: totalRamGb,
    freeRamGb,
    gpus,
    gpuPools,
    totalVramGb,
    vendor,
    unifiedMemory,
    containerized,
    warnings,
    probedAt: new Date(options.now?.() ?? Date.now()).toISOString(),
  };
}
