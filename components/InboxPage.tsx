'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { mutate as globalMutate } from 'swr';
import { TooltipProvider } from '@/components/ui/tooltip';
import { toast } from 'sonner';
import type { Message, Conversation } from '@/lib/types/inbox';
import type { UserStatusEvent } from '@/lib/types/pusher';

const INBOX_UNREAD_KEY = '/api/inbox/unread-count';
import { LinkModal, CreateLeadModal, ConversationsSidebar, ChatArea } from '@/components/inbox';
import {
  useInboxConversations,
  useInboxMessages,
  useInboxTemplates,
  useRealtimeEvents,
} from '@/components/inbox/hooks';

/**
 * InboxPage - Xabarlar sahifasi
 * 
 * Bu komponent quyidagi vazifalarni bajaradi:
 * - Suhbatlar ro'yxatini ko'rsatish (ConversationsSidebar)
 * - Tanlangan suhbatning xabarlarini ko'rsatish (ChatArea)
 * - Real-time xabarlarni qabul qilish
 * - Xabar yuborish
 */
export function InboxPage() {
  // State
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [showCreateLeadModal, setShowCreateLeadModal] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showInfo, setShowInfo] = useState(false);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [userStatusMap, setUserStatusMap] = useState<Record<string, { isOnline: boolean; lastSeenAt?: string }>>({});

  const selectedIdRef = useRef<string | null>(null);

  // Fetch workspace ID
  useEffect(() => {
    async function getWorkspace() {
      try {
        const res = await fetch('/api/me');
        if (res.ok) {
          const data = await res.json();
          setWorkspaceId(data.workspace?.id || null);
        }
      } catch (err) {
        console.error('Failed to fetch workspace:', err);
      }
    }
    getWorkspace();
  }, []);

  // Hooks
  const {
    conversations,
    loading,
    fetchConversations,
    updateConversation,
    removeConversation,
  } = useInboxConversations({ unreadOnly });

  const {
    messages,
    messagesLoading,
    fetchMessages,
    addMessage,
    updateMessage,
    replaceMessage,
    clearMessages,
  } = useInboxMessages();

  const { templates, filterTemplates } = useInboxTemplates();

  // Memoized values
  const selectedConversation = useMemo(
    () => conversations.find(c => c.id === selectedId),
    [conversations, selectedId]
  );

  const filteredTemplates = useMemo(
    () => filterTemplates(replyText),
    [filterTemplates, replyText]
  );

  const filteredConversations = useMemo(() => {
    return conversations.filter(c => {
      if (unreadOnly && c.unreadCount === 0) return false;
      const name = (c.contact?.name || c.externalChatId || '').toLowerCase();
      const deal = (c.deal?.title || '').toLowerCase();
      const query = searchQuery.toLowerCase();
      return name.includes(query) || deal.includes(query);
    });
  }, [conversations, searchQuery, unreadOnly]);

  // Keep ref in sync
  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    if (!selectedConversation || selectedConversation.channel?.provider !== 'telegram') return;

    const identities = selectedConversation.contact?.identities ?? [];
    const telegramIdentity = identities.find(i => i.provider === 'telegram');
    
    // Haqiqiy Telegram ma'lumotlari - identity'dan olinadi
    const firstName = telegramIdentity?.firstName || null;
    const lastName = telegramIdentity?.lastName || null;
    const username = telegramIdentity?.username || null;
    const phone = telegramIdentity?.phone || selectedConversation.contact?.phone || null;
    const avatarUrl = selectedConversation.contact?.avatarUrl || null;

    console.log('[InboxPage] Telegram user info:', {
      firstName,
      lastName,
      username,
      phone,
      avatarUrl,
    });
  }, [selectedConversation?.id, selectedConversation?.channel?.provider, selectedConversation?.contact]);

  // Realtime event handlers
  const handleMessageReceived = useCallback((conversationId: string) => {
    fetchConversations({ silent: true });
    const currentSelected = selectedIdRef.current;
    if (currentSelected && currentSelected === conversationId) {
      fetchMessages(currentSelected, { silent: true });
    }
  }, [fetchConversations, fetchMessages]);

  const handleMessageSent = useCallback((messageId: string, status: 'sent' | 'read' | 'failed') => {
    updateMessage(messageId, { status });
  }, [updateMessage]);

  const handleUserStatus = useCallback((event: UserStatusEvent) => {
    const lastSeenAt =
      typeof event.lastSeen === 'number'
        ? new Date(event.lastSeen * 1000).toISOString()
        : undefined;

    setUserStatusMap((prev) => ({
      ...prev,
      [event.userId]: {
        isOnline: Boolean(event.isOnline),
        lastSeenAt,
      },
    }));
  }, []);

  const handleMarkAsRead = useCallback(async () => {
    const conv = selectedConversation;
    if (!conv || conv.channel?.provider !== 'telegram') return;

    try {
      const res = await fetch(`/api/inbox/conversations/${conv.id}/read`, { method: 'POST' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || 'O\'qilgan sifatida belgilashda xatolik');
        return;
      }

      // Lokal holatni darhol yangilaymiz
      updateConversation(conv.id, { unreadCount: 0 });
      window.dispatchEvent(new CustomEvent('inbox:unread-changed'));
      void globalMutate(INBOX_UNREAD_KEY);
    } catch {
      toast.error('O\'qilgan sifatida belgilashda xatolik');
    }
  }, [selectedConversation, updateConversation]);

  useRealtimeEvents({
    onMessageReceived: handleMessageReceived,
    onMessageSent: handleMessageSent,
    onUserStatus: handleUserStatus,
    selectedIdRef,
    workspaceId,
  });

  // Fetch messages when conversation changes (backend GET messages sets unreadCount: 0)
  useEffect(() => {
    if (selectedId) {
      const convId = selectedId;
      const useCache = !!selectedConversation && (selectedConversation.unreadCount ?? 0) === 0;
      fetchMessages(convId, { useCache }).then(() => {
        updateConversation(convId, { unreadCount: 0 });
        window.dispatchEvent(new CustomEvent('inbox:unread-changed'));
        void globalMutate(INBOX_UNREAD_KEY);
      });
    } else {
      clearMessages();
    }
  }, [selectedId, selectedConversation?.unreadCount, fetchMessages, clearMessages, updateConversation]);

  /**
   * Xabar yuborish funksiyasi
   * Optimistic UI update bilan ishlaydi
   */
  const handleSendMessage = async () => {
    if (!selectedId || !replyText.trim() || sending) return;

    const textToSend = replyText.trim();
    const tempId = `temp-${Date.now()}`;

    // Optimistic update
    const optimisticMessage: Message = {
      id: tempId,
      direction: 'out',
      text: textToSend,
      status: 'pending',
      createdAt: new Date().toISOString(),
      mediaUrl: null,
      mediaType: null,
      mediaGroupId: null,
      externalMessageId: null,
    };

    addMessage(optimisticMessage);
    setReplyText('');
    setSending(true);

    try {
      const res = await fetch(`/api/inbox/conversations/${selectedId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: textToSend }),
      });

      if (res.ok) {
        const data = await res.json();
        replaceMessage(tempId, data.message);
        updateConversation(selectedId, {
          unreadCount: 0,
          lastMessage: data.message,
          lastMessageAt: data.message.createdAt
        });
        fetchConversations({ silent: true });
        void globalMutate(INBOX_UNREAD_KEY);
      } else {
        updateMessage(tempId, { status: 'failed' });
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || 'Xabar yuborishda xatolik');
      }
    } catch (err) {
      updateMessage(tempId, { status: 'failed' });
      toast.error('Xabar yuborishda xatolik');
    } finally {
      setSending(false);
    }
  };

  /**
   * Suhbat amallarini bajarish (arxivlash, o'chirish, bloklash)
   */
  const handleConversationAction = async (conversationId: string, action: 'archive' | 'delete' | 'block') => {
    if (action === 'delete') {
      const confirmed = window.confirm('Ushbu chatni o\'chirishni xohlaysizmi?');
      if (!confirmed) return;

      try {
        const res = await fetch(`/api/inbox/conversations/${conversationId}`, { method: 'DELETE' });
        if (res.ok) {
          toast.success('Chat o\'chirildi');
          removeConversation(conversationId);
          if (selectedId === conversationId) {
            setSelectedId(null);
            clearMessages();
          }
        }
      } catch {
        toast.error('Chatni o\'chirishda xatolik');
      }
      return;
    }

    try {
      const res = await fetch(`/api/inbox/conversations/${conversationId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });

      if (res.ok) {
        toast.success(action === 'archive' ? 'Chat arxivlandi' : 'Kontakt bloklandi');
        removeConversation(conversationId);
        if (selectedId === conversationId) {
          setSelectedId(null);
          clearMessages();
        }
      } else {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || 'Amalni bajarishda xatolik');
      }
    } catch {
      toast.error('Amalni bajarishda xatolik');
    }
  };

  return (
    <div className="fixed top-16! inset-0 lg:inset-y-0 lg:left-20 lg:right-0 bg-background flex overflow-hidden z-40">
      <TooltipProvider delayDuration={0}>
        <div className="flex-1 flex flex-row min-h-0 w-full">
          <ConversationsSidebar
            conversations={filteredConversations}
            selectedId={selectedId}
            loading={loading}
            searchQuery={searchQuery}
            unreadOnly={unreadOnly}
            onSelectConversation={setSelectedId}
            onSearchChange={setSearchQuery}
            onToggleUnread={setUnreadOnly}
            onRefresh={() => fetchConversations()}
            onAction={handleConversationAction}
            contactStatusByExternalId={userStatusMap}
          />

          <ChatArea
            conversation={selectedConversation}
            messages={messages}
            messagesLoading={messagesLoading}
            replyText={replyText}
            sending={sending}
            showInfo={showInfo}
            templates={templates}
            filteredTemplates={filteredTemplates}
            onReplyChange={setReplyText}
            onSend={handleSendMessage}
            onToggleInfo={() => setShowInfo(!showInfo)}
            onLinkClick={() => setShowLinkModal(true)}
            onCreateLead={() => setShowCreateLeadModal(true)}
            onDelete={() => selectedId && handleConversationAction(selectedId, 'delete')}
            onArchive={() => selectedId && handleConversationAction(selectedId, 'archive')}
            onBlock={() => selectedId && handleConversationAction(selectedId, 'block')}
            contactStatusOverride={selectedConversation ? userStatusMap[selectedConversation.externalChatId] : undefined}
        onMarkAsRead={handleMarkAsRead}
          />
        </div>

        {selectedId && (
          <>
            <LinkModal
              open={showLinkModal}
              onClose={() => setShowLinkModal(false)}
              conversationId={selectedId}
              onLinked={() => {
                fetchConversations();
                fetchMessages(selectedId);
              }}
            />
            <CreateLeadModal
              open={showCreateLeadModal}
              onClose={() => setShowCreateLeadModal(false)}
              conversationId={selectedId}
              onCreated={() => {
                fetchConversations();
                fetchMessages(selectedId);
              }}
            />
          </>
        )}
      </TooltipProvider>
    </div>
  );
}
