/**
 * Template Manager — Adapted from ECC-main agent/command templates
 * and superpowers-main prompt templates.
 */

export interface PromptTemplate {
  name: string;
  description: string;
  version: string;
  template: string;
  variables: string[];
  category: string;
  metadata?: Record<string, unknown>;
}

export class TemplateManager {
  private templates: Map<string, PromptTemplate> = new Map();

  register(template: PromptTemplate): void {
    this.templates.set(template.name, template);
  }

  get(name: string): PromptTemplate | undefined {
    return this.templates.get(name);
  }

  render(name: string, variables: Record<string, string>): string {
    const template = this.templates.get(name);
    if (!template) throw new Error(`Template not found: ${name}`);

    let result = template.template;
    for (const [key, value] of Object.entries(variables)) {
      const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      result = result.replace(new RegExp(`\\{\\{\\s*${escapedKey}\\s*\\}\\}`, 'g'), value);
    }
    return result;
  }

  list(category?: string): PromptTemplate[] {
    const all = Array.from(this.templates.values());
    if (category) return all.filter((t) => t.category === category);
    return all;
  }

  unregister(name: string): boolean {
    return this.templates.delete(name);
  }
}
