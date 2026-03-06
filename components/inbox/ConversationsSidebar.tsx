'use client'

import React from 'react'
import { MessageCircle } from 'lucide-react'
import { ConversationItem, ConversationListHeader, ConversationSearchBar, ConversationFilterTabs } from '@/components/inbox'
import type { Conversation } from '@/lib/types/inbox'
import { Skeleton } from '@/components/ui/skeleton'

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
  showArchived: boolean
  onSelectConversation: (id: string) => void
  onSearchChange: (query: string) => void
  onShowAll: () => void
  onShowUnread: () => void
  onShowArchived: () => void
  onRefresh: () => void
  onAction: (id: string, action: 'archive' | 'unarchive' | 'delete' | 'block') => void
  /** Real-time status by externalChatId (Telegram user id) */
  contactStatusByExternalId?: Record<string, ContactStatusMap>
}

export function ConversationsSidebar({
  conversations,
  selectedId,
  loading,
  searchQuery,
  unreadOnly,
  showArchived,
  onSelectConversation,
  onSearchChange,
  onShowAll,
  onShowUnread,
  onShowArchived,
  onRefresh,
  onAction,
  contactStatusByExternalId,
}: ConversationsSidebarProps) {
  return (
    <div className="w-76 flex flex-col border-r border-border bg-background shrink-0">
      <ConversationListHeader
        onRefresh={onRefresh}
        loading={loading}
        showArchived={showArchived}
        onShowArchived={onShowArchived}
      />
      <ConversationSearchBar value={searchQuery} onChange={onSearchChange} />
      <ConversationFilterTabs
        unreadOnly={unreadOnly}
        showArchived={showArchived}
        onShowAll={onShowAll}
        onShowUnread={onShowUnread}
        onShowArchived={onShowArchived}
      />

      <div className="flex-1 overflow-y-auto min-0 custom-scrollbar pb-6">
        {loading && conversations.length === 0 ? (
          <ConversationListSkeleton />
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

function ConversationListSkeleton() {
  return (
    <div className="px-2 py-2 space-y-2">
      {Array.from({ length: 8 }).map((_, index) => (
        <div
          key={`conversation-skeleton-${index}`}
          className="flex items-center gap-3 rounded-xl p-3 mx-0.5 border border-border/40 bg-card/40"
        >
          <div className="relative shrink-0">
            <Skeleton className="h-12 w-12 rounded-full" />
            <Skeleton className="h-4 w-4 rounded-full absolute -bottom-1 -right-1 border-2 border-background" />
          </div>
          <div className="flex-1 min-w-0 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-3 w-10" />
            </div>
            <Skeleton className="h-3 w-20" />
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-3 w-40" />
              <Skeleton className="h-5 w-5 rounded-full" />
            </div>
          </div>
        </div>
      ))}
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
