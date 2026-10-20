'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import { PageTransition } from '@optimus/ui';

export function PageTransitionWrapper({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return <PageTransition key={pathname}>{children}</PageTransition>;
}
