'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Loader2, MessageCircle } from 'lucide-react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { toast } from 'sonner';
import type { Message, Conversation } from '@/lib/types/inbox';
import {
  ConversationItem,
  ConversationListHeader,
  ConversationSearchBar,
  ConversationFilterTabs,
  ChatHeader,
  ChatDetailsPanel,
  MessageList,
  MessageInput,
  LinkModal,
  CreateLeadModal,
} from '@/components/inbox';
import {
  useInboxConversations,
  useInboxMessages,
  useInboxTemplates,
  useRealtimeEvents,
} from '@/components/inbox/hooks';

export function InboxPage() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [showCreateLeadModal, setShowCreateLeadModal] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showInfo, setShowInfo] = useState(false);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  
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

  const {
    conversations,
    setConversations,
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

  const selectedConversation = useMemo(
    () => conversations.find(c => c.id === selectedId),
    [conversations, selectedId]
  );

  const filteredTemplates = useMemo(
    () => filterTemplates(replyText),
    [filterTemplates, replyText]
  );

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  const handleMessageReceived = useCallback((conversationId: string) => {
    fetchConversations({ silent: true });
    const currentSelected = selectedIdRef.current;
    if (currentSelected && currentSelected === conversationId) {
      fetchMessages(currentSelected, { silent: true });
    }
  }, [fetchConversations, fetchMessages]);

  const handleMessageSent = useCallback((messageId: string, status: 'sent' | 'failed') => {
    updateMessage(messageId, { status });
  }, [updateMessage]);

  useRealtimeEvents({
    onMessageReceived: handleMessageReceived,
    onMessageSent: handleMessageSent,
    selectedIdRef,
    workspaceId,
  });

  useEffect(() => {
    if (selectedId) {
      fetchMessages(selectedId);
      updateConversation(selectedId, { unreadCount: 0 });
    } else {
      clearMessages();
    }
  }, [selectedId, fetchMessages, clearMessages, updateConversation]);

  const handleSendMessage = async () => {
    if (!selectedId || !replyText.trim() || sending) return;
    
    const textToSend = replyText.trim();
    const tempId = `temp-${Date.now()}`;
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
      } else {
        updateMessage(tempId, { status: 'failed' });
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || 'Xabar yuborishda xatolik');
      }
    } catch (err) {
      updateMessage(tempId, { status: 'failed' });
      console.warn('[InboxPage] Xabar yuborishda xatolik:', err);
      toast.error('Xabar yuborishda xatolik');
    } finally {
      setSending(false);
    }
  };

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
      } catch (err) {
        console.warn('[InboxPage] Chatni o\'chirishda xatolik:', err);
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
    } catch (err) {
      console.warn('[InboxPage] Chatni arxivlash/bloklashda xatolik:', err);
      toast.error('Amalni bajarishda xatolik');
    }
  };

  const filteredConversations = useMemo(() => {
    return conversations.filter(c => {
      if (unreadOnly && c.unreadCount === 0) return false;
      const name = (c.contact?.name || c.externalChatId || '').toLowerCase();
      const deal = (c.deal?.title || '').toLowerCase();
      const query = searchQuery.toLowerCase();
      return name.includes(query) || deal.includes(query);
    });
  }, [conversations, searchQuery, unreadOnly]);

  return (
    <div className="fixed inset-0 lg:inset-y-0 lg:left-20 lg:right-0 bg-background flex overflow-hidden z-[40]">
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

interface ConversationsSidebarProps {
  conversations: Conversation[];
  selectedId: string | null;
  loading: boolean;
  searchQuery: string;
  unreadOnly: boolean;
  onSelectConversation: (id: string) => void;
  onSearchChange: (query: string) => void;
  onToggleUnread: (value: boolean) => void;
  onRefresh: () => void;
  onAction: (id: string, action: 'archive' | 'delete' | 'block') => void;
}

function ConversationsSidebar({
  conversations,
  selectedId,
  loading,
  searchQuery,
  unreadOnly,
  onSelectConversation,
  onSearchChange,
  onToggleUnread,
  onRefresh,
  onAction,
}: ConversationsSidebarProps) {
  return (
    <div className="w-[320px] lg:w-[380px] flex flex-col border-r border-border bg-background flex-shrink-0">
      <ConversationListHeader onRefresh={onRefresh} loading={loading} />
      <ConversationSearchBar value={searchQuery} onChange={onSearchChange} />
      <ConversationFilterTabs unreadOnly={unreadOnly} onToggle={onToggleUnread} />

      <div className="flex-1 overflow-y-auto min-0 custom-scrollbar pb-6">
        {loading && conversations.length === 0 ? (
          <div className="flex items-center justify-center h-32">
            <Loader2 className="animate-spin text-muted-foreground/30" size={32} />
          </div>
        ) : conversations.length === 0 ? (
          <EmptyConversations />
        ) : (
          conversations.map((conv) => (
            <ConversationItem
              key={conv.id}
              conversation={conv}
              isActive={conv.id === selectedId}
              onClick={() => onSelectConversation(conv.id)}
              onAction={onAction}
            />
          ))
        )}
      </div>
    </div>
  );
}

function EmptyConversations() {
  return (
    <div className="flex flex-col items-center justify-center h-48 text-muted-foreground px-8 text-center">
      <div className="w-16 h-16 bg-muted/30 rounded-full flex items-center justify-center mb-4">
        <MessageCircle size={32} className="opacity-20" />
      </div>
      <span className="text-sm font-bold">Chatlar topilmadi</span>
      <p className="text-xs mt-1 opacity-60">Boshqa narsani qidirib ko'ring yoki yangilang.</p>
    </div>
  );
}

interface ChatAreaProps {
  conversation: Conversation | undefined;
  messages: Message[];
  messagesLoading: boolean;
  replyText: string;
  sending: boolean;
  showInfo: boolean;
  templates: any[];
  filteredTemplates: any[];
  onReplyChange: (text: string) => void;
  onSend: () => void;
  onToggleInfo: () => void;
  onLinkClick: () => void;
  onCreateLead: () => void;
  onDelete: () => void;
  onArchive: () => void;
  onBlock: () => void;
}

function ChatArea({
  conversation,
  messages,
  messagesLoading,
  replyText,
  sending,
  showInfo,
  templates,
  filteredTemplates,
  onReplyChange,
  onSend,
  onToggleInfo,
  onLinkClick,
  onCreateLead,
  onDelete,
  onArchive,
  onBlock,
}: ChatAreaProps) {
  if (!conversation) {
    return <EmptyChatArea />;
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 relative bg-background">
      <ChatHeader
        conversation={conversation}
        showInfo={showInfo}
        onToggleInfo={onToggleInfo}
      />

      <div className="flex flex-1 min-h-0 overflow-hidden">
        <div className="flex-1 flex flex-col min-w-0 bg-muted/5 relative">
          <div className="flex-1 overflow-y-auto custom-scrollbar px-2">
            <MessageList messages={messages} loading={messagesLoading} />
          </div>

          <MessageInput
            conversation={conversation}
            replyText={replyText}
            onReplyChange={onReplyChange}
            onSend={onSend}
            sending={sending}
            templates={templates}
            filteredTemplates={filteredTemplates}
          />
        </div>

        {showInfo && (
          <ChatDetailsPanel
            conversation={conversation}
            onClose={onToggleInfo}
            onLinkClick={onLinkClick}
            onCreateLead={onCreateLead}
            onDelete={onDelete}
            onArchive={onArchive}
            onBlock={onBlock}
          />
        )}
      </div>
    </div>
  );
}

function EmptyChatArea() {
  return (
    <div className="flex-1 flex flex-col items-center justify-center bg-muted/5 relative">
      <div className="absolute inset-0 opacity-[0.03] pointer-events-none" style={{ backgroundImage: 'radial-gradient(circle at 2px 2px, currentColor 1px, transparent 0)', backgroundSize: '24px 24px' }} />
      <div className="text-center max-w-sm px-8 relative z-10">
        <div className="w-24 h-24 bg-background rounded-[40px] shadow-2xl flex items-center justify-center mx-auto mb-8 border border-border/50 rotate-3 animate-in zoom-in-50 duration-500">
          <MessageCircle size={48} className="text-primary/20" />
        </div>
        <h2 className="text-3xl font-black mb-3 tracking-tight">Sizning xabarlaringiz</h2>
        <p className="text-muted-foreground text-sm font-medium leading-relaxed">
          Mijozlar bilan muloqotni boshlash uchun chap tarafdan chatni tanlang.
        </p>
      </div>
    </div>
  );
}
