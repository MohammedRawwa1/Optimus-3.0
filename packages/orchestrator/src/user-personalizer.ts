/**
 * UserPersonalizer — User Preferences, Sessions & Personalization Hooks (Phase 5)
 *
 * Manages user profiles, session state, feature toggles, UI preferences,
 * and personalization hooks that feed into the orchestration pipeline.
 *
 * Features:
 * - User profiles with preferences (theme, language, notification, model)
 * - Session management with lifecycle hooks
 * - Feature toggles for gradual rollout
 * - Personalization hooks for pipeline customization
 * - Default preferences per user type
 *
 * Usage:
 *   const personalizer = new UserPersonalizer();
 *   personalizer.createProfile('user-1', { name: 'Alice', preferences: { theme: 'dark' } });
 *   const session = personalizer.createSession('user-1');
 *   const pipelineHooks = personalizer.getPipelineHooks('user-1');
 */

import {
  EventBus,
  globalEventBus,
  type Result,
  success,
  failure,
} from '@optimus/core';

// =============================================================================
// Types
// =============================================================================

export type Theme = 'light' | 'dark' | 'system' | 'high-contrast';
export type Language = 'en' | 'zh' | 'ja' | 'ko' | 'es' | 'fr' | 'de' | 'pt' | 'ru' | 'ar';
export type ModelPreference = 'speed' | 'quality' | 'balanced' | 'cost-efficient';
export type NotificationMode = 'all' | 'important' | 'silent';

export interface UserPreferences {
  /** UI theme */
  theme: Theme;
  /** Display language */
  language: Language;
  /** Preferred model mode */
  modelPreference: ModelPreference;
  /** Notification mode */
  notifications: NotificationMode;
  /** Font size scale (0.8 - 1.5) */
  fontSizeScale: number;
  /** Reduce motion */
  reducedMotion: boolean;
  /** Enable sound effects */
  soundEffects: boolean;
  /** High contrast mode */
  highContrast: boolean;
  /** Enable debug mode */
  debugMode: boolean;
  /** Custom model selection (overrides modelPreference) */
  preferredModel?: string;
  /** Custom instruction prefix added to system prompts */
  customInstructions: string;
  /** Conversation context window size */
  contextWindowSize: number;
  /** Maximum tokens per response */
  maxTokens: number;
  /** Temperature for generation */
  temperature: number;
  /** Custom key-value preferences */
  custom: Record<string, unknown>;
}

export interface UserProfile {
  /** Unique user ID */
  userId: string;
  /** Display name */
  name: string;
  /** Email (optional) */
  email?: string;
  /** Avatar URL (optional) */
  avatarUrl?: string;
  /** User type */
  role: 'admin' | 'developer' | 'analyst' | 'researcher' | 'writer' | 'viewer';
  /** User preferences */
  preferences: UserPreferences;
  /** Enabled feature flags */
  featureFlags: Set<string>;
  /** Assigned team/workspace */
  workspace?: string;
  /** Profile creation timestamp */
  createdAt: string;
  /** Last activity timestamp */
  lastActive: string;
  /** Profile metadata */
  metadata: Record<string, unknown>;
}

export interface UserSession {
  /** Session ID */
  sessionId: string;
  /** User ID */
  userId: string;
  /** Session start timestamp */
  startedAt: string;
  /** Last activity timestamp */
  lastActivity: string;
  /** Session expiry timestamp */
  expiresAt: string;
  /** Active conversation ID */
  activeConversationId?: string;
  /** Session metadata */
  metadata: Record<string, unknown>;
  /** Whether session is active */
  active: boolean;
}

export interface FeatureFlag {
  /** Feature name */
  name: string;
  /** Whether feature is enabled globally */
  enabled: boolean;
  /** User IDs with override access */
  allowedUserIds: string[];
  /** User IDs excluded from this feature */
  excludedUserIds: string[];
  /** Percentage of users to roll out to (0-100) */
  rolloutPercentage: number;
  /** Feature description */
  description: string;
}

export interface PipelineHooks {
  /** System prompt prefix added to agent instructions */
  systemPromptPrefix: string;
  /** Model preference routing */
  modelRouting: ModelPreference;
  /** Custom model override (if set) */
  preferredModel?: string;
  /** Temperature preference */
  temperature: number;
  /** Max tokens preference */
  maxTokens: number;
  /** Context window size */
  contextWindowSize: number;
  /** Features enabled for this user */
  enabledFeatures: string[];
  /** Custom instructions injected into prompts */
  customInstructions: string;
}

