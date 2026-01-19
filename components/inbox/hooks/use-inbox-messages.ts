import { useState, useCallback, useEffect } from 'react';
import { toast } from 'sonner';
import type { Message, MessagesResponse } from '@/lib/types/inbox';

export function useInboxMessages() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);

  const fetchMessages = useCallback(async (convId: string, opts?: { silent?: boolean }) => {
    if (!opts?.silent) setMessagesLoading(true);
    try {
      const res = await fetch(`/api/inbox/conversations/${convId}/messages`);
      if (res.ok) {
        const data: MessagesResponse = await res.json();
        setMessages(data.messages);
        return { success: true };
      } else if (!opts?.silent) {
        toast.error('Xabarlarni yuklashda xatolik');
      }
      return { success: false };
    } catch (err) {
      console.warn('[InboxPage] Xabarlarni yuklashda xatolik:', err);
      if (!opts?.silent) toast.error('Xabarlarni yuklashda xatolik');
      return { success: false };
    } finally {
      if (!opts?.silent) setMessagesLoading(false);
    }
  }, []);

  const addMessage = useCallback((message: Message) => {
    setMessages(prev => [...prev, message]);
  }, []);

  const updateMessage = useCallback((id: string, update: Partial<Message>) => {
    setMessages(prev => prev.map(m => m.id === id ? { ...m, ...update } : m));
  }, []);

  const replaceMessage = useCallback((tempId: string, newMessage: Message) => {
    setMessages(prev => prev.map(m => m.id === tempId ? newMessage : m));
  }, []);

  const clearMessages = useCallback(() => {
    setMessages([]);
  }, []);

  return {
    messages,
    messagesLoading,
    fetchMessages,
    addMessage,
    updateMessage,
    replaceMessage,
    clearMessages,
  };
}
