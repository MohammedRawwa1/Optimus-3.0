// =============================================================================
// MIMO Agent Design — .aio Package Format
//
// The .aio (AI Agent Operating System) package format wraps a complete
// AgentSpec into a portable, versioned, integrity-checked package.
//
// Format:
//   .aio package = AgentSpec JSON + optional assets directory
//   File extension: .aio (or .agent.json for plain JSON)
//   MIME type: application/vnd.mimo.agent+json
// =============================================================================

import * as fs from 'node:fs';
import type { AgentSpec } from './types.js';
import { AgentDesign } from './agent.js';

// =============================================================================
// Package Format
// =============================================================================

export interface AIOPackage {
  /** Package format version */
  formatVersion: string;
  /** When the package was created */
  createdAt: string;
  /** The complete agent specification */
  spec: AgentSpec;
  /** Optional base64-encoded assets */
  assets?: Record<string, string>;
  /** Integrity hash of the spec */
  integrityHash: string;
}

// =============================================================================
// Export Functions
// =============================================================================

/**
 * Export an AgentDesign to a JSON-serializable AIOPackage.
 */
export function exportToPackage(agent: AgentDesign, includeAssets?: Record<string, Buffer>): AIOPackage {
  const spec = agent.toSpec();
  const specJson = JSON.stringify(spec, null, 2);
  const integrityHash = computePackageHash(specJson);

  const pkg: AIOPackage = {
    formatVersion: '1.0.0',
    createdAt: new Date().toISOString(),
    spec,
    integrityHash,
  };

  if (includeAssets) {
    pkg.assets = {};
    for (const [name, buffer] of Object.entries(includeAssets)) {
      pkg.assets[name] = buffer.toString('base64');
    }
  }

  return pkg;
}

/**
 * Export an AgentDesign to a JSON string (suitable for saving as .aio).
 */
export function exportToJSON(agent: AgentDesign, pretty = true): string {
  const pkg = exportToPackage(agent);
  return JSON.stringify(pkg, null, pretty ? 2 : undefined);
}

/**
 * Export an AgentDesign to a file as .aio format.
 */
export async function exportToFile(agent: AgentDesign, filePath: string, assets?: Record<string, Buffer>): Promise<void> {
  const json = exportToJSON(agent);
  const resolvedPath = filePath.endsWith('.aio') ? filePath : `${filePath}.aio`;
  await fs.promises.writeFile(resolvedPath, json, 'utf-8');
}

/**
 * Export to a human-readable agent.json format (without package wrapper).
 */
export async function exportToAgentJSON(agent: AgentDesign, filePath: string): Promise<void> {
  const spec = agent.toSpec();
  const json = JSON.stringify(spec, null, 2);
  await fs.promises.writeFile(filePath, json, 'utf-8');
}

// =============================================================================
// Import Functions
// =============================================================================

/**
 * Load an AgentDesign from parsed JSON data.
 * Validates the integrity hash if present.
 */
export function importFromPackage(data: AIOPackage | string): AgentDesign {
  const pkg: AIOPackage = typeof data === 'string' ? JSON.parse(data) : data;

  if (pkg.formatVersion !== '1.0.0') {
    throw new Error(`Unsupported .aio format version: ${pkg.formatVersion}. Expected 1.0.0.`);
  }

  // Verify integrity hash
  if (pkg.integrityHash) {
    const specJson = JSON.stringify(pkg.spec, null, 2);
    const computed = computePackageHash(specJson);
    if (computed !== pkg.integrityHash) {
      throw new Error(`Integrity check failed: package hash ${pkg.integrityHash} does not match computed hash ${computed}. The package may be corrupted.`);
    }
  }

  // Validate required components
  validateSpec(pkg.spec);

  return AgentDesign.fromJSON(pkg.spec);
}

/**
 * Load an AgentDesign from a .aio file on disk.
 */
export async function importFromFile(filePath: string): Promise<AgentDesign> {
  const content = await fs.promises.readFile(filePath, 'utf-8');
  return importFromPackage(content);
}

/**
 * Load an AgentDesign from a plain agent.json file (without package wrapper).
 */