export interface PersonalizerConfig {
  /** Default user preferences (for new users) */
  defaultPreferences: UserPreferences;
  /** Session timeout in ms */
  sessionTimeoutMs: number;
  /** Max active sessions per user */
  maxSessionsPerUser: number;
  /** Auto-create profile on first session */
  autoCreateProfile: boolean;
  /** Emit progress events */
  emitEvents: boolean;
}

export interface PersonalizerStats {
  totalProfiles: number;
  totalSessions: number;
  activeSessions: number;
  expiredSessions: number;
  featureFlagsCount: number;
  enabledFeaturesCount: number;
}

// =============================================================================
// Default Preferences
// =============================================================================

const DEFAULT_PREFERENCES: UserPreferences = {
  theme: 'system',
  language: 'en',
  modelPreference: 'balanced',
  notifications: 'all',
  fontSizeScale: 1.0,
  reducedMotion: false,
  soundEffects: true,
  highContrast: false,
  debugMode: false,
  customInstructions: '',
  contextWindowSize: 8192,
  maxTokens: 4096,
  temperature: 0.7,
  custom: {},
};

// =============================================================================
// Default Feature Flags
// =============================================================================

const DEFAULT_FEATURE_FLAGS: FeatureFlag[] = [
  { name: '300-agent-swarm', enabled: true, allowedUserIds: [], excludedUserIds: [], rolloutPercentage: 100, description: 'Enable 300+ parallel agent execution' },
  { name: 'synthesis-pipeline', enabled: true, allowedUserIds: [], excludedUserIds: [], rolloutPercentage: 100, description: 'Enable result aggregation + fact-checking' },
  { name: 'quality-scoring', enabled: true, allowedUserIds: [], excludedUserIds: [], rolloutPercentage: 100, description: 'Enable 5-axis quality evaluation' },
  { name: 'output-assembly', enabled: true, allowedUserIds: [], excludedUserIds: [], rolloutPercentage: 100, description: 'Enable file-native output generation' },
  { name: 'godmode-skills', enabled: true, allowedUserIds: [], excludedUserIds: [], rolloutPercentage: 100, description: 'Enable GodMode engineering pipeline' },
  { name: 'ghost-browser', enabled: true, allowedUserIds: [], excludedUserIds: [], rolloutPercentage: 100, description: 'Enable Ghost Browser automation' },
  { name: 'skill-recommender', enabled: true, allowedUserIds: [], excludedUserIds: [], rolloutPercentage: 100, description: 'Enable skill recommendation engine' },
  { name: 'attachment-handler', enabled: true, allowedUserIds: [], excludedUserIds: [], rolloutPercentage: 100, description: 'Enable attachment link processing' },
  { name: 'microphone-input', enabled: false, allowedUserIds: [], excludedUserIds: [], rolloutPercentage: 10, description: 'Enable microphone/voice input' },
  { name: 'beta-planner', enabled: false, allowedUserIds: [], excludedUserIds: [], rolloutPercentage: 5, description: 'Enable experimental MetaPlanner v2' },
];

// =============================================================================
// Default Config
// =============================================================================

const DEFAULT_CONFIG: PersonalizerConfig = {
  defaultPreferences: DEFAULT_PREFERENCES,
  sessionTimeoutMs: 3600000, // 1 hour
  maxSessionsPerUser: 5,
  autoCreateProfile: true,
  emitEvents: true,
};

// =============================================================================
// UserPersonalizer
// =============================================================================

export class UserPersonalizer {
  private config: PersonalizerConfig;
  private profiles: Map<string, UserProfile> = new Map();
  private sessions: Map<string, UserSession> = new Map();
  private featureFlags: Map<string, FeatureFlag> = new Map();
  private userSessions: Map<string, Set<string>> = new Map(); // userId → sessionIds
  private profileChangeHooks: Array<(userId: string, oldPrefs: UserPreferences, newPrefs: UserPreferences) => void> = [];
  private stats: PersonalizerStats = {
    totalProfiles: 0,
    totalSessions: 0,
    activeSessions: 0,
    expiredSessions: 0,
    featureFlagsCount: 0,
    enabledFeaturesCount: 0,
  };

  constructor(config?: Partial<PersonalizerConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };

