import { useState, useCallback, useRef, useEffect } from 'react';
import { toast } from 'sonner';
import type { Conversation, ConversationsResponse } from '@/lib/types/inbox';

interface UseInboxConversationsOptions {
  unreadOnly: boolean;
}

export function useInboxConversations({ unreadOnly }: UseInboxConversationsOptions) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchConversations = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoading(true);
    try {
      const params = new URLSearchParams();
      if (unreadOnly) params.set('unreadOnly', 'true');
      const res = await fetch(`/api/inbox/conversations?${params}`);
      if (res.ok) {
        const data: ConversationsResponse = await res.json();
        setConversations(data.conversations);
      } else if (!opts?.silent) {
        toast.error('Chatlarni yuklashda xatolik');
      }
    } catch (err) {
      console.warn('[InboxPage] Chatlarni yuklashda xatolik:', err);
      if (!opts?.silent) toast.error('Chatlarni yuklashda xatolik');
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, [unreadOnly]);

  useEffect(() => {
    fetchConversations();
  }, [fetchConversations]);

  const updateConversation = useCallback((id: string, update: Partial<Conversation>) => {
    setConversations(prev => prev.map(c => c.id === id ? { ...c, ...update } : c));
  }, []);

  const removeConversation = useCallback((id: string) => {
    setConversations(prev => prev.filter(c => c.id !== id));
  }, []);

  return {
    conversations,
    setConversations,
    loading,
    fetchConversations,
    updateConversation,
    removeConversation,
  };
}
