/**
 * Skill Registry — Adapted from superpowers-main skill architecture
 *
 * Manages skill definitions, loading, discovery, and metadata.
 * Skills are reusable, self-contained instructions for accomplishing tasks.
 */

export interface SkillDefinition {
  name: string;
  description: string;
  version: string;
  author?: string;
  dependencies?: string[];
  tags?: string[];
  content: string;
  entryPoint?: string;
}

export interface SkillMetadata {
  name: string;
  description: string;
  version: string;
  author?: string;
  dependencies: string[];
  tags: string[];
  loadedAt?: string;
  filePath?: string;
}

export class SkillRegistry {
  private skills: Map<string, SkillDefinition> = new Map();
  private loadedPaths: Set<string> = new Set();

  /**
   * Register a skill definition
   */
  register(skill: SkillDefinition): void {
    this.skills.set(skill.name, skill);
  }

  /**
   * Load skills from a directory path by scanning for SKILL.md files.
   * Each SKILL.md should contain front-matter with name, description, etc.
   * Falls back to programmatic registration if filesystem not available.
   */
  async loadFromDirectory(dirPath: string): Promise<SkillMetadata[]> {
    const loaded: SkillMetadata[] = [];

    try {
      // Try Node.js filesystem — works in server/CLI environments
      const fs = await import('node:fs');
      const pathMod = await import('node:path');

      if (!fs.existsSync(dirPath)) {
        console.warn(`[SkillRegistry] Directory not found: ${dirPath}`);
        return loaded;
      }

      const entries = fs.readdirSync(dirPath, { withFileTypes: true });

      for (const entry of entries) {
        if (!entry.isDirectory()) continue;

        const skillDir = pathMod.join(dirPath, entry.name);
        const skillFile = pathMod.join(skillDir, 'SKILL.md');

        if (!fs.existsSync(skillFile)) continue;

        const content = fs.readFileSync(skillFile, 'utf-8');
        const skillDef = this.parseSkillMd(entry.name, content);

        if (skillDef) {
          this.register(skillDef);
          const meta = this.toMetadata(skillDef);
          meta.filePath = skillFile;
          meta.loadedAt = new Date().toISOString();
          loaded.push(meta);
        }
      }

      if (loaded.length > 0) {
        console.log(`[SkillRegistry] Loaded ${loaded.length} skills from: ${dirPath}`);
      }
    } catch (err) {
      // Filesystem not available (e.g. browser) — log and return empty
      console.warn(`[SkillRegistry] Cannot load from filesystem (${dirPath}):`, err);
      console.log('[SkillRegistry] Falling back to programmatically registered skills');
    }

    return loaded;
  }

  /**
   * Parse a SKILL.md file content into a SkillDefinition.
   * Supports front-matter with name, description, version, author, dependencies, tags.
   */
  private parseSkillMd(folderName: string, content: string): SkillDefinition | null {
    try {
      // Parse YAML-like front-matter between --- delimiters
      const trimmed = content.trimStart();
      const frontMatch = trimmed.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);

      let name = folderName;
      let description = '';
      let version = '1.0';
      let author: string | undefined;
      let dependencies: string[] = [];
      let tags: string[] = [];

      if (frontMatch) {
        const frontMatter = frontMatch[1];
        const body = frontMatch[2].trim();

        // Extract fields from front-matter
        const nameMatch = frontMatter.match(/^name:\s*(.+)$/m);
        if (nameMatch) name = nameMatch[1].trim();

        const descMatch = frontMatter.match(/^description:\s*(.+)$/m);
        if (descMatch) description = descMatch[1].trim();

        const versionMatch = frontMatter.match(/^version:\s*(.+)$/m);
        if (versionMatch) version = versionMatch[1].trim();

        const authorMatch = frontMatter.match(/^author:\s*(.+)$/m);
        if (authorMatch) author = authorMatch[1].trim();

        const depsMatch = frontMatter.match(/^dependencies:\s*\[?([^\]]*)\]?$/m);
        if (depsMatch) {
          dependencies = depsMatch[1].split(',').map(d => d.trim().replace(/['"]/g, '')).filter(Boolean);
        }

        const tagsMatch = frontMatter.match(/^tags:\s*\[?([^\]]*)\]?$/m);
        if (tagsMatch) {
          tags = tagsMatch[1].split(',').map(t => t.trim().replace(/['"]/g, '')).filter(Boolean);
        }

        if (!description) {
          // Fallback: use first line of body as description
          description = body.split('\n')[0].replace(/^#+\s*/, '').trim().slice(0, 200);
        }

        return {
          name,
          description,
          version,
          author,
          dependencies,
          tags,
          content: body,
          entryPoint: folderName,
        };
      }

      return null;
    } catch {
      return null;
    }
  }

  /**
   * Get a skill by name
   */
  getSkill(name: string): SkillDefinition | undefined {
    return this.skills.get(name);
  }

  /**
   * Search skills by name, description, or tags
   */
  search(query: string): SkillMetadata[] {
    const q = query.toLowerCase();
    return Array.from(this.skills.values())
      .filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q) ||
          s.tags?.some((t) => t.toLowerCase().includes(q))
      )
      .map(this.toMetadata);
  }

  /**
   * List all registered skills
   */
  listSkills(): SkillMetadata[] {
    return Array.from(this.skills.values()).map(this.toMetadata);
  }

  /**
   * Check if a skill exists
   */
  hasSkill(name: string): boolean {
    return this.skills.has(name);
  }

  /**
   * Remove a skill
   */
  unregister(name: string): boolean {
    return this.skills.delete(name);
  }

  /**
   * Get skill dependencies (resolved)
   */
  getDependencies(name: string): SkillDefinition[] {
    const skill = this.skills.get(name);
    if (!skill?.dependencies) return [];

    return skill.dependencies
      .map((dep) => this.skills.get(dep))
      .filter((s): s is SkillDefinition => s !== undefined);
  }

  /**
   * Get total skill count
   */
  get count(): number {
    return this.skills.size;
  }

  /**
   * Clear all skills
   */
  clear(): void {
    this.skills.clear();
    this.loadedPaths.clear();
  }

  private toMetadata(skill: SkillDefinition): SkillMetadata {
    return {
      name: skill.name,
      description: skill.description,
      version: skill.version,
      author: skill.author,
      dependencies: skill.dependencies ?? [],
      tags: skill.tags ?? [],
      loadedAt: new Date().toISOString(),
    };
  }
}

export function createSkillRegistry(): SkillRegistry {
  return new SkillRegistry();
}
