'use client'

import React from 'react'
import { Loader2, MessageCircle } from 'lucide-react'
import { ConversationItem, ConversationListHeader, ConversationFilterTabs } from '@/components/inbox'
import type { Conversation, ConversationContactStatus } from '@/lib/types/inbox'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export interface ConversationsSidebarProps {
  conversations: Conversation[]
  totalCount: number
  unreadCount: number
  hasMoreConversations: boolean
  loadingMoreConversations: boolean
  selectedId: string | null
  loading: boolean
  failed?: boolean
  searchQuery: string
  unreadOnly: boolean
  showArchived: boolean
  showBlocked: boolean
  sourceFilter: string
  sourceOptions: string[]
  onSelectConversation: (id: string) => void
  onSearchChange: (query: string) => void
  onSourceFilterChange: (provider: string) => void
  onShowAll: () => void
  onShowUnread: () => void
  onShowArchived: () => void
  onShowBlocked: () => void
  onRefresh: () => void
  onLoadMoreConversations: () => void
  onAction: (id: string, action: 'archive' | 'unarchive' | 'delete' | 'block' | 'unblock') => void
  canEdit: boolean
  canDelete: boolean
  onOpenSms?: () => void
  showSms?: boolean
  /** Real-time status by externalChatId (Telegram user id) */
  contactStatusByExternalId?: Record<string, ConversationContactStatus>
}

export function ConversationsSidebar({
  conversations,
  totalCount,
  unreadCount,
  hasMoreConversations,
  loadingMoreConversations,
  selectedId,
  loading,
  failed,
  searchQuery,
  unreadOnly,
  showArchived,
  showBlocked,
  sourceFilter,
  sourceOptions,
  onSelectConversation,
  onSearchChange,
  onSourceFilterChange,
  onShowAll,
  onShowUnread,
  onShowArchived,
  onShowBlocked,
  onRefresh,
  onLoadMoreConversations,
  onAction,
  canEdit,
  canDelete,
  onOpenSms,
  showSms,
  contactStatusByExternalId,
}: ConversationsSidebarProps) {
  return (
    <aside
      className={cn(
        "flex h-full w-full shrink-0 flex-col border-r border-border/70 bg-neutral-50 dark:bg-transparent backdrop-blur-2xl md:w-80 md:max-w-80 xl:w-84 xl:max-w-84",
        // Tor ekranda ro'yxat va ochiq chat yonma-yon sig'maydi
        selectedId && "hidden md:flex"
      )}
    >
      <div className="shrink-0 border-b border-border/70 bg-neutral-50/58 dark:bg-transparent backdrop-blur-2xl">
        <ConversationListHeader
          onRefresh={onRefresh}
          loading={loading}
          showArchived={showArchived}
          onShowArchived={onShowArchived}
          showBlocked={showBlocked}
          onShowBlocked={onShowBlocked}
          searchValue={searchQuery}
          onSearchChange={onSearchChange}
          onOpenSms={onOpenSms}
          showSms={showSms}
        />
        <div className="border-b border-border/70">
          <ConversationFilterTabs
            unreadOnly={unreadOnly}
            otherViewOpen={showArchived || showBlocked}
            totalCount={totalCount}
            unreadCount={unreadCount}
            selectedProvider={sourceFilter}
            providerOptions={sourceOptions}
            onShowAll={onShowAll}
            onShowUnread={onShowUnread}
            onProviderChange={onSourceFilterChange}
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden">
        <ScrollArea className="h-full [&>[data-radix-scroll-area-viewport]]:w-full [&>[data-radix-scroll-area-viewport]]:overflow-x-hidden [&>[data-radix-scroll-area-viewport]>div]:!block [&>[data-radix-scroll-area-viewport]>div]:!w-full">
          <div className="space-y-1 px-2 py-2 pb-4">
            {loading && conversations.length === 0 ? (
              <ConversationListSkeleton />
            ) : failed ? (
              <div role="alert" className="flex h-48 flex-col items-center justify-center gap-3 text-sm text-neutral-500 dark:text-neutral-400">
                <span>Chatlarni yuklab bo&apos;lmadi</span>
                <Button variant="outline" size="sm" onClick={onRefresh}>
                  Qayta urinish
                </Button>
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
                  canEdit={canEdit}
                  canDelete={canDelete}
                  contactStatusOverride={contactStatusByExternalId?.[conv.externalChatId]}
                />
              ))
            )}
            {hasMoreConversations ? (
              <div className="px-1 pt-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 w-full rounded-md"
                  onClick={onLoadMoreConversations}
                  disabled={loadingMoreConversations}
                >
                  {loadingMoreConversations ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  Ko&apos;proq yuklash
                </Button>
              </div>
            ) : null}
          </div>
        </ScrollArea>
      </div>
    </aside>
  )
}

function ConversationListSkeleton() {
  return (
    <div className="space-y-2">
      {Array.from({ length: 8 }).map((_, index) => (
        <div
          key={`conversation-skeleton-${index}`}
        className="flex w-full min-w-0 items-center gap-3 rounded-2xl border border-border/60 bg-neutral-50 dark:bg-neutral-950/55 p-2.5 shadow-sm backdrop-blur"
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
    <div className="mx-2 mt-3 flex h-48 flex-col items-center justify-center rounded-2xl border border-dashed border-border/70 bg-neutral-50 dark:bg-neutral-950/35 px-6 text-center text-neutral-500 dark:text-neutral-400 backdrop-blur">
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-neutral-50/75 dark:bg-neutral-900/60 shadow-sm">
        <MessageCircle size={32} className="opacity-20" />
      </div>
      <span className="text-sm font-semibold text-neutral-950 dark:text-neutral-50">Chatlar topilmadi</span>
      <p className="mt-1 text-xs opacity-70">Boshqa narsani qidirib ko&apos;ring yoki yangilang.</p>
    </div>
  )
}
