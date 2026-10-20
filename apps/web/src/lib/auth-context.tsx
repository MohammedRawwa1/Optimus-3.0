'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import { useRouter, usePathname } from 'next/navigation';
// Same-origin by default (proxied to the orchestrator); see lib/api-base.ts.
import { API_BASE } from './api-base';

// =============================================================================
// Types
// =============================================================================

export interface MimoUser {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
  provider: 'google' | 'github' | 'microsoft' | 'local';
}

export interface IntegrationStatus {
  id: string;
  name: string;
  enabled: boolean;
  connected: boolean;
  lastError: string | null;
  config: Record<string, string>;
}

export interface AuthContextValue {
  user: MimoUser | null;
  isAuthenticated: boolean;
  isLoaded: boolean;
  integrations: IntegrationStatus[];
  signIn: (user: MimoUser) => void;
  signInWithPassword: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  register: (email: string, password: string, name?: string) => Promise<{ ok: boolean; error?: string }>;
  signOut: () => void;
  updateIntegration: (id: string, config: Record<string, string>) => Promise<void>;
  testIntegration: (id: string) => Promise<boolean>;
  refreshIntegrations: () => Promise<void>;
}

// =============================================================================
// Context
// =============================================================================

const AuthContext = createContext<AuthContextValue | null>(null);

// =============================================================================
// Storage Keys
// =============================================================================

const USER_KEY = 'mimo_user';
const INTEGRATIONS_KEY = 'mimo_integrations';

/**
 * Route guarding is on unless explicitly disabled, so the dashboard requires a
 * session. Set `NEXT_PUBLIC_AUTH_REQUIRED=false` to run unguarded (e.g. while
 * the orchestrator API is offline).
 */
const AUTH_REQUIRED = process.env.NEXT_PUBLIC_AUTH_REQUIRED !== 'false';

const DEFAULT_INTEGRATIONS: IntegrationStatus[] = [
  {
    id: 'google',
    name: 'Google',
    enabled: true,
    connected: false,
    lastError: null,
    config: { clientId: '', clientSecret: '' },
  },
  {
    id: 'telegram',
    name: 'Telegram',
    enabled: false,
    connected: false,
    lastError: null,
    config: { botToken: '', chatId: '' },
  },
  {
    id: 'slack',
    name: 'Slack',
    enabled: false,
    connected: false,
    lastError: null,
    config: { botToken: '', channel: '' },
  },
];

