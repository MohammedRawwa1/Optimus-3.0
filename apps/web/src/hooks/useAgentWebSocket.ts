'use client';

import { useEffect, useRef, useCallback } from 'react';

// Derive WebSocket URL from the API base URL
// HTTP:  http://localhost:3100
// WS:    ws://localhost:3101/ws/mcp
function getWsUrl(): string {
  if (typeof window === 'undefined') return '';
  const envUrl = (window as any).__NEXT_DATA__?.env?.NEXT_PUBLIC_MCP_WS_URL;
  if (envUrl) return envUrl;
  return 'ws://localhost:3101/ws/mcp';
}

export interface AgentWsEvent {
  type: 'event';
  channel: string;
  payload: {
    type: 'agent:status' | 'agent:task' | 'agent:error' | 'swarm:progress' | 'swarm:phase' | 'task:progress' | 'system:metric';
    channel: string;
    timestamp: number;
    data: Record<string, unknown>;
  };
}

/**
 * useAgentWebSocket — connects to the MCP WebSocket transport at
 * ws://localhost:3101/ws/mcp and calls onAgentEvent whenever an
 * agent-related event (status change, spawn, task update) arrives.
 *
 * Reconnection is automatic with exponential backoff (1s → 30s max).
 */
export function useAgentWebSocket(onAgentEvent: () => void): { connected: boolean } {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reconnectAttempt = useRef(0);
  const mountedRef = useRef(true);
  const onEventRef = useRef(onAgentEvent);
  onEventRef.current = onAgentEvent;

  const connect = useCallback(() => {
    const url = getWsUrl();
    if (!url || !mountedRef.current) return;

    // Clean up any existing connection
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }

    try {
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!mountedRef.current) { ws.close(); return; }
        reconnectAttempt.current = 0;

        // Subscribe to all agent event channels
        ws.send(JSON.stringify({
          type: 'subscribe',
          channels: ['*'],
        }));
      };

      ws.onmessage = (event: MessageEvent) => {
        if (!mountedRef.current) return;
        try {
          const msg = JSON.parse(event.data as string) as AgentWsEvent;

          // Only react to agent-relevant events, not metrics
          if (msg.type === 'event') {
            const payloadType = msg.payload?.type;
            if (
              payloadType === 'agent:status' ||
              payloadType === 'agent:task' ||
              payloadType === 'agent:error'
            ) {
              onEventRef.current();
            }
          }
        } catch {
          // Ignore malformed messages
        }
      };

      ws.onclose = () => {
        wsRef.current = null;
        // Reconnect with exponential backoff (1s → 30s max)
        if (mountedRef.current) {
          const delay = Math.min(1000 * Math.pow(2, reconnectAttempt.current), 30000);
          reconnectAttempt.current++;
          reconnectTimer.current = setTimeout(connect, delay);
        }
      };

      ws.onerror = () => {
        // Error will trigger onclose which handles reconnection
      };
    } catch {
      // Connection failed — retry
      const delay = Math.min(1000 * Math.pow(2, reconnectAttempt.current), 30000);
      reconnectAttempt.current++;
      reconnectTimer.current = setTimeout(connect, delay);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    connect();

    return () => {
      mountedRef.current = false;
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [connect]);

  const connected = wsRef.current?.readyState === WebSocket.OPEN;

  return { connected };
}

export default useAgentWebSocket;
