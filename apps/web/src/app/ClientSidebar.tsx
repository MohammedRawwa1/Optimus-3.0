'use client';

import React from 'react';
import { Sidebar } from '@optimus/ui';

interface ClientSidebarProps {
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

export function ClientSidebar({ collapsed, onToggleCollapse }: ClientSidebarProps) {
  return (
    <Sidebar
      collapsed={collapsed}
      onToggleCollapse={onToggleCollapse}
      systemStatus="online"
    />
  );
}