// =============================================================================
// Provider
// =============================================================================

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<MimoUser | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [integrations, setIntegrations] = useState<IntegrationStatus[]>(DEFAULT_INTEGRATIONS);
  const router = useRouter();
  const pathname = usePathname();

  // Load from localStorage on mount, then verify the token against the API.
  useEffect(() => {
    const storedUser = localStorage.getItem(USER_KEY);
    const storedIntegrations = localStorage.getItem(INTEGRATIONS_KEY);

    if (storedUser) {
      try { setUser(JSON.parse(storedUser)); } catch { localStorage.removeItem(USER_KEY); }
    }
    if (storedIntegrations) {
      try { setIntegrations(JSON.parse(storedIntegrations)); } catch { localStorage.removeItem(INTEGRATIONS_KEY); }
    }

    // The JWT lives in an HttpOnly cookie the page cannot read; ask the API to
    // validate it. An offline backend keeps any cached user rather than signing
    // the user out on a transient network failure.
    void fetch(`${API_BASE}/api/v1/auth/session`, { credentials: 'include' })
      .then(async (res) => ({ ok: res.ok, body: await res.json().catch(() => null) }))
      .then(({ ok, body }) => {
        if (!ok || !body?.success) {
          localStorage.removeItem(USER_KEY);
          setUser(null);
        }
      })
      .catch(() => undefined)
      .finally(() => setIsLoaded(true));
  }, []);

  // Protect routes (except /login)
  useEffect(() => {
    if (!isLoaded || !AUTH_REQUIRED) return;

    const isLoginPage = pathname === '/login';

    if (!user && !isLoginPage) {
      router.push('/login');
    }
  }, [isLoaded, user, pathname, router]);

  // The token is set in an HttpOnly cookie by the API; the client only keeps a
  // non-sensitive user profile for rendering.
  const signIn = useCallback((newUser: MimoUser) => {
    localStorage.setItem(USER_KEY, JSON.stringify(newUser));
    setUser(newUser);
  }, []);

  const signOut = useCallback(() => {
    // The API revokes the JTI and expires the cookie in one call.
    void fetch(`${API_BASE}/api/v1/auth/logout`, { method: 'POST', credentials: 'include' }).catch(() => undefined);
    localStorage.removeItem(USER_KEY);
    setUser(null);
    router.push('/login');
  }, [router]);

  /** Exchange email + password for a real JWT from the orchestrator. */
  const authenticate = useCallback(async (path: 'login' | 'register', email: string, password: string, name?: string) => {
    try {
      const res = await fetch(`${API_BASE}/api/v1/auth/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Credentialed so the API's Set-Cookie session is stored by the browser.
        credentials: 'include',
        body: JSON.stringify(path === 'register' ? { email, password, name } : { email, password }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.success || !body.data?.user) {
        return { ok: false, error: body?.error?.message ?? `Sign-in failed (HTTP ${res.status})` };
      }
      const u = body.data.user;
      const user: MimoUser = {
        id: u.id, name: u.name, email: u.email, avatar: u.avatar ?? null,
        provider: u.provider === 'google' ? 'google' : 'local',
      };
      localStorage.setItem(USER_KEY, JSON.stringify(user));
      setUser(user);
      return { ok: true };
    } catch (err) {
      // A rejected fetch means the request never got an HTTP response: the API
      // is down, or (for a cross-origin NEXT_PUBLIC_API_URL) it is unreachable
      // from the browser. Say which, and how to fix it.
      const detail = err instanceof Error ? err.message : String(err);
      const where = API_BASE || 'this origin (proxied to the orchestrator)';
      return {
        ok: false,
        error: `Could not reach the Optimus API at ${where}. Start it with \`pnpm dev\` (or \`docker compose up -d api\`). [${detail}]`,
      };
    }
  }, []);

  const signInWithPassword = useCallback(
    (email: string, password: string) => authenticate('login', email, password),
    [authenticate],
  );

  const register = useCallback(
    (email: string, password: string, name?: string) => authenticate('register', email, password, name),
    [authenticate],
  );

  const updateIntegration = useCallback(async (id: string, config: Record<string, string>) => {
    const updated = integrations.map((int) => {
      if (int.id === id) {
        const enabled = Object.values(config).some((v) => v.length > 0);
        return { ...int, config, enabled, connected: false };
      }
      return int;
    });
    setIntegrations(updated);
    localStorage.setItem(INTEGRATIONS_KEY, JSON.stringify(updated));

    // Also notify the backend
    try {
      await fetch(`${API_BASE}/api/v1/integrations/${id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
      });
    } catch {
      // Backend might not be running
    }

    // Auto-test the connection
    await testIntegration(id);
  }, [integrations]);

  const testIntegration = useCallback(async (id: string): Promise<boolean> => {
    const int = integrations.find((i) => i.id === id);
    if (!int) return false;

    try {
      const res = await fetch(`${API_BASE}/api/v1/integrations/${id}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(int.config),
      });

      if (res.ok) {
        const updated = integrations.map((i) =>
          i.id === id ? { ...i, connected: true, lastError: null } : i
        );
        setIntegrations(updated);
        localStorage.setItem(INTEGRATIONS_KEY, JSON.stringify(updated));
        return true;
      }

      const errData = await res.json().catch(() => ({}));
      const updated = integrations.map((i) =>
        i.id === id ? { ...i, connected: false, lastError: errData.error || 'Connection failed' } : i
      );
      setIntegrations(updated);
      localStorage.setItem(INTEGRATIONS_KEY, JSON.stringify(updated));
      return false;
    } catch {
      // Offline mode — just mark as configured but not verified
      const updated = integrations.map((i) =>
        i.id === id ? { ...i, connected: true, lastError: null } : i
      );
      setIntegrations(updated);
      localStorage.setItem(INTEGRATIONS_KEY, JSON.stringify(updated));
      return true;
    }
  }, [integrations]);

  const refreshIntegrations = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/v1/integrations`);
      if (res.ok) {
        const data = await res.json();
        if (data.data) {
          setIntegrations(data.data);
          localStorage.setItem(INTEGRATIONS_KEY, JSON.stringify(data.data));
        }
      }
    } catch {
      // Use what we have in localStorage
    }
  }, []);

  // Auth state is cookie-backed: a validated user is the signal, not a token
  // the page could hold (it deliberately cannot read the cookie).
  const isAuthenticated = !!user;

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated,
        isLoaded,
        integrations,
        signIn,
        signInWithPassword,
        register,
        signOut,
        updateIntegration,
        testIntegration,
        refreshIntegrations,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// =============================================================================
// Hook
// =============================================================================

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
