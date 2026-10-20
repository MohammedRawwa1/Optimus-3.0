// =============================================================================
// MIMO 2.6 — OpenClaw Bridge Types
// =============================================================================

// ============================================================================
// Channel Types — Maps to OpenClaw communication channels
// ============================================================================

export type OpenClawChannel =
  | 'whatsapp'
  | 'telegram'
  | 'discord'
  | 'slack'
  | 'signal'
  | 'imessage'
  | 'sms'
  | 'web'
  | 'api';

// ============================================================================
// Incoming Message from OpenClaw Gateway
// ============================================================================

export interface OpenClawIncomingMessage {
  /** Unique message ID from OpenClaw */
  id: string;
  /** Source channel */
  channel: OpenClawChannel;
  /** Channel-specific user/sender identifier */
  userId: string;
  /** Channel-specific conversation/group/thread identifier */
  conversationId: string;
  /** Message text content */
  text: string;
  /** Optional attachments (images, files, audio) */
  attachments?: OpenClawAttachment[];
  /** Channel-specific metadata */
  metadata?: Record<string, unknown>;
  /** ISO timestamp */
  timestamp: string;
}

export interface OpenClawAttachment {
  type: 'image' | 'file' | 'audio' | 'video';
  url: string;
  mimeType?: string;
  name?: string;
  sizeBytes?: number;
}

// ============================================================================
// Outgoing Message to OpenClaw Gateway
// ============================================================================

export interface OpenClawOutgoingMessage {
  /** Target channel */
  channel: OpenClawChannel;
  /** Target user/group identifier */
  targetId: string;
  /** Message content */
  text: string;
  /** Optional formatting */
  format?: 'plain' | 'markdown' | 'html';
  /** Optional attachments */
  attachments?: OpenClawAttachment[];
  /** Reply to original message ID */
  replyTo?: string;
  /** Optional metadata */
  metadata?: Record<string, unknown>;
}

// ============================================================================
// OpenClaw Configuration
// ============================================================================

export interface OpenClawBridgeConfig {
  /** OpenClaw Gateway base URL (default: http://localhost:7377) */
  gatewayUrl: string;
  /** API key for OpenClaw Gateway authentication */
  gatewayApiKey?: string;
  /** Whether to forward notifications to channels */
  enableNotifications: boolean;
  /** Channel → notification preferences */
  notificationRules: OpenClawNotificationRule[];
  /** Default model to use for chat responses */
  defaultModel: string;
  /** System prompt prefix for channel conversations */
  systemPrompt: string;
}

export interface OpenClawNotificationRule {
  /** Event types to subscribe to (can use wildcard patterns) */
  eventTypes: string[];
  /** Target channel */
  channel: OpenClawChannel;
  /** Target user or group ID */
  targetId: string;
  /** Optional filter function name */
  filter?: string;
  /** Format template for the notification message */
  format?: string;
}

// ============================================================================
// OpenClaw Health
// ============================================================================

export interface OpenClawBridgeHealth {
  connected: boolean;
  gatewayUrl: string;
  channels: Array<{
    name: OpenClawChannel;
    messagesReceived: number;
    messagesSent: number;
    lastError: string | null;
  }>;
  uptime: number;
  notificationsEnabled: boolean;
}

// ============================================================================
// Default Configuration
// ============================================================================

export const DEFAULT_OPENCLAW_CONFIG: OpenClawBridgeConfig = {
  gatewayUrl: process.env.OPENCLAW_GATEWAY_URL || 'http://localhost:7377',
  gatewayApiKey: process.env.OPENCLAW_API_KEY,
  enableNotifications: true,
  notificationRules: [
    {
      eventTypes: ['agent:status-changed'],
      channel: 'slack',
      targetId: '#agents',
      filter: 'error',
      format: '⚠️ Agent {agentId} status changed to {newStatus}',
    },
    {
      eventTypes: ['system:warn'],
      channel: 'slack',
      targetId: '#alerts',
      format: '⚠️ {message}',
    },
    {
      eventTypes: ['task:completed'],
      channel: 'telegram',
      targetId: 'admin',
      format: '✅ Task {taskId} completed in {executionTime}ms',
    },
  ],
  defaultModel: process.env.OPENCLAW_DEFAULT_MODEL || 'claude-sonnet-4-20250514',
  systemPrompt: 'You are MIMO 2.6, a multi-agent orchestration assistant accessible through messaging channels. You can dispatch agents, query metrics, manage tasks, and provide insights about the system. Be concise and action-oriented.',
};

// ============================================================================
// Channel Adapter Registration
// ============================================================================

export interface ChannelAdapterInfo {
  channel: OpenClawChannel;
  name: string;
  enabled: boolean;
  connected: boolean;
  lastError: string | null;
  messagesIn: number;
  messagesOut: number;
}
