/**
 * Legacy Dashboard — Server-rendered HTML dashboard string
 *
 * Enhanced with glassmorphism, micro-animations (CSS), and live agent visualization.
 * For non-React environments and quick previews.
 */

export function renderDashboard(container: HTMLElement): void {
  container.innerHTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Optimus 3.0 — Agent Operations Dashboard</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet">
  <style>
    *, *::before, *::after { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: 'Inter', -apple-system, sans-serif;
      background: #0f172a;
      color: #e2e8f0;
      min-height: 100vh;
      overflow-x: hidden;
    }
    .font-mono { font-family: 'JetBrains Mono', monospace; }

    /* ─── Glass Core ───────────────────────────────────────────── */
    .glass {
      background: rgba(30, 41, 59, 0.6);
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      border: 1px solid rgba(148, 163, 184, 0.08);
    }
    .glass-strong {
      background: rgba(30, 41, 59, 0.8);
      backdrop-filter: blur(20px);
      -webkit-backdrop-filter: blur(20px);
      border: 1px solid rgba(148, 163, 184, 0.1);
    }

    /* ─── Animations ────────────────────────────────────────────── */
    @keyframes fadeInUp {
      from { opacity: 0; transform: translateY(20px); }
      to { opacity: 1; transform: translateY(0); }
    }
    @keyframes fadeInLeft {
      from { opacity: 0; transform: translateX(-20px); }
      to { opacity: 1; transform: translateX(0); }
    }
    @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
    @keyframes pulseGlow { 0%, 100% { box-shadow: 0 0 8px rgba(52, 211, 153, 0.2); } 50% { box-shadow: 0 0 20px rgba(52, 211, 153, 0.5); } }
    @keyframes slideBar { from { width: 0; } to { width: var(--bar-w); } }
    @keyframes countUp { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
    @keyframes shimmer { 0% { background-position: -200% 0; } 100% { background-position: 200% 0; } }
    @keyframes float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }
    @keyframes spin { to { transform: rotate(360deg); } }
    @keyframes ripple { to { transform: scale(4); opacity: 0; } }

    .animate-in { animation: fadeInUp 0.5s ease-out both; }
    .animate-in-left { animation: fadeInLeft 0.4s ease-out both; }
    .animate-pulse { animation: pulse 2s ease-in-out infinite; }
    .animate-pulse-glow { animation: pulseGlow 2s ease-in-out infinite; }
    .animate-float { animation: float 3s ease-in-out infinite; }
    .animate-shimmer {
      background: linear-gradient(90deg, transparent 0%, rgba(148,163,184,0.05) 50%, transparent 100%);
      background-size: 200% 100%;
      animation: shimmer 3s ease-in-out infinite;
    }

    /* ─── Sidebar ──────────────────────────────────────────────── */
    .sidebar { width: 240px; display: flex; flex-direction: column; }
    .sidebar-item {
      display: flex; align-items: center; gap: 10px; padding: 10px 14px;
      border-radius: 10px; font-size: 13px; cursor: pointer;
      color: #64748b; text-decoration: none;
      transition: all 0.2s ease;
      position: relative; overflow: hidden;
    }
    .sidebar-item:hover { background: rgba(59, 130, 246, 0.08); color: #94a3b8; transform: translateX(3px); }
    .sidebar-item.active { background: rgba(59, 130, 246, 0.12); color: #60a5fa; }
    .sidebar-item.active::before {
      content: ''; position: absolute; left: 0; top: 50%; transform: translateY(-50%);
      width: 3px; height: 20px; border-radius: 0 3px 3px 0;
      background: linear-gradient(to bottom, #3b82f6, #8b5cf6);
    }
    .sidebar-item .badge {
      margin-left: auto; font-size: 10px; font-weight: 700;
      padding: 1px 7px; border-radius: 20px;
      background: rgba(59, 130, 246, 0.15); color: #60a5fa;
    }

    /* ─── Metric Cards ──────────────────────────────────────────── */
    .metric-card {
      animation: fadeInUp 0.5s ease-out both;
      transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
      cursor: pointer;
    }
    .metric-card:hover { transform: translateY(-4px); }
    .metric-card .value {
      font-size: 28px; font-weight: 800; letter-spacing: -0.02em;
      font-family: 'JetBrains Mono', monospace;
    }
    .metric-card .trend-up { color: #34d399; }
    .metric-card .trend-down { color: #fb7185; }

    /* ─── Agent Table ───────────────────────────────────────────── */
    .agent-row { transition: all 0.2s ease; cursor: pointer; }
    .agent-row:hover { background: rgba(59, 130, 246, 0.05); }
    .agent-status { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
    .agent-status.online { background: #34d399; box-shadow: 0 0 10px rgba(52, 211, 153, 0.4); }
    .agent-status.busy { background: #fbbf24; animation: pulse 1.5s ease-in-out infinite; }
    .agent-status.error { background: #fb7185; box-shadow: 0 0 10px rgba(248, 113, 113, 0.4); }

    /* ─── Progress Bars ─────────────────────────────────────────── */
    .progress-bar {
      height: 4px; border-radius: 4px; background: rgba(51, 65, 85, 0.5);
      overflow: hidden;
    }
    .progress-fill {
      height: 100%; border-radius: 4px;
      background: linear-gradient(90deg, #3b82f6, #8b5cf6);
      animation: slideBar 1s ease-out both;
    }

    /* ─── Task Timeline ─────────────────────────────────────────── */
    .task-item {
      animation: fadeInUp 0.4s ease-out both;
      display: flex; gap: 12px; padding: 8px 0;
      position: relative;
    }
    .task-item::before {
      content: ''; position: absolute; left: 7px; top: 24px; bottom: 0;
      width: 1px; background: rgba(51, 65, 85, 0.5);
    }
    .task-item:last-child::before { display: none; }
    .task-dot {
      width: 16px; height: 16px; border-radius: 50%; border: 2px solid;
      display: flex; align-items: center; justify-content: center;
      font-size: 7px; font-weight: 700; flex-shrink: 0; margin-top: 2px;
    }
    .task-dot.running { border-color: #3b82f6; color: #60a5fa; background: rgba(59,130,246,0.15); }
    .task-dot.completed { border-color: #34d399; color: #34d399; background: rgba(52,211,153,0.15); }
    .task-dot.queued { border-color: #64748b; color: #64748b; background: rgba(100,116,139,0.15); }

    /* ─── Alerts ────────────────────────────────────────────────── */
    .alert-bar {
      animation: fadeInUp 0.3s ease-out both;
      display: flex; align-items: center; gap: 8px;
      padding: 6px 12px; border-radius: 8px; font-size: 11px;
    }
    .alert-bar.critical { background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.2); color: #fca5a5; }
    .alert-bar.warning { background: rgba(251,191,36,0.1); border: 1px solid rgba(251,191,36,0.2); color: #fcd34d; }
    .alert-bar.info { background: rgba(59,130,246,0.1); border: 1px solid rgba(59,130,246,0.2); color: #93c5fd; }

    /* ─── Chart Bars ────────────────────────────────────────────── */
    .chart-bar {
      transition: height 0.6s cubic-bezier(0.4, 0, 0.2, 1);
      min-width: 4px; border-radius: 2px 2px 0 0;
      background: linear-gradient(to top, rgba(59,130,246,0.3), rgba(59,130,246,0.6));
    }
    .chart-bar:hover { background: linear-gradient(to top, rgba(59,130,246,0.5), rgba(59,130,246,0.9)); }

    /* ─── Swarm Grid ────────────────────────────────────────────── */
    .swarm-agent {
      width: 36px; height: 36px; border-radius: 10px;
      display: flex; align-items: center; justify-content: center;
      font-size: 10px; font-weight: 700; cursor: pointer;
      transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
      position: relative;
    }
    .swarm-agent:hover { transform: scale(1.15); z-index: 10; }
    .swarm-agent.online { background: rgba(52,211,153,0.15); color: #34d399; border: 1px solid rgba(52,211,153,0.3); }
    .swarm-agent.busy { background: rgba(251,191,36,0.15); color: #fbbf24; border: 1px solid rgba(251,191,36,0.3); }
    .swarm-agent.error { background: rgba(248,113,113,0.15); color: #fb7185; border: 1px solid rgba(248,113,113,0.3); }
    .swarm-agent .pulse-ring {
      position: absolute; inset: -4px; border-radius: 12px;
      border: 1.5px solid; opacity: 0;
      animation: ripple 2s ease-out infinite;
    }
    .swarm-agent:hover .pulse-ring { opacity: 1; }

    /* ─── Scrollbar ─────────────────────────────────────────────── */
    ::-webkit-scrollbar { width: 6px; }
    ::-webkit-scrollbar-track { background: transparent; }
    ::-webkit-scrollbar-thumb { background: rgba(148, 163, 184, 0.2); border-radius: 3px; }
    ::-webkit-scrollbar-thumb:hover { background: rgba(148, 163, 184, 0.3); }

    /* ─── Utilities ─────────────────────────────────────────────── */
    .grid-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; }
    .grid-2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px; }
    .flex-center { display: flex; align-items: center; justify-content: center; }
    .text-gradient { background: linear-gradient(135deg, #60a5fa, #a78bfa); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
    .btn-primary {
      padding: 8px 18px; border-radius: 10px; border: none; cursor: pointer;
      background: linear-gradient(135deg, #3b82f6, #8b5cf6);
      color: white; font-size: 12px; font-weight: 600;
      transition: all 0.2s ease; box-shadow: 0 4px 15px rgba(59, 130, 246, 0.25);
    }
    .btn-primary:hover { transform: translateY(-1px); box-shadow: 0 6px 20px rgba(59, 130, 246, 0.35); }
    .btn-secondary {
      padding: 8px 16px; border-radius: 10px; cursor: pointer;
      background: rgba(59, 130, 246, 0.1); border: 1px solid rgba(59, 130, 246, 0.2);
      color: #60a5fa; font-size: 12px; font-weight: 500;
      transition: all 0.2s ease;
    }
    .btn-secondary:hover { background: rgba(59, 130, 246, 0.15); }
  </style>
</head>
<body>
  <div class="flex" style="height: 100vh; overflow: hidden;">
    <!-- ─── Sidebar ─────────────────────────────────────────────── -->
    <aside class="sidebar glass-strong" style="border-right: 1px solid rgba(148,163,184,0.08); animation: fadeInLeft 0.4s ease-out;">
      <div class="p-4" style="border-bottom: 1px solid rgba(148,163,184,0.06);">
        <div class="flex items-center gap-3">
          <div class="animate-float" style="width: 36px; height: 36px; border-radius: 10px; background: linear-gradient(135deg, #3b82f6, #8b5cf6); display: flex; align-items: center; justify-content: center; font-size: 18px; color: white; box-shadow: 0 4px 12px rgba(59,130,246,0.3);">⚡</div>
          <div>
            <div style="font-weight: 700; font-size: 16px; color: white; letter-spacing: -0.02em;">Optimus 3.0</div>
            <div style="font-size: 9px; color: #475569; font-weight: 500; letter-spacing: 0.1em; text-transform: uppercase;">Agent Operations</div>
          </div>
        </div>
      </div>
      <nav class="flex-1 p-3" style="overflow-y: auto;">
        ${['Dashboard', 'Agents', 'Tasks', 'Workflows', 'Memory', 'Settings'].map((item, i) =>
          `<a class="sidebar-item ${item === 'Dashboard' ? 'active' : ''}" style="animation-delay: ${i * 0.05}s">
            <span>${['◆','◈','▸','◈','◊','⚙'][i]}</span>
            <span>${item}</span>
            ${item === 'Agents' ? '<span class="badge">12</span>' : ''}
            ${item === 'Tasks' ? '<span class="badge">4</span>' : ''}
          </a>`
        ).join('')}
      </nav>
      <div class="p-4" style="border-top: 1px solid rgba(148,163,184,0.06);">
        <div class="flex items-center gap-3">
          <div class="animate-pulse-glow" style="width: 8px; height: 8px; border-radius: 50%; background: #34d399;"></div>
          <div style="font-size: 10px; color: #475569;">All systems nominal</div>
        </div>
      </div>
    </aside>

    <!-- ─── Main Content ────────────────────────────────────────── -->
    <main class="flex-1" style="overflow-y: auto; padding: 24px;">
      <!-- Header -->
      <div class="flex items-center justify-between mb-6" style="animation: fadeInUp 0.4s ease-out;">
        <div>
          <h1 style="font-size: 24px; font-weight: 700; color: white; letter-spacing: -0.02em;">Dashboard</h1>
          <p style="font-size: 13px; color: #475569; margin-top: 2px;">Agent swarm status overview</p>
        </div>
        <div class="flex items-center gap-3">
          <div class="flex items-center gap-2" style="padding: 6px 12px; border-radius: 8px; background: rgba(30,41,59,0.6); border: 1px solid rgba(148,163,184,0.08);">
            <div class="animate-pulse" style="width: 6px; height: 6px; border-radius: 50%; background: #34d399;"></div>
            <span style="font-size: 11px; color: #64748b;">47 agents online</span>
          </div>
          <button class="btn-primary">+ Spawn Agent</button>
        </div>
      </div>

      <!-- KPI Cards -->
      <div class="grid-4 mb-6">
        ${[
          { label: 'Active Agents', value: '47', icon: '◆', color: '#3b82f6', trend: '+12%', positive: true, delay: '0.1s' },
          { label: 'Tasks Today', value: '1,284', icon: '▸', color: '#34d399', trend: '+8%', positive: true, delay: '0.15s' },
          { label: 'Avg Latency', value: '1.2s', icon: '◉', color: '#fbbf24', trend: '-0.3s', positive: true, delay: '0.2s' },
          { label: 'Cost Today', value: '$142', icon: '⚡', color: '#fb7185', trend: '+5%', positive: false, delay: '0.25s' },
        ].map(kpi => `
          <div class="glass metric-card" style="padding: 20px; border-radius: 16px; animation-delay: ${kpi.delay};">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px;">
              <div>
                <div style="font-size: 11px; color: #64748b; font-weight: 500; text-transform: uppercase; letter-spacing: 0.05em;">${kpi.label}</div>
                <div class="value" style="color: white; margin-top: 4px;">${kpi.value}</div>
              </div>
              <div style="font-size: 18px; opacity: 0.6;">${kpi.icon}</div>
            </div>
            <div style="font-size: 11px;">
              <span class="${kpi.positive ? 'trend-up' : 'trend-down'}">${kpi.positive ? '↑' : '↓'} ${kpi.trend}</span>
              <span style="color: #475569;"> vs yesterday</span>
            </div>
          </div>
        `).join('')}
      </div>

      <!-- Agent Table + Timeline -->
      <div class="grid-2 mb-6">
        <!-- Agent Table -->
        <div class="glass" style="border-radius: 16px; overflow: hidden; animation: fadeInUp 0.5s ease-out 0.2s both;">
          <div class="flex items-center justify-between p-4" style="border-bottom: 1px solid rgba(148,163,184,0.06);">
            <h3 style="font-size: 13px; font-weight: 600; color: #e2e8f0;">Active Agents</h3>
            <button class="btn-secondary" style="padding: 4px 12px; font-size: 10px;">View All</button>
          </div>
          <div style="overflow-x: auto;">
            <table style="width: 100%; border-collapse: collapse;">
              <thead>
                <tr style="border-bottom: 1px solid rgba(148,163,184,0.06);">
                  <th style="text-align: left; padding: 10px 14px; font-size: 9px; color: #475569; text-transform: uppercase; letter-spacing: 0.08em;">Agent</th>
                  <th style="text-align: left; padding: 10px 14px; font-size: 9px; color: #475569; text-transform: uppercase; letter-spacing: 0.08em;">Role</th>
                  <th style="text-align: left; padding: 10px 14px; font-size: 9px; color: #475569; text-transform: uppercase; letter-spacing: 0.08em;">Status</th>
                  <th style="text-align: left; padding: 10px 14px; font-size: 9px; color: #475569; text-transform: uppercase; letter-spacing: 0.08em;">Tasks</th>
                  <th style="text-align: left; padding: 10px 14px; font-size: 9px; color: #475569; text-transform: uppercase; letter-spacing: 0.08em;">Latency</th>
                </tr>
              </thead>
              <tbody>
                ${[
                  { name: 'Alpha-7', role: 'Research', status: 'online', tasks: 142, latency: 1.2, model: 'Opus' },
                  { name: 'Beta-3', role: 'Analysis', status: 'busy', tasks: 89, latency: 0.8, model: 'GPT-4o' },
                  { name: 'Gamma-9', role: 'Code Gen', status: 'online', tasks: 256, latency: 2.1, model: 'Sonnet' },
                  { name: 'Delta-1', role: 'Extract', status: 'online', tasks: 67, latency: 0.4, model: 'Llama-3' },
                  { name: 'Epsilon-5', role: 'Verify', status: 'error', tasks: 34, latency: 3.5, model: 'GPT-4o-mini' },
                ].map((a, i) => `
                  <tr class="agent-row" style="border-bottom: 1px solid rgba(148,163,184,0.04); animation: fadeInUp 0.3s ease-out ${0.25 + i * 0.05}s both;">
                    <td style="padding: 10px 14px;">
                      <div class="flex items-center gap-2.5">
                        <span class="agent-status ${a.status}"></span>
                        <div>
                          <div style="font-size: 13px; font-weight: 500; color: #e2e8f0;">${a.name}</div>
                          <div style="font-size: 9px; color: #475569;">${a.model}</div>
                        </div>
                      </div>
                    </td>
                    <td style="padding: 10px 14px; font-size: 12px; color: #64748b;">${a.role}</td>
                    <td style="padding: 10px 14px;"><span style="font-size: 10px; font-weight: 500; color: ${a.status === 'online' ? '#34d399' : a.status === 'busy' ? '#fbbf24' : '#fb7185'};">${a.status}</span></td>
                    <td style="padding: 10px 14px; font-size: 12px; color: #94a3b8;">${a.tasks}</td>
                    <td style="padding: 10px 14px;">
                      <div class="flex items-center gap-2">
                        <div class="progress-bar" style="width: 60px;">
                          <div class="progress-fill" style="--bar-w: ${Math.min(a.latency / 4 * 100, 100)}%;"></div>
                        </div>
                        <span style="font-size: 10px; color: #64748b; font-family: 'JetBrains Mono', monospace;">${a.latency.toFixed(1)}s</span>
                      </div>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <!-- Task Timeline -->
        <div class="glass" style="border-radius: 16px; padding: 20px; animation: fadeInUp 0.5s ease-out 0.25s both;">
          <div class="flex items-center justify-between mb-4">
            <h3 style="font-size: 13px; font-weight: 600; color: #e2e8f0;">Task Timeline</h3>
            <span style="font-size: 10px; color: #475569; font-family: 'JetBrains Mono', monospace;">Live</span>
          </div>
          ${[
            { title: 'Research market trends', desc: 'Analyzing Q3 data across 12 sources', status: 'completed', agent: 'Alpha-7', time: '2m ago' },
            { title: 'Generate competitor report', desc: 'Cross-referencing 5 competitors', status: 'running', agent: 'Beta-3', time: '30s ago' },
            { title: 'Validate data quality', desc: 'Fact-checking claims across outputs', status: 'queued', agent: 'Epsilon-5', time: '--' },
            { title: 'Compile final summary', desc: 'Assembling markdown deliverable', status: 'queued', agent: 'Gamma-9', time: '--' },
          ].map((t, i) => `
            <div class="task-item" style="animation-delay: ${0.3 + i * 0.08}s;">
              <div class="task-dot ${t.status}" style="${t.status === 'running' ? 'animation: pulse 1.5s ease-in-out infinite;' : ''}">
                ${t.status === 'completed' ? '✓' : t.status === 'running' ? '◉' : '○'}
              </div>
              <div style="flex: 1; min-width: 0;">
                <div style="display: flex; justify-content: space-between; align-items: flex-start;">
                  <div>
                    <div style="font-size: 13px; font-weight: 500; color: #e2e8f0;">${t.title}</div>
                    <div style="font-size: 11px; color: #475569; margin-top: 1px;">${t.desc}</div>
                  </div>
                  ${t.status === 'running' ? '<div class="progress-bar" style="width: 48px; flex-shrink: 0;"><div class="progress-fill" style="--bar-w: 60%; width: 60%;"></div></div>' : ''}
                </div>
                <div style="display: flex; gap: 12px; margin-top: 4px; font-size: 10px; color: #475569;">
                  <span style="font-family: 'JetBrains Mono', monospace;">${t.agent}</span>
                  <span>${t.time}</span>
                </div>
              </div>
            </div>
          `).join('')}
        </div>
      </div>

      <!-- Swarm Visualization + Live Metrics -->
      <div class="grid-2 mb-6">
        <!-- Swarm Grid -->
        <div class="glass" style="border-radius: 16px; padding: 20px; animation: fadeInUp 0.5s ease-out 0.3s both;">
          <div class="flex items-center justify-between mb-4">
            <h3 style="font-size: 13px; font-weight: 600; color: #e2e8f0;">Swarm Visualization</h3>
            <div class="flex items-center gap-2">
              <div class="animate-pulse" style="width: 6px; height: 6px; border-radius: 50%; background: #34d399;"></div>
              <span style="font-size: 10px; color: #475569;">47/50 agents</span>
            </div>
          </div>
          <div style="display: flex; flex-wrap: wrap; gap: 6px;">
            ${Array.from({ length: 24 }, (_, i) => {
              const statuses = ['online', 'online', 'online', 'online', 'busy', 'online', 'online', 'error', 'online', 'online', 'online', 'online', 'busy', 'online', 'online', 'online', 'online', 'online', 'busy', 'online', 'online', 'online', 'online', 'online'];
              return `<div class="swarm-agent ${statuses[i]}" style="animation: fadeInUp 0.3s ease-out ${0.35 + i * 0.02}s both;">
                ${['α','β','γ','δ','ε','ζ','η','θ','ι','κ','λ','μ','ν','ξ','ο','π','ρ','σ','τ','υ','φ','χ','ψ','ω'][i]}
                <div class="pulse-ring" style="border-color: ${statuses[i] === 'online' ? '#34d399' : statuses[i] === 'busy' ? '#fbbf24' : '#fb7185'};"></div>
              </div>`;
            }).join('')}
          </div>
        </div>

        <!-- Live Metrics -->
        <div class="glass" style="border-radius: 16px; padding: 20px; animation: fadeInUp 0.5s ease-out 0.35s both;">
          <div class="flex items-center gap-2 mb-4">
            <h3 style="font-size: 13px; font-weight: 600; color: #e2e8f0;">Live Metrics</h3>
            <div class="animate-pulse" style="width: 6px; height: 6px; border-radius: 50%; background: #34d399;"></div>
          </div>
          <div class="grid-2" style="gap: 12px;">
            ${[
              { label: 'Throughput', value: '142', unit: 'tasks/min', color: '#60a5fa' },
              { label: 'Avg Response', value: '1.2s', unit: 'latency', color: '#fbbf24' },
              { label: 'Success Rate', value: '98.7%', unit: 'last 1000', color: '#34d399' },
              { label: 'Queue Depth', value: '23', unit: 'pending', color: '#a78bfa' },
            ].map(m => `
              <div style="padding: 14px; border-radius: 12px; background: rgba(30,41,59,0.4); border: 1px solid rgba(148,163,184,0.06);">
                <div style="font-size: 10px; color: #64748b; font-weight: 500;">${m.label}</div>
                <div style="font-size: 22px; font-weight: 800; font-family: 'JetBrains Mono', monospace; color: ${m.color}; margin: 4px 0;">${m.value}</div>
                <div style="font-size: 10px; color: #475569;">${m.unit}</div>
              </div>
            `).join('')}
          </div>
        </div>
      </div>

      <!-- Footer -->
      <div style="display: flex; justify-content: space-between; padding: 16px 0; border-top: 1px solid rgba(148,163,184,0.06); font-size: 10px; color: #475569;">
        <span>MIMO v2.6.0 — 47 agents active</span>
        <span>Built with ⚡ for agent orchestration</span>
      </div>
    </main>
  </div>
</body>
</html>`;
}
