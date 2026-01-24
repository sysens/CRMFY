import { usePusher } from '@/lib/client/use-pusher';

interface RealtimeEventData {
  type?: string;
  payload?: {
    messageId?: string;
    status?: 'sent' | 'failed';
    conversationId?: string;
  };
  messageId?: string;
  status?: 'sent' | 'failed';
  conversationId?: string;
}

interface UseRealtimeEventsOptions {
  onMessageReceived: (conversationId: string) => void;
  onMessageSent: (messageId: string, status: 'sent' | 'failed') => void;
  selectedIdRef: React.MutableRefObject<string | null>;
  workspaceId: string | null;
}

export function useRealtimeEvents({
  onMessageReceived,
  onMessageSent,
  selectedIdRef,
  workspaceId,
}: UseRealtimeEventsOptions) {
  const handleMessage = (data: RealtimeEventData) => {
    const type = data?.type;
    const payload = data?.payload || data;

    if (type === 'message.sent' || data?.status) {
      const messageId = payload?.messageId || data?.messageId;
      const status = payload?.status || data?.status;
      if (messageId && status) {
        onMessageSent(messageId, status);
      }
    }

    const convId = payload?.conversationId || data?.conversationId;
    if (convId) {
      onMessageReceived(convId);
    }
  };

  usePusher({
    workspaceId,
    onMessage: handleMessage,
    enabled: !!workspaceId,
  });
}
