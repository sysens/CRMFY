import { useState, useCallback, useRef } from 'react';
import { toast } from 'sonner';
import type { Message, MessagesResponse } from '@/lib/types/inbox';

export function useInboxMessages() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const cacheRef = useRef<Record<string, Message[]>>({});

  const STORAGE_PREFIX = 'inbox:messages:';

  const saveCache = useCallback((convId: string, data: Message[]) => {
    cacheRef.current[convId] = data;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(`${STORAGE_PREFIX}${convId}`, JSON.stringify(data));
      } catch {
        // storage full yoki disabled bo'lishi mumkin – e'tiborsiz qoldiramiz
      }
    }
  }, []);

  const loadCache = useCallback((convId: string): Message[] | undefined => {
    const inMemory = cacheRef.current[convId];
    if (inMemory) return inMemory;

    if (typeof window === 'undefined') return undefined;
    try {
      const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${convId}`);
      if (!raw) return undefined;
      const parsed = JSON.parse(raw) as Message[];
      cacheRef.current[convId] = parsed;
      return parsed;
    } catch {
      return undefined;
    }
  }, []);

  const fetchMessages = useCallback(async (convId: string, opts?: { silent?: boolean; useCache?: boolean }) => {
    setActiveConvId(convId);

    const useCache = opts?.useCache ?? false;
    const cached = useCache ? loadCache(convId) : undefined;
    const hasCachedData = Boolean(useCache && cached);

    // Agar cache bor va undan foydalanish ruxsat etilgan bo'lsa – darhol ko'rsatamiz,
    // network so'rov qilmaymiz.
    if (hasCachedData && cached) {
      setMessages(cached);
      setMessagesLoading(false);
    }

    if (!opts?.silent && !hasCachedData) setMessagesLoading(true);
    try {
      const res = await fetch(`/api/inbox/conversations/${convId}/messages`);
      if (res.ok) {
        const data: MessagesResponse = await res.json();
        saveCache(convId, data.messages);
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
    setMessages(prev => {
      const next = [...prev, message];
      if (activeConvId) {
        saveCache(activeConvId, next);
      }
      return next;
    });
  }, [activeConvId, saveCache]);

  const updateMessage = useCallback((id: string, update: Partial<Message>) => {
    setMessages(prev => {
      const next = prev.map(m => (m.id === id ? { ...m, ...update } : m));
      if (activeConvId) {
        saveCache(activeConvId, next);
      }
      return next;
    });
  }, [activeConvId, saveCache]);

  const replaceMessage = useCallback((tempId: string, newMessage: Message) => {
    setMessages(prev => {
      const next = prev.map(m => (m.id === tempId ? newMessage : m));
      if (activeConvId) {
        saveCache(activeConvId, next);
      }
      return next;
    });
  }, [activeConvId, saveCache]);

  const clearMessages = useCallback(() => {
    setMessages([]);
    // Cache va localStorage ni o'chirmaymiz – reloaddan keyin ham saqlanib turadi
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
