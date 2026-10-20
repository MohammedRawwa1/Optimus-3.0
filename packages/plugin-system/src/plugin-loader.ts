/**
 * Plugin Loader — Adapted from ECC-main plugin architecture
 *
 * Loads, validates, and manages plugins for MIMO 2.6.
 */

export interface PluginManifest {
  name: string;
  version: string;
  description: string;
  author?: string;
  entryPoint: string;
  dependencies?: string[];
  capabilities?: string[];
  config?: Record<string, unknown>;
}

export interface Plugin {
  manifest: PluginManifest;
  instance: Record<string, unknown>;
  loadedAt: string;
}

export interface ValidationError {
  field: string;
  message: string;
}

export class PluginLoader {
  private plugins: Map<string, Plugin> = new Map();

  async load(manifest: PluginManifest): Promise<Plugin> {
    // Validate before loading
    const errors = this.validate(manifest);
    if (errors.length > 0) {
      throw new Error(`Plugin validation failed for "${manifest.name}":\n${errors.map(e => `  - ${e.field}: ${e.message}`).join('\n')}`);
    }

    if (this.plugins.has(manifest.name)) {
      throw new Error(`Plugin already loaded: ${manifest.name}`);
    }

    // Check and resolve dependencies
    if (manifest.dependencies) {
      for (const dep of manifest.dependencies) {
        if (!this.plugins.has(dep)) {
          throw new Error(`Missing dependency "${dep}" for plugin "${manifest.name}"`);
        }
      }
    }

    const plugin: Plugin = {
      manifest,
      instance: {},
      loadedAt: new Date().toISOString(),
    };

    this.plugins.set(manifest.name, plugin);
    return plugin;
  }

  unload(name: string): boolean {
    // Check if any loaded plugin depends on this one
    for (const [id, plugin] of this.plugins) {
      if (plugin.manifest.dependencies?.includes(name)) {
        throw new Error(`Cannot unload "${name}": plugin "${id}" depends on it`);
      }
    }
    return this.plugins.delete(name);
  }

  get(name: string): Plugin | undefined {
    return this.plugins.get(name);
  }

  list(): Plugin[] {
    return Array.from(this.plugins.values());
  }

  hasCapability(capability: string): Plugin[] {
    return this.list().filter(
      (p) => p.manifest.capabilities?.includes(capability)
    );
  }

  /**
   * Validate a plugin manifest before loading
   */
  validate(manifest: PluginManifest): ValidationError[] {
    const errors: ValidationError[] = [];

    if (!manifest.name || manifest.name.trim().length === 0) {
      errors.push({ field: 'name', message: 'Plugin name is required' });
    }

    if (!manifest.version || !/^\d+\.\d+\.\d+/.test(manifest.version)) {
      errors.push({ field: 'version', message: 'Version must be in semver format (e.g., 1.0.0)' });
    }

    if (!manifest.description || manifest.description.trim().length < 3) {
      errors.push({ field: 'description', message: 'Description is required (min 3 chars)' });
    }

    if (!manifest.entryPoint || manifest.entryPoint.trim().length === 0) {
      errors.push({ field: 'entryPoint', message: 'Entry point is required' });
    }

    if (manifest.dependencies) {
      for (const dep of manifest.dependencies) {
        if (!dep || dep.trim().length === 0) {
          errors.push({ field: 'dependencies', message: 'Dependency name cannot be empty' });
        }
      }
    }

    // Check for version conflicts with existing plugins
    if (manifest.name) {
      const existing = this.plugins.get(manifest.name);
      if (existing && existing.manifest.version !== manifest.version) {
        errors.push({ field: 'version', message: `Version mismatch: loaded=${existing.manifest.version}, new=${manifest.version}` });
      }
    }

    return errors;
  }

  /**
   * Count of loaded plugins
   */
  get count(): number {
    return this.plugins.size;
  }

  /**
   * Clear all plugins
   */
  clear(): void {
    this.plugins.clear();
  }
}
