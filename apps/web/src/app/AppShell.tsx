'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { motion } from 'framer-motion';
import { AuthProvider, useAuth } from '../lib/auth-context';
import { ClientSidebar } from './ClientSidebar';
import { PageTransitionWrapper } from './PageTransitionWrapper';

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <ShellInner>{children}</ShellInner>
    </AuthProvider>
  );
}

function ShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { isAuthenticated, isLoaded } = useAuth();
  // Persist sidebar collapsed state across sessions
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('mimo_sidebar_collapsed');
      return stored === 'true';
    }
    return false;
  });
  const isInitialRender = useRef(true);

  // Sync to localStorage on change (skip initial render to avoid overwriting)
  useEffect(() => {
    if (isInitialRender.current) {
      isInitialRender.current = false;
      return;
    }
    localStorage.setItem('mimo_sidebar_collapsed', String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed(prev => !prev);
  }, []);

  // Keyboard shortcut: Cmd+B / Ctrl+B to toggle sidebar
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'b') {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [toggleSidebar]);

  const isLoginPage = pathname === '/login';

  // On login page or while loading, just render children
  if (isLoginPage || !isLoaded) {
    return <>{children}</>;
  }

  // Not authenticated — AuthProvider effect will redirect to /login
  if (!isAuthenticated) {
    return <>{children}</>;
  }

  return (
    <div className="flex h-dvh overflow-hidden">
      <div
        className="transition-all duration-300 ease-out flex-shrink-0"
        style={{ width: sidebarCollapsed ? 64 : 256 }}
      >
        <ClientSidebar
          collapsed={sidebarCollapsed}
          onToggleCollapse={toggleSidebar}
        />
      </div>
      <main className="flex-1 overflow-y-auto overflow-x-hidden bg-[#0f172a]">
        <div className="min-h-full flex flex-col">
          <motion.div
            layout
            animate={{
              opacity: sidebarCollapsed ? 1 : 0.97,
              scale: sidebarCollapsed ? 1 : 0.995,
            }}
            transition={{ duration: 0.3, ease: [0.25, 0.1, 0.25, 1] }}
            className="flex-1 p-4 sm:p-5 lg:p-6 max-w-[1440px] mx-auto w-full"
          >
            <PageTransitionWrapper>
              {children}
            </PageTransitionWrapper>
          </motion.div>
        </div>
      </main>
    </div>
  );
}
