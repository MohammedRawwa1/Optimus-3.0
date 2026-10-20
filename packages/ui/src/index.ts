/**
 * @optimus/ui — MIMO 2.6 UI Dashboard Package
 *
 * Shared React components, hooks, and styles for the MIMO web dashboard.
 * Provides agent monitoring, chat interface, metrics visualization,
 * and system management components with framer-motion animations.
 */

// ─── Layout ─────────────────────────────────────────────────────────────────
export { Sidebar } from './components/Sidebar.js';
export type { NavItem } from './components/Sidebar.js';
export { PageTransition } from './components/PageTransition.js';
export { Footer, MicroFooter } from './components/Footer.js';
export { AlertsBar, useLiveAlerts, alertsFromStatus } from './components/AlertsBar.js';
export type { AlertItem } from './components/AlertsBar.js';
export { ChatFooterBar } from './components/ChatFooterBar.js';
export { HeaderBadge, LiveDot } from './components/HeaderBadge.js';

// ─── Agent Components ──────────────────────────────────────────────────────
export { AgentTable, DEFAULT_AGENTS } from './components/AgentTable.js';
export type { AgentRow } from './components/AgentTable.js';
export { AgentCreatePanel } from './components/AgentCreatePanel.js';
export { SystemHealthCard, useSystemHealthLive } from './components/SystemHealthCard.js';
export type { HealthMetric } from './components/SystemHealthCard.js';
export { ModelSelector, DEFAULT_MODELS } from './components/ModelSelector.js';
export type { ModelOption } from './components/ModelSelector.js';

// ─── Task / Workflow ───────────────────────────────────────────────────────
export { TaskTimeline, DEFAULT_TASKS } from './components/TaskTimeline.js';
export type { TaskEvent } from './components/TaskTimeline.js';
export { ChatMessage, ChatInput } from './components/ChatMessage.js';
export type { ChatMessageProps } from './components/ChatMessage.js';

// ─── Metrics ───────────────────────────────────────────────────────────────
export { KpiCard } from './components/KpiCard.js';
export type { KpiCardProps } from './components/KpiCard.js';
export { MetricChart, generateHourlyLabels, generateRandomData } from './components/MetricChart.js';
export type { MetricDataPoint } from './components/MetricChart.js';
export { CostBreakdown, DEFAULT_COST_BY_MODEL, DEFAULT_COST_BY_AGENT } from './components/CostBreakdown.js';
export type { CostItem } from './components/CostBreakdown.js';
export { LiveMetrics, LiveMetricsGrid } from './components/LiveMetrics.js';
export { useSystemStatus } from './components/useSystemStatus.js';
export type { SystemStatus } from './components/useSystemStatus.js';

// ─── Utilities ─────────────────────────────────────────────────────────────
export { SearchBar } from './components/SearchBar.js';
export { AlertBadge, AlertList } from './components/AlertBadge.js';
export type { AlertItem as AlertItemType, AlertSeverity } from './components/AlertBadge.js';
export { MemorySearch, DEMO_MEMORIES } from './components/MemorySearch.js';
export type { MemoryEntry } from './components/MemorySearch.js';
export { SettingsPanel, DEFAULT_SETTINGS_GROUPS } from './components/SettingsPanel.js';
export type { SettingGroup, SettingRow } from './components/SettingsPanel.js';
export { ConfirmModal } from './components/ConfirmModal.js';
export { ToastProvider, useToast } from './components/ToastProvider.js';
export type { Toast, ToastType, ToastOptions } from './components/ToastProvider.js';

// ─── API Key Utilities ────────────────────────────────────────────────────
export {
  PROVIDERS,
  loadApiKeys,
  saveApiKeys,
  hasApiKeysConfigured,
  countConfiguredProviders,
  getEnvConfiguredProviders,
  loadAllProviderKeys,
} from './components/ApiKeyUtils.js';
export type { ProviderInfo } from './components/ApiKeyUtils.js';

// ─── Free-Tier Chat ───────────────────────────────────────────────────────
export {
  FREE_TIER_MODELS,
  getAvailableFreeModels,
  getDefaultFreeModel,
  getChatCompletion,
  getChatCompletionStream,
  initOllamaDetection,
  ollamaAvailable,
  ollamaModels,
} from './components/FreeTierChat.js';
export type {
  FreeModelInfo,
  ChatCompletionOptions,
  ChatCompletionResult,
  StreamChunk,
  StreamResult,
} from './components/FreeTierChat.js';

// ─── Provider Status ────────────────────────────────────────────────────
export { ProviderStatusBar } from './components/ProviderStatusBar.js';

// Server-rendered dashboard (for non-React environments)
export { renderDashboard } from './legacy-dashboard.js';