    // Register default feature flags
    for (const flag of DEFAULT_FEATURE_FLAGS) {
      this.featureFlags.set(flag.name, { ...flag });
    }
    this.stats.featureFlagsCount = this.featureFlags.size;
    this.stats.enabledFeaturesCount = Array.from(this.featureFlags.values())
      .filter(f => f.enabled).length;
  }

  // =============================================================================
  // Profile Management
  // =============================================================================

  /**
   * Create a new user profile
   */
  createProfile(
    userId: string,
    options?: {
      name?: string;
      email?: string;
      role?: UserProfile['role'];
      preferences?: Partial<UserPreferences>;
      featureFlags?: string[];
      workspace?: string;
      metadata?: Record<string, unknown>;
    }
  ): Result<UserProfile> {
    if (this.profiles.has(userId)) {
      return failure(new Error(`Profile already exists: ${userId}`));
    }

    const profile: UserProfile = {
      userId,
      name: options?.name || `User-${userId.slice(0, 8)}`,
      email: options?.email,
      role: options?.role || 'developer',
      preferences: { ...this.config.defaultPreferences, ...options?.preferences },
      featureFlags: new Set(options?.featureFlags || []),
      workspace: options?.workspace,
      createdAt: new Date().toISOString(),
      lastActive: new Date().toISOString(),
      metadata: options?.metadata || {},
    };

    this.profiles.set(userId, profile);
    this.userSessions.set(userId, new Set());
    this.stats.totalProfiles++;

    this.emitEvent('profile:created', {
      userId,
      role: profile.role,
      name: profile.name,
    }).catch(() => {});

    return success(profile);
  }

  /**
   * Get a user profile
   */
  getProfile(userId: string): UserProfile | undefined {
    return this.profiles.get(userId);
  }

  /**
   * Update user preferences
   */
  updatePreferences(userId: string, preferences: Partial<UserPreferences>): Result<UserProfile> {
    const profile = this.profiles.get(userId);
    if (!profile) {
      return failure(new Error(`Profile not found: ${userId}`));
    }

    const oldPrefs = { ...profile.preferences };
    profile.preferences = { ...profile.preferences, ...preferences };
    profile.lastActive = new Date().toISOString();

    // Notify hooks
    for (const hook of this.profileChangeHooks) {
      try {
        hook(userId, oldPrefs, profile.preferences);
      } catch {
        // Non-fatal
      }
    }

    this.emitEvent('preferences:updated', {
      userId,
      changes: Object.keys(preferences),
    }).catch(() => {});

    return success(profile);
  }

  /**
   * Register a profile change hook
   */
  onProfileChange(
    hook: (userId: string, oldPrefs: UserPreferences, newPrefs: UserPreferences) => void
  ): void {
    this.profileChangeHooks.push(hook);
  }

  /**
   * List all profiles
   */
  listProfiles(): UserProfile[] {
    return Array.from(this.profiles.values());
  }

  /**
   * Delete a user profile and all associated sessions
   */
  deleteProfile(userId: string): boolean {
    const profile = this.profiles.get(userId);
    if (!profile) return false;

    // End all sessions
    const sessionIds = this.userSessions.get(userId);
    if (sessionIds) {
      for (const sessionId of sessionIds) {
        const session = this.sessions.get(sessionId);
        if (session) {
          session.active = false;
          this.stats.activeSessions--;
          this.stats.expiredSessions++;
        }
      }
      this.userSessions.delete(userId);
    }

    this.profiles.delete(userId);
    this.stats.totalProfiles--;

    this.emitEvent('profile:deleted', { userId }).catch(() => {});
    return true;
  }

  // =============================================================================
  // Session Management
  // =============================================================================

  /**
   * Create a new session for a user
   */
  createSession(userId: string, metadata?: Record<string, unknown>): Result<UserSession> {
    let profile = this.profiles.get(userId);

    // Auto-create profile if configured
    if (!profile) {
      if (!this.config.autoCreateProfile) {
        return failure(new Error(`Profile not found: ${userId}`));
      }
      const createResult = this.createProfile(userId);
      if (!createResult.success) return createResult;
      profile = createResult.value;
    }

    // Check session limit
    const existingSessions = this.userSessions.get(userId);
    if (existingSessions && existingSessions.size >= this.config.maxSessionsPerUser) {
      // Expire the oldest session
      const oldest = Array.from(existingSessions)
        .map(id => this.sessions.get(id)!)
        .sort((a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime())[0];
      if (oldest) {
        oldest.active = false;
        existingSessions.delete(oldest.sessionId);
        this.stats.activeSessions--;
        this.stats.expiredSessions++;
      }
    }

    const sessionId = `session-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const now = new Date();

    const session: UserSession = {
      sessionId,
      userId,
      startedAt: now.toISOString(),
      lastActivity: now.toISOString(),
      expiresAt: new Date(now.getTime() + this.config.sessionTimeoutMs).toISOString(),
      active: true,
      metadata: metadata || {},
    };

    this.sessions.set(sessionId, session);
    if (!this.userSessions.has(userId)) {
      this.userSessions.set(userId, new Set());
    }
    this.userSessions.get(userId)!.add(sessionId);
    profile.lastActive = now.toISOString();

    this.stats.totalSessions++;
    this.stats.activeSessions++;

    this.emitEvent('session:created', {
      sessionId,
      userId,
      expiresAt: session.expiresAt,
    }).catch(() => {});

    return success(session);
  }

  /**
   * Get a session by ID
   */
  getSession(sessionId: string): UserSession | undefined {
    const session = this.sessions.get(sessionId);
    if (!session) return undefined;

    // Check expiration
    if (new Date(session.expiresAt) < new Date()) {
      session.active = false;
      this.stats.activeSessions--;
      this.stats.expiredSessions++;
      return session;
    }

    return session;
  }

  /**
   * Refresh a session (extend its TTL)
   */
  refreshSession(sessionId: string): Result<UserSession> {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return failure(new Error(`Session not found: ${sessionId}`));
    }

    const now = new Date();
    session.lastActivity = now.toISOString();
    session.expiresAt = new Date(now.getTime() + this.config.sessionTimeoutMs).toISOString();

    return success(session);
  }

  /**
   * End a session
   */
  endSession(sessionId: string): boolean {
    const session = this.sessions.get(sessionId);
    if (!session) return false;

    session.active = false;
    this.stats.activeSessions--;
    this.stats.expiredSessions++;

    const userSessions = this.userSessions.get(session.userId);
    if (userSessions) {
      userSessions.delete(sessionId);
    }

    this.emitEvent('session:ended', {
      sessionId,
      userId: session.userId,
      duration: Date.now() - new Date(session.startedAt).getTime(),
    }).catch(() => {});

    return true;
  }

  /**
   * Get all active sessions for a user
   */
  getUserSessions(userId: string): UserSession[] {
    const sessionIds = this.userSessions.get(userId);
    if (!sessionIds) return [];

    return Array.from(sessionIds)
      .map(id => this.sessions.get(id))
      .filter((s): s is UserSession => s !== undefined)
      .filter(s => s.active);
  }

  /**
   * Clean up expired sessions
   */
  pruneExpiredSessions(): number {
    let pruned = 0;
    for (const [id, session] of this.sessions) {
      if (session.active && new Date(session.expiresAt) < new Date()) {
        session.active = false;
        this.stats.activeSessions--;
        this.stats.expiredSessions++;
        const userSessions = this.userSessions.get(session.userId);
        if (userSessions) userSessions.delete(id);
        pruned++;
      }
    }
    return pruned;
  }

  // =============================================================================
  // Feature Flags
  // =============================================================================

  /**
   * Check if a feature is enabled for a specific user
   */
  isFeatureEnabled(userId: string, featureName: string): boolean {
    const flag = this.featureFlags.get(featureName);
    if (!flag) return false;

    // Check user-specific exclusion
    if (flag.excludedUserIds.includes(userId)) return false;

    // Check user-specific inclusion
    if (flag.allowedUserIds.includes(userId)) return true;

    // Check global toggle
    if (!flag.enabled) return false;

    // Check user's own feature flags
    const profile = this.profiles.get(userId);
    if (profile && profile.featureFlags.has(featureName)) {
      return true;
    }

    // Rollout percentage check (deterministic: based on userId hash)
    if (flag.rolloutPercentage < 100) {
      const hash = this.hashUserId(userId, featureName);
      if (hash > flag.rolloutPercentage) return false;
    }

    return true;
  }

  /**
   * Enable a feature for a user
   */
  enableFeature(userId: string, featureName: string): Result<void> {
    const profile = this.profiles.get(userId);
    if (!profile) {
      return failure(new Error(`Profile not found: ${userId}`));
    }

    profile.featureFlags.add(featureName);
    return success(undefined);
  }

  /**
   * Disable a feature for a user
   */
  disableFeature(userId: string, featureName: string): Result<void> {
    const profile = this.profiles.get(userId);
    if (!profile) {
      return failure(new Error(`Profile not found: ${userId}`));
    }

    profile.featureFlags.delete(featureName);
    return success(undefined);
  }

  /**
   * Get all feature flags (for display/admin)
   */
  getFeatureFlags(): FeatureFlag[] {
    return Array.from(this.featureFlags.values());
  }

  /**
   * Update a feature flag (admin)
   */
  updateFeatureFlag(name: string, update: Partial<FeatureFlag>): Result<FeatureFlag> {
    const flag = this.featureFlags.get(name);
    if (!flag) {
      return failure(new Error(`Feature flag not found: ${name}`));
    }

    const oldEnabled = flag.enabled;
    Object.assign(flag, update);

    if (oldEnabled !== flag.enabled) {
      this.stats.enabledFeaturesCount += flag.enabled ? 1 : -1;
    }

    return success(flag);
  }

  /**
   * Register a new feature flag
   */
  registerFeatureFlag(flag: FeatureFlag): void {
    this.featureFlags.set(flag.name, flag);
    this.stats.featureFlagsCount = this.featureFlags.size;
    if (flag.enabled) this.stats.enabledFeaturesCount++;
  }

  // =============================================================================
  // Pipeline Hooks
  // =============================================================================

  /**
   * Get the pipeline hooks for a user — these are injected into the MetaPlanner
   * and provider execution pipelines to personalize the agent behavior.
   */
  getPipelineHooks(userId: string): PipelineHooks {
    const profile = this.profiles.get(userId);
    if (!profile) {
      return this.getDefaultHooks();
    }

    const enabledFeatures = Array.from(this.featureFlags.values())
      .filter(f => this.isFeatureEnabled(userId, f.name))
      .map(f => f.name);

    return {
      systemPromptPrefix: `User: ${profile.name} (${profile.role})\nPreferences: ${profile.preferences.modelPreference} mode, ${profile.preferences.language} language\n`,
      modelRouting: profile.preferences.modelPreference,
      preferredModel: profile.preferences.preferredModel,
      temperature: profile.preferences.temperature,
      maxTokens: profile.preferences.maxTokens,
      contextWindowSize: profile.preferences.contextWindowSize,
      enabledFeatures,
      customInstructions: profile.preferences.customInstructions,
    };
  }

  /**
   * Update configuration at runtime
   */
  updateConfig(update: Partial<PersonalizerConfig>): void {
    this.config = { ...this.config, ...update };
  }

  /**
   * Get current configuration
   */
  getConfig(): PersonalizerConfig {
    return { ...this.config };
  }

  /**
   * Get personalizer statistics
   */
  getStats(): PersonalizerStats {
    return { ...this.stats };
  }

  /**
   * Reset all data
   */
  reset(): void {
    this.profiles.clear();
    this.sessions.clear();
    this.featureFlags.clear();
    this.userSessions.clear();
    this.profileChangeHooks = [];
    this.stats = {
      totalProfiles: 0,
      totalSessions: 0,
      activeSessions: 0,
      expiredSessions: 0,
      featureFlagsCount: 0,
      enabledFeaturesCount: 0,
    };

    // Re-register default flags
    for (const flag of DEFAULT_FEATURE_FLAGS) {
      this.featureFlags.set(flag.name, { ...flag });
    }
    this.stats.featureFlagsCount = this.featureFlags.size;
    this.stats.enabledFeaturesCount = Array.from(this.featureFlags.values())
      .filter(f => f.enabled).length;
  }

  // =============================================================================
  // Private
  // =============================================================================

  private getDefaultHooks(): PipelineHooks {
    return {
      systemPromptPrefix: '',
      modelRouting: 'balanced',
      temperature: 0.7,
      maxTokens: 4096,
      contextWindowSize: 8192,
      enabledFeatures: [],
      customInstructions: '',
    };
  }

  /**
   * Deterministic hash for rollout percentage calculation
   */
  private hashUserId(userId: string, featureName: string): number {
    const str = `${userId}:${featureName}`;
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash |= 0;
    }
    return Math.abs(hash) % 100;
  }

  private async emitEvent(type: string, data: Record<string, unknown>): Promise<void> {
    if (!this.config.emitEvents) return;
    try {
      await globalEventBus.emit(
        EventBus.createEvent(type as any, 'user-personalizer', data)
      );
    } catch {
      // Best-effort
    }
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createUserPersonalizer(config?: Partial<PersonalizerConfig>): UserPersonalizer {
  return new UserPersonalizer(config);
}
