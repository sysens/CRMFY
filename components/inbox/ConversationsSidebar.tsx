'use client'

import React from 'react'
import { Loader2 } from 'lucide-react'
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
        "flex w-full shrink-0 flex-col overflow-hidden bg-(--chat-panel) md:my-4 md:ml-4 md:w-80 md:rounded-3xl md:shadow-[0_0_4px_rgb(0_0_0/0.1)] xl:w-[360px]",
        // Tor ekranda ro'yxat va ochiq chat yonma-yon sig'maydi
        selectedId && "hidden md:flex"
      )}
    >
      <div className="shrink-0">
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

      <div className="min-h-0 flex-1 overflow-hidden">
        <ScrollArea className="h-full [&>[data-radix-scroll-area-viewport]]:w-full [&>[data-radix-scroll-area-viewport]]:overflow-x-hidden [&>[data-radix-scroll-area-viewport]>div]:!block [&>[data-radix-scroll-area-viewport]>div]:!w-full">
          <div className="px-2 pb-2">
            {loading && conversations.length === 0 ? (
              <ConversationListSkeleton />
            ) : failed ? (
              <div role="alert" className="flex h-48 flex-col items-center justify-center gap-3 text-(--chat-secondary)">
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
  return Array.from({ length: 8 }, (_, index) => (
    <div key={index} className="flex h-[72px] items-center gap-[9px] px-[9px]">
      <Skeleton className="size-[54px] shrink-0 rounded-full" />
      <div className="flex-1 space-y-2.5">
        <Skeleton className="h-4 w-2/5" />
        <Skeleton className="h-3.5 w-4/5" />
      </div>
    </div>
  ))
}

function EmptyConversations() {
  return (
    <div className="flex h-48 flex-col items-center justify-center px-6 text-center text-(--chat-secondary)">
      <span className="font-medium text-(--chat-text)">Chatlar topilmadi</span>
      <p className="mt-1 text-sm">Boshqa narsani qidirib ko&apos;ring yoki yangilang.</p>
    </div>
  )
}
