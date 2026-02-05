import { usePusher } from '@/lib/client/use-pusher';
import type { UserStatusEvent, ConversationUpdatedEvent } from '@/lib/types/pusher';

interface RealtimeEventPayload {
  messageId?: string;
  messageIds?: string[];
  status?: 'sent' | 'read' | 'failed';
  conversationId?: string;
}

interface RealtimeEventData {
  type?: string;
  payload?: RealtimeEventPayload;
  messageId?: string;
  messageIds?: string[];
  status?: 'sent' | 'read' | 'failed';
  conversationId?: string;
}

interface UseRealtimeEventsOptions {
  onMessageReceived: (conversationId: string) => void;
  onMessageSent: (messageId: string, status: 'sent' | 'read' | 'failed') => void;
  onUserStatus?: (data: UserStatusEvent) => void;
  selectedIdRef: React.MutableRefObject<string | null>;
  workspaceId: string | null;
}

export function useRealtimeEvents({
  onMessageReceived,
  onMessageSent,
  onUserStatus,
  selectedIdRef,
  workspaceId,
}: UseRealtimeEventsOptions) {
  const handleMessage = (data: RealtimeEventData) => {
    const type = data?.type;
    const payload = data?.payload || data;

    // Chiquvchi xabar yuborildi yoki o'qildi (read receipt)
    if (type === 'message.sent' || type === 'message.read' || data?.status) {
      const messageId = payload?.messageId || data?.messageId;
      const status = payload?.status || data?.status;
      if (messageId && status) {
        onMessageSent(messageId, status);
      }
      // message.read da bir nechta xabar yangilanishi mumkin – conversation ni yangilash
      const payloadMessageIds = (payload as RealtimeEventPayload | undefined)?.messageIds;
      if (type === 'message.read' && payloadMessageIds?.length) {
        const convId = (payload as RealtimeEventPayload)?.conversationId ?? data?.conversationId;
        if (convId) onMessageReceived(convId);
      }
    }

    const convId = payload?.conversationId || data?.conversationId;
    if (convId) {
      onMessageReceived(convId);
    }
  };

  const handleConversationUpdate = (event: ConversationUpdatedEvent) => {
    const convId = event.conversationId;
    if (convId) {
      // Suhbat yangilanganda (jumladan unreadCount = 0 bo'lganda) ro'yxatni yangilaymiz
      onMessageReceived(convId);
      // Global unread badge qayta hisoblanishi uchun signal beramiz
      if (typeof event.unreadCount === 'number') {
        window.dispatchEvent(new CustomEvent('inbox:unread-changed'));
      }
    }
  };

  usePusher({
    workspaceId,
    onMessage: handleMessage,
    onConversationUpdate: handleConversationUpdate,
    onUserStatus,
    enabled: !!workspaceId,
  });
}
