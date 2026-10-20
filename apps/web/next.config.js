/**
 * @type {import('next').NextConfig}
 *
 * Environment variable detection for API keys.
 * Server-side env vars are checked at build/dev time and exposed as
 * public NEXT_PUBLIC_OPTIMUS_<PROVIDER>_CONFIGURED booleans so the UI
 * can detect which providers are set via .env without exposing the
 * actual key values to the client.
 */

const path = require('path');
const TRANSPILE_PACKAGES = require('../../config/next-transpile-packages');

const PROVIDER_ENV_MAP = {
  anthropic: 'ANTHROPIC_API_KEY',
  openai: 'OPENAI_API_KEY',
  deepseek: 'DEEPSEEK_API_KEY',
  groq: 'GROQ_API_KEY',
  gemini: 'GEMINI_API_KEY',
  mistral: 'MISTRAL_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  cohere: 'COHERE_API_KEY',
  nvidia_nim: 'NVIDIA_NIM_API_KEY',
  together: 'TOGETHER_API_KEY',
  xai: 'XAI_API_KEY',
  perplexity: 'PERPLEXITY_API_KEY',
  ollama: 'OLLAMA_BASE_URL',
  lmstudio: 'LM_STUDIO_BASE_URL',
  context7: 'CONTEXT7_API_KEY',
};

// Build public flags: only set to 'true' if the actual env var has a value
const providerFlags = {};
for (const [id, envVar] of Object.entries(PROVIDER_ENV_MAP)) {
  const val = process.env[envVar];
  if (val && val.length > 0 && val !== 'YOUR_API_KEY_HERE') {
    providerFlags[`NEXT_PUBLIC_OPTIMUS_${id.toUpperCase()}_CONFIGURED`] = 'true';
  }
}

const nextConfig = {
  transpilePackages: TRANSPILE_PACKAGES,
  env: providerFlags,
  experimental: {
    // Avoid exhausting memory when Compose builds the API and web images together.
    cpus: 1,
  },
  // Standalone output produces a self-contained server bundle for container
  // images. The tracing root is the monorepo root so the workspace's shared
  // node_modules and `@optimus/*` packages are traced correctly.
  output: 'standalone',
  outputFileTracingRoot: path.join(__dirname, '../../'),
};

module.exports = nextConfig;
