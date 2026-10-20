# Optimus 2.5 — Getting Started Guide

## API Keys, Budgeting, and Running with Next.js

> **Audience:** Developers running Optimus 2.5 privately for research and development.
> **Stack:** Next.js (frontend) + Fastify API (backend) + optional LLM providers.

---

## 1. Required API Keys — Where to Get Them

Optimus 2.5 is provider-agnostic. You configure **only** the providers you actually want to use. The framework supports 12+ LLM providers, but you can start with just **one**.

### LLM Provider Keys

| Provider | Env Variable | Get Your Key At | Minimal Cost |
|----------|-------------|-----------------|-------------|
| **DeepSeek** (⭐ recommended starter) | `DEEPSEEK_API_KEY` | [platform.deepseek.com/api_keys](https://platform.deepseek.com/api_keys) | ~$0.14/M input tokens |
| **Anthropic** (Claude Sonnet 4) | `ANTHROPIC_API_KEY` | [console.anthropic.com](https://console.anthropic.com/) | $3.00/M input tokens |
| **OpenAI** (GPT-4o / GPT-4o-mini) | `OPENAI_API_KEY` | [platform.openai.com/api-keys](https://platform.openai.com/api-keys) | $2.50/$0.15 per M input |
| **Google Gemini** | `GEMINI_API_KEY` | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) | **Free tier available** |
| **Groq** (fast inference) | `GROQ_API_KEY` | [console.groq.com/keys](https://console.groq.com/keys) | **Free tier available** |
| **Mistral** | `MISTRAL_API_KEY` | [console.mistral.ai](https://console.mistral.ai/) | From $0.02/M tokens (Nemo) |
| **OpenRouter** (gateway to many models) | `OPENROUTER_API_KEY` | [openrouter.ai/keys](https://openrouter.ai/keys) | Varies by model |
| **Cohere** | `COHERE_API_KEY` | [dashboard.cohere.com/api-keys](https://dashboard.cohere.com/api-keys) | Free trial available |
| **Together AI** | `TOGETHER_API_KEY` | [api.together.xyz](https://api.together.xyz) | ~$0.10–$0.60/M |

### Local Models (No API Key Needed)

| Provider | Env Variable | How to Install |
|----------|-------------|---------------|
| **Ollama** | `OLLAMA_BASE_URL` | [ollama.com](https://ollama.com) — run `ollama pull llama3` |
| **LM Studio** | `LM_STUDIO_BASE_URL` | [lmstudio.ai](https://lmstudio.ai) — start local server |

### Optional: Vector Database Keys

| Service | Env Variable | Get Your Key At | Free Tier |
|---------|-------------|-----------------|----------|
| **Qdrant** (self-hosted) | `QDRANT_API_KEY` | [qdrant.tech](https://qdrant.tech) | Open source, self-hosted |
| **Pinecone** | `PINECONE_API_KEY` | [pinecone.io](https://www.pinecone.io) | Free tier: 1 pod index |
| **PostgreSQL (pgvector)** | `DATABASE_URL` | Install locally or use [Neon](https://neon.tech) (free tier) | 0.5GB storage free |

### Optional: Communication / Notification Keys

| Service | Env Variable | Get Your Key At |
|---------|-------------|-----------------|
| **Slack** | `OPTIMUS_COMM_SLACK_TOKEN` | [api.slack.com/apps](https://api.slack.com/apps) |
| **Discord** | `OPTIMUS_COMM_DISCORD_TOKEN` | [discord.com/developers](https://discord.com/developers/applications) |
| **Telegram** | `OPTIMUS_COMM_TELEGRAM_BOT_TOKEN` | [t.me/BotFather](https://t.me/BotFather) |
| **Email (SMTP)** | `OPTIMUS_COMM_EMAIL_SMTP_HOST` | Your email provider's SMTP settings |

---

## 2. Pricing Tiers & Budget-Friendly Options

### 💰 Estimated Monthly Costs

Here's what you can expect for **personal research/development usage** (not production serving):

| Usage Level | DeepSeek Only | Gemini (Free Tier) | Claude Sonnet 4 | GPT-4o-mini |
|-------------|--------------|-------------------|-----------------|-------------|
| Light (~1M tokens/month) | **~$0.30** | **$0.00** | ~$8.00 | ~$0.50 |
| Moderate (~10M tokens/month) | **~$3.00** | **$0.00** | ~$80.00 | ~$5.00 |
| Heavy (~100M tokens/month) | ~$30.00 | N/A (rate limited) | ~$800.00 | ~$50.00 |

### 🏆 Cheapest Configurations (Ranked)

1. **$0 / month** — Ollama (local) + built-in HNSW vector search (no external APIs at all)
2. **$0 / month** — Google Gemini Free Tier + built-in vector search
3. **~$0.30 / month** — DeepSeek chat + built-in vector search
4. **~$4 / month** — DeepSeek (primary) + Groq free tier (fallback)

### 🧠 Budget Tips

- **Use Optimus's cost governance:** Set `OPTIMUS_COST_BUDGET_GLOBAL=10` to cap monthly spend at $10.
- **Model tier routing:** Configure cheap models for simple tasks and expensive models only for complex reasoning.
- **Prompt caching:** Anthropic offers up to 90% savings on repeated context with prompt caching.
- **Batch processing:** Most providers offer ~50% discount on batch (non-real-time) requests.
- **Start local:** Run Ollama with Llama 3 or Mistral for zero-cost development and testing.

---

## 3. Next.js Project Setup

Optimus 2.5 ships as a **pnpm monorepo** with a Next.js app already in `apps/web`. Here's how to set it up:

### Prerequisites

```bash
# Node.js 20+ (check with: node -v)
# pnpm 9+ (install with: npm install -g pnpm@9)
```

### Clone & Install

```bash
# Clone the repository (if you haven't already)
git clone <your-repo-url> optimus-3.0
cd optimus-3.0

# Install all dependencies
pnpm install

# Build all packages
pnpm build
```

### Package Structure (Relevant Parts)

```
optimus-3.0/
├── apps/
│   ├── web/          ← Next.js app (your frontend)
│   └── api/          ← Fastify REST API server
├── packages/
│   ├── orchestrator/ ← Core agent orchestration
│   ├── core/         ↑ Shared types and utilities
│   ├── mcp/          ↓ MCP protocol support
│   ├── skills-engine/
│   ├── workflow-engine/
│   ├── second-brain/ ← Memory & persistence
│   ├── graph-reasoning/
│   ├── prompt-engine/
│   └── ui/           ← Shared UI components
└── .env.example      ← All configuration options
```

---

## 4. Securing Your API Keys

### Step 1: Copy the environment template

```bash
cp .env.example .env.local
```

### Step 2: Edit `.env.local` with your keys

Open `.env.local` and fill in your chosen provider(s):

```bash
# ─── START WITH JUST ONE PROVIDER ───────────────────────────────────
# DeepSeek is the cheapest and fastest to get started
DEEPSEEK_API_KEY=sk-your-deepseek-api-key-here
OPTIMUS_DEFAULT_MODEL=deepseek-chat
OPTIMUS_DEFAULT_PROVIDER=deepseek

# ─── COST GOVERNANCE (highly recommended) ───────────────────────────
OPTIMUS_COST_BUDGET_GLOBAL=10            # Cap spend at $10/month
OPTIMUS_COST_BUDGET_PERIOD=monthly
OPTIMUS_COST_ALERT_THRESHOLD=0.8         # Alert at $8

# ─── SERVER CONFIG ──────────────────────────────────────────────────
OPTIMUS_PORT=3100
OPTIMUS_NODE_ENV=development
OPTIMUS_LOG_LEVEL=info
OPTIMUS_MASTER_KEY=generate-a-random-32-char-secret-here

# ─── VECTOR SEARCH (in-memory is free, no setup needed) ─────────────
VECTOR_DB_TYPE=hnsw-inmemory          # No external DB required
```

### Step 3: Add `.env.local` to `.gitignore`

```bash
# Already in .gitignore — but verify:
echo ".env.local" >> .gitignore
```

> **Never commit `.env.local` to version control.** It contains secret API keys.

---

## 5. Running the Optimus 2.5 Agent

### Start the API Server

```bash
# Terminal 1: Start the Fastify API (port 3100)
cd optimus-3.0
pnpm --filter @optimus/api dev
```

You should see:

```
╔══════════════════════════════════════════════════════╗
║  🚀 Optimus 3.0 API Server running                     ║
║                                                     ║
║  HTTP:     http://localhost:3100                     ║
║  Docs:     http://localhost:3100/api/v1/docs         ║
║  Health:   http://localhost:3100/api/v1/health       ║
╚══════════════════════════════════════════════════════╝
```

### Start the Next.js Frontend

```bash
# Terminal 2: Start the Next.js dev server (port 3000)
pnpm --filter @optimus/web dev
```

### Code Snippet: Calling the Agent from Next.js

Create a simple page or API route to interact with the agent:

```tsx
// apps/web/src/app/page.tsx
'use client';

import { useState } from 'react';

export default function Home() {
  const [prompt, setPrompt] = useState('');
  const [response, setResponse] = useState('');
  const [loading, setLoading] = useState(false);

  const askAgent = async () => {
    setLoading(true);
    setResponse('');

    try {
      const res = await fetch('http://localhost:3100/api/v1/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': process.env.NEXT_PUBLIC_OPTIMUS_API_KEY || '',
        },
        body: JSON.stringify({
          messages: [
            { role: 'system', content: 'You are Optimus 3.0, a powerful multi-agent orchestration platform.' },
            { role: 'user', content: prompt },
          ],
          stream: true,
          model: 'deepseek-chat',
        }),
      });

      if (!res.ok) {
        const err = await res.text();
        setResponse(`Error: ${err}`);
        return;
      }

      const reader = res.body?.getReader();
      const decoder = new TextDecoder();

      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const text = decoder.decode(value, { stream: true });

          // Parse SSE data
          const lines = text.split('\n');
          for (const line of lines) {
            if (line.startsWith('data: ')) {
              const data = line.slice(6);
              if (data === '[DONE]') continue;
              try {
                const parsed = JSON.parse(data);
                setResponse(prev => prev + (parsed.content || ''));
              } catch {
                setResponse(prev => prev + data);
              }
            }
          }
        }
      }
    } catch (err: any) {
      setResponse(`Connection error: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <main style={{ maxWidth: 700, margin: '40px auto', padding: '0 20px', fontFamily: 'system-ui' }}>
      <h1 style={{ color: '#6366f1' }}>Optimus 3.0 Agent</h1>
      <textarea
        value={prompt}
        onChange={e => setPrompt(e.target.value)}
        placeholder="Ask the agent anything..."
        rows={4}
        style={{ width: '100%', padding: 12, fontSize: 16, borderRadius: 8, border: '1px solid #ddd' }}
      />
      <button
        onClick={askAgent}
        disabled={loading || !prompt}
        style={{
          marginTop: 12,
          padding: '10px 24px',
          fontSize: 16,
          background: loading ? '#94a3b8' : '#6366f1',
          color: '#fff',
          border: 'none',
          borderRadius: 8,
          cursor: loading ? 'not-allowed' : 'pointer',
        }}
      >
        {loading ? 'Thinking...' : 'Ask Agent'}
      </button>
      {response && (
        <pre style={{ marginTop: 20, padding: 16, background: '#f1f5f9', borderRadius: 8, whiteSpace: 'pre-wrap' }}>
          {response}
        </pre>
      )}
    </main>
  );
}
```

### Alternative: Use the Agent as a Library

You can also import the orchestrator directly in a Node.js script or Next.js API route:

```tsx
// apps/web/src/app/api/agent/route.ts (Next.js App Router API route)
import { NextRequest, NextResponse } from 'next/server';
import {
  createModelRouter,
  createProviderExecutor,
} from '@optimus/orchestrator';
import type { LLMRequest } from '@optimus/orchestrator';

export async function POST(request: NextRequest) {
  const body = await request.json();
  const { prompt, model = 'deepseek-chat' } = body;

  const router = createModelRouter();
  router.registerProvider('deepseek', {
    apiKey: process.env.DEEPSEEK_API_KEY || '',
    baseUrl: process.env.DEEPSEEK_BASE_URL,
  });

  const executor = createProviderExecutor(router);

  const llmRequest: LLMRequest = {
    model,
    messages: [
      { role: 'system', content: 'You are Optimus 3.0.' },
      { role: 'user', content: prompt },
    ],
  };

  try {
    const response = await executor.execute(llmRequest);
    return NextResponse.json({ success: true, data: response.content });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message },
      { status: 500 }
    );
  }
}
```

---

## 6. Verification Commands

### Check that everything is running

```bash
# Health check via curl
curl http://localhost:3100/api/v1/health

# Expected response:
# {"success":true,"data":{"status":"ok","version":"0.1.0",...}}

# List configured providers
curl http://localhost:3100/api/v1/providers

# Expected response (will show which providers have keys configured):
# {"success":true,"data":{"providers":["deepseek"],...}}
```

### Quick test — send a chat message

```bash
curl -X POST http://localhost:3100/api/v1/chat \
  -H "Content-Type: application/json" \
  -d '{
    "messages": [
      {"role": "system", "content": "You are Optimus 3.0."},
      {"role": "user", "content": "Say hello in one sentence."}
    ],
    "model": "deepseek-chat"
  }'
```

### Run the test suite

```bash
# Run all tests
pnpm test

# Or just the core + orchestrator tests (fastest)
pnpm test:core
pnpm test:orchestrator
```

---

## Quick-Start Checklist

- [ ] Copy `.env.example` → `.env.local`
- [ ] Add at least **one** API key (DeepSeek or Gemini Free Tier recommended)
- [ ] Set `OPTIMUS_COST_BUDGET_GLOBAL=10` to cap spend
- [ ] Run `pnpm install` and `pnpm build`
- [ ] Start API: `pnpm --filter @optimus/api dev`
- [ ] Start Next.js: `pnpm --filter @optimus/web dev`
- [ ] Verify health: `curl http://localhost:3100/api/v1/health`
- [ ] Send a test chat via curl or the web UI
- [ ] Experiment with Ollama for zero-cost local inference

---

## Troubleshooting

| Problem | Likely Cause | Solution |
|---------|-------------|----------|
| `401 Unauthorized` | Missing or invalid API key | Check `.env.local` — verify the key is correct |
| `429 Too Many Requests` | Rate limit exceeded | Wait a minute or switch to a provider with higher limits |
| `ECONNREFUSED` on localhost:3100 | API server not running | Start it with `pnpm --filter @optimus/api dev` |
| `Model not found: deepseek-chat` | Model name mismatch | Check the provider's model list; update `OPTIMUS_DEFAULT_MODEL` |
| Budget exceeded | Cost cap hit | Increase `OPTIMUS_COST_BUDGET_GLOBAL` or wait for the next period |

---

> **Pro tip:** Start with **DeepSeek** ($0.14/M tokens) + **in-memory HNSW vector search** (free, no DB needed). This gives you a fully functional Optimus 2.5 agent for less than a dollar per month of personal use. When you need more, add Gemini's free tier as a fallback — still $0.
