import { useEffect, useRef } from 'react';

interface UseRealtimeEventsOptions {
  onMessageReceived: (conversationId: string) => void;
  onMessageSent: (messageId: string, status: 'sent' | 'failed') => void;
  selectedIdRef: React.MutableRefObject<string | null>;
}

export function useRealtimeEvents({
  onMessageReceived,
  onMessageSent,
  selectedIdRef,
}: UseRealtimeEventsOptions) {
  useEffect(() => {
    let es: EventSource | null = null;
    let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
    let reconnectAttempts = 0;
    const maxReconnectAttempts = 10;
    let isUnmounted = false;

    const connect = () => {
      if (isUnmounted) return;
      
      es = new EventSource('/api/realtime/stream');

      es.onopen = () => {
        reconnectAttempts = 0;
      };

      es.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data) as { type?: string; payload?: unknown };
          const type = data?.type;
          const payload = data?.payload as Record<string, unknown> | undefined;

          if (type === 'message.sent') {
            const messageId = payload?.messageId as string | undefined;
            const status = payload?.status as 'sent' | 'failed' | undefined;
            if (messageId && status) {
              onMessageSent(messageId, status);
            }
          }

          if (type === 'message.received' || type === 'message.created' || type === 'message.sent') {
            const convId = payload?.conversationId as string | undefined;
            if (convId) {
              onMessageReceived(convId);
            }
          }
        } catch (err) {
          console.warn('[useRealtimeEvents] SSE parsing xatosi:', err);
        }
      };

      es.onerror = () => {
        es?.close();
        if (isUnmounted) return;
        
        reconnectAttempts++;
        if (reconnectAttempts <= maxReconnectAttempts) {
          const delay = Math.min(5000 * Math.pow(1.5, reconnectAttempts - 1), 30000);
          reconnectTimeout = setTimeout(connect, delay);
        }
      };
    };

    connect();

    return () => {
      isUnmounted = true;
      es?.close();
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
    };
  }, [onMessageReceived, onMessageSent]);
}
