'use client'

import React from 'react'
import { Loader2, MessageCircle } from 'lucide-react'
import { ConversationItem, ConversationListHeader, ConversationSearchBar, ConversationFilterTabs } from '@/components/inbox'
import type { Conversation } from '@/lib/types/inbox'

export interface ContactStatusMap {
  isOnline: boolean
  lastSeenAt?: string
}

export interface ConversationsSidebarProps {
  conversations: Conversation[]
  selectedId: string | null
  loading: boolean
  searchQuery: string
  unreadOnly: boolean
  onSelectConversation: (id: string) => void
  onSearchChange: (query: string) => void
  onToggleUnread: (value: boolean) => void
  onRefresh: () => void
  onAction: (id: string, action: 'archive' | 'delete' | 'block') => void
  /** Real-time status by externalChatId (Telegram user id) */
  contactStatusByExternalId?: Record<string, ContactStatusMap>
}

export function ConversationsSidebar({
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
  contactStatusByExternalId,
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
              contactStatusOverride={contactStatusByExternalId?.[conv.externalChatId]}
            />
          ))
        )}
      </div>
    </div>
  )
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
  )
}