export async function importFromAgentJSON(filePath: string): Promise<AgentDesign> {
  const content = await fs.promises.readFile(filePath, 'utf-8');
  const spec = JSON.parse(content) as AgentSpec;
  validateSpec(spec);
  return AgentDesign.fromJSON(spec);
}

// =============================================================================
// Validation
// =============================================================================

/**
 * Validate an AgentSpec has all required components.
 */
export function validateSpec(spec: Partial<AgentSpec>): void {
  const required: Array<{ key: keyof AgentSpec; name: string }> = [
    { key: 'identity', name: 'Identity' },
    { key: 'personality', name: 'Personality' },
    { key: 'systemPrompt', name: 'System Prompt' },
    { key: 'knowledge', name: 'Knowledge Base' },
    { key: 'memory', name: 'Memory Config' },
    { key: 'skills', name: 'Skills' },
    { key: 'tools', name: 'Tool Registry' },
    { key: 'workflows', name: 'Workflows' },
    { key: 'planner', name: 'Planner' },
    { key: 'reflection', name: 'Reflection' },
    { key: 'permissions', name: 'Permissions' },
    { key: 'modelRouter', name: 'Model Router' },
    { key: 'configuration', name: 'Configuration' },
    { key: 'plugins', name: 'Plugins' },
    { key: 'apis', name: 'APIs' },
    { key: 'observability', name: 'Observability' },
  ];

  for (const { key, name } of required) {
    if (!spec[key]) {
      throw new Error(`Invalid AgentSpec: missing required component "${name}" (${key})`);
    }
  }

  if (!spec.identity?.name) throw new Error('Invalid AgentSpec: identity.name is required');
  if (!spec.identity?.version) throw new Error('Invalid AgentSpec: identity.version is required');
  if (!spec.systemPrompt?.template) throw new Error('Invalid AgentSpec: systemPrompt.template is required');
  if (!Array.isArray(spec.skills)) throw new Error('Invalid AgentSpec: skills must be an array');
  if (!Array.isArray(spec.tools)) throw new Error('Invalid AgentSpec: tools must be an array');
}

// =============================================================================
// Helpers
// =============================================================================

/**
 * Compute a stable package hash for integrity verification.
 * Note: This is not cryptographic SHA-256 — it's a simple polynomial
 * hash suitable for detecting accidental corruption.
 * For production, replace with: crypto.createHash('sha256').update(content).digest('hex')
 */
function computePackageHash(content: string): string {
  let hash = 0;
  for (let i = 0; i < content.length; i++) {
    const char = content.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash |= 0;
  }
  // Produce a 64-char hex string from the 32-bit hash
  const h = Math.abs(hash).toString(16).padStart(8, '0');
  return `${h}${h}${h}${h}${h}${h}${h}${h}`.slice(0, 64);
}

// =============================================================================
// Listing
// =============================================================================

/**
 * Get a human-readable summary of the package contents.
 */
export function describePackage(pkg: AIOPackage): string {
  const spec = pkg.spec;
  const lines: string[] = [
    `╔══════════════════════════════════════════╗`,
    `║  📦 Agent Package Summary               ║`,
    `╠══════════════════════════════════════════╣`,
    `║  Name:      ${spec.identity.name.padEnd(30)}║`,
    `║  Version:   ${spec.identity.version.padEnd(30)}║`,
    `║  Role:      ${spec.identity.role.padEnd(30)}║`,
    `║  Author:    ${spec.identity.author.padEnd(30)}║`,
    `║  Format:    ${pkg.formatVersion.padEnd(30)}║`,
    `╠══════════════════════════════════════════╣`,
    `║  Components:                              ║`,
    `║    Personality:    ${spec.personality.version.padEnd(25)}║`,
    `║    System Prompt:  ${spec.systemPrompt.version.padEnd(25)}║`,
    `║    Skills:         ${String(spec.skills.length).padEnd(25)}║`,
    `║    Tools:          ${String(spec.tools.length).padEnd(25)}║`,
    `║    Workflows:      ${String(spec.workflows.length).padEnd(25)}║`,
    `║    Plugins:        ${String(spec.plugins.length).padEnd(25)}║`,
    `║    Languages:      ${spec.identity.languages.join(', ').padEnd(25)}║`,
    `╚══════════════════════════════════════════╝`,
  ];
  return lines.join('\n');
}
