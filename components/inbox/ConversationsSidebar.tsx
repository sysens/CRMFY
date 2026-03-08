'use client'

import React from 'react'
import { MessageCircle } from 'lucide-react'
import { ConversationItem, ConversationListHeader, ConversationSearchBar, ConversationFilterTabs } from '@/components/inbox'
import type { Conversation } from '@/lib/types/inbox'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'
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
  const unreadCount = conversations.reduce((sum, conversation) => sum + conversation.unreadCount, 0)
  const currentViewLabel = showArchived ? 'Arxiv' : unreadOnly ? "O'qilmagan" : 'Barcha chatlar'

  return (
    <aside className="flex h-full w-[20rem] max-w-[20rem] shrink-0 flex-col border-r border-border bg-background">
      <div className="shrink-0 border-b bg-background">
        <ConversationListHeader
          onRefresh={onRefresh}
          loading={loading}
          showArchived={showArchived}
          onShowArchived={onShowArchived}
        />
        <div className="border-b px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-medium text-foreground">Suhbatlar</p>
            <Badge variant="secondary" className="shrink-0">
              {currentViewLabel}
            </Badge>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Badge variant="outline" className="bg-background/70">
              {conversations.length} suhbat
            </Badge>
            <Badge variant="outline" className="bg-background/70">
              {unreadCount} unread
            </Badge>
          </div>
        </div>
        <ConversationSearchBar value={searchQuery} onChange={onSearchChange} />
        <div className="border-b pb-4">
          <ConversationFilterTabs
            unreadOnly={unreadOnly}
            showArchived={showArchived}
            onShowAll={onShowAll}
            onShowUnread={onShowUnread}
            onShowArchived={onShowArchived}
          />
        </div>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="px-1.5 py-2 pb-4">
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
      </ScrollArea>
    </aside>
  )
}

function ConversationListSkeleton() {
  return (
    <div className="space-y-2 px-1 py-1">
      {Array.from({ length: 8 }).map((_, index) => (
        <div
          key={`conversation-skeleton-${index}`}
          className="mx-0.5 flex items-center gap-3 rounded-lg border border-border/50 bg-background/75 p-2.5 shadow-sm"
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
    <div className="mx-2 mt-3 flex h-48 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 px-6 text-center text-muted-foreground">
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-background shadow-sm">
        <MessageCircle size={32} className="opacity-20" />
      </div>
      <span className="text-sm font-semibold text-foreground">Chatlar topilmadi</span>
      <p className="mt-1 text-xs opacity-70">Boshqa narsani qidirib ko&apos;ring yoki yangilang.</p>
    </div>
  )
}
