'use client';

import React, { useState, useCallback, useEffect, useRef } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { motion } from 'framer-motion';
import './globals.css';
import { Sidebar, ToastProvider, Footer, useSystemStatus } from '@optimus/ui';
import { AuthProvider } from '../lib/auth-context';
import { TopBar } from '../components/TopBar';

/** Width of the resting sidebar rail — mirrors RAIL_WIDTH in @optimus/ui. */
const RAIL_WIDTH = 68;

/** Route id -> path. Keys match the nav ids the Sidebar renders. */
const ROUTES: Record<string, string> = {
  dashboard: '/',
  chat: '/chat',
  agents: '/agents',
  tasks: '/tasks',
  jobs: '/jobs',
  swarm: '/swarm',
  skills: '/skills',
  workflows: '/workflows',
  memory: '/memory',
  sessions: '/sessions',
  metrics: '/metrics',
  cost: '/cost',
  system: '/system',
  settings: '/settings',
};

/** Which nav item is active for a given pathname (longest prefix wins). */
function activeIdFor(pathname: string): string {
  if (pathname === '/' || pathname === '') return 'dashboard';
  let best = 'dashboard';
  let bestLen = 0;
  for (const [id, path] of Object.entries(ROUTES)) {
    if (path !== '/' && (pathname === path || pathname.startsWith(`${path}/`)) && path.length > bestLen) {
      best = id;
      bestLen = path.length;
    }
  }
  return best;
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pinned, setPinned] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('mimo_sidebar_pinned') === 'true';
    }
    return false;
  });
  const isInitialRender = useRef(true);

  // One status poll for the whole shell (TopBar + Footer share it).
  const { status, loading } = useSystemStatus(8000);

  useEffect(() => {
    if (isInitialRender.current) {
      isInitialRender.current = false;
      return;
    }
    localStorage.setItem('mimo_sidebar_pinned', String(pinned));
  }, [pinned]);

  const togglePinned = useCallback(() => setPinned((prev) => !prev), []);

  // Cmd/Ctrl+B pins the panel open (it opens on hover regardless).
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        togglePinned();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [togglePinned]);

  const handleNavigate = useCallback((id: string) => {
    const path = ROUTES[id];
    if (path) router.push(path);
  }, [router]);

  const activePage = activeIdFor(pathname);
  const agentCount = status.swarm?.agents?.online;

  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <title>Optimus 3.0 — Agent Operations Dashboard</title>
        <meta name="description" content="Multi-Agent Orchestration Platform" />
        <link rel="icon" href="/mimo-logo.svg" />
      </head>
      <body className="overflow-hidden">
        <ToastProvider>
          <AuthProvider>
            <div className="flex h-screen bg-[#0f172a]">
              {/* Rail: a constant-width flex child so the sidebar can expand
                  over the content instead of reflowing the whole page. */}
              <div className="relative shrink-0" style={{ width: RAIL_WIDTH }}>
                <Sidebar
                  activeItem={activePage}
                  onNavigate={handleNavigate}
                  collapsed={!pinned}
                  systemStatus={loading ? 'degraded' : status.online ? 'online' : 'offline'}
                />
              </div>

              <div className="flex min-w-0 flex-1 flex-col">
                <TopBar status={status} loading={loading} />

                <main className="flex-1 overflow-y-auto">
                  <motion.div
                    key={pathname}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.25, ease: [0.25, 0.1, 0.25, 1] }}
                    className="mx-auto w-full max-w-[1500px] p-5 sm:p-6"
                  >
                    {children}
                  </motion.div>
                </main>

                <Footer
                  version="3.0.0"
                  agentCount={typeof agentCount === 'number' ? agentCount : undefined}
                />
              </div>
            </div>
          </AuthProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
