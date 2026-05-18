import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import { toast } from 'sonner'

import type { Conversation, ConversationsResponse } from '@/lib/types/inbox'

interface UseInboxConversationsOptions {
  includeArchived: boolean
  unreadOnly: boolean
  providerFilter?: string
}

interface RealtimeConversationMessage {
  id?: string
  text?: string
  direction?: 'in' | 'out'
  createdAt?: string
  mediaGroupId?: string | null
}

interface ApplyRealtimeMessageInput {
  conversationId: string
  message?: RealtimeConversationMessage
  isIncoming: boolean
  selectedConversationId: string | null
}

const CONVERSATION_PAGE_LIMIT = 100

function buildConversationsKey(
  includeArchived: boolean,
  includeStatus: boolean,
  unreadOnly: boolean,
  providerFilter?: string
): string {
  const params = new URLSearchParams()
  if (includeArchived) params.set('includeArchived', 'true')
  if (!includeStatus) params.set('includeStatus', 'false')
  if (unreadOnly) params.set('unreadOnly', 'true')
  if (providerFilter) params.set('provider', providerFilter)
  return `/api/inbox/conversations?${params.toString()}`
}

function buildPaginatedConversationsUrl(url: string, cursor: string | null): string {
  const nextUrl = new URL(url, 'http://localhost')
  nextUrl.searchParams.set('limit', String(CONVERSATION_PAGE_LIMIT))
  if (cursor) {
    nextUrl.searchParams.set('cursor', cursor)
  } else {
    nextUrl.searchParams.delete('cursor')
  }
  return `${nextUrl.pathname}${nextUrl.search}`
}

async function fetchConversationPage(url: string): Promise<ConversationsResponse> {
  const res = await fetch(url, { credentials: 'include', cache: 'no-store' })
  if (!res.ok) {
    throw new Error('Failed to fetch conversations')
  }
  return res.json() as Promise<ConversationsResponse>
}

async function conversationsFetcher(url: string): Promise<ConversationsResponse> {
  return fetchConversationPage(buildPaginatedConversationsUrl(url, null))
}

function reorderWithConversationOnTop(
  conversations: Conversation[],
  conversationId: string,
  nextConversation: Conversation
): Conversation[] {
  const next = conversations.filter((item) => item.id !== conversationId)
  next.unshift(nextConversation)
  return next
}

function appendConversations(
  existing: Conversation[],
  incoming: Conversation[]
): Conversation[] {
  if (incoming.length === 0) {
    return existing
  }

  const seenConversationIds = new Set(existing.map((conversation) => conversation.id))
  const appended = [...existing]

  for (const conversation of incoming) {
    if (seenConversationIds.has(conversation.id)) {
      continue
    }
    seenConversationIds.add(conversation.id)
    appended.push(conversation)
  }

  return appended
}

function countUnreadConversations(conversations: Conversation[]): number {
  return conversations.filter((conversation) => conversation.unreadCount > 0).length
}

function adjustUnreadConversationCount(
  currentCount: number,
  previousUnreadCount: number,
  nextUnreadCount: number
): number {
  const wasUnread = previousUnreadCount > 0
  const isUnread = nextUnreadCount > 0

  if (wasUnread === isUnread) {
    return currentCount
  }

  return Math.max(0, currentCount + (isUnread ? 1 : -1))
}

function mergeRefreshedFirstPage(
  existing: Conversation[],
  refreshed: Conversation[]
): Conversation[] {
  if (existing.length === 0) {
    return refreshed
  }

  const refreshedIds = new Set(refreshed.map((conversation) => conversation.id))
  return [
    ...refreshed,
    ...existing.filter((conversation) => !refreshedIds.has(conversation.id)),
  ]
}

function nextCursorAfterRefresh(
  previous: ConversationsResponse | undefined,
  refreshed: ConversationsResponse
): string | null {
  if (!previous) {
    return refreshed.nextCursor
  }

  return previous.conversations.length > refreshed.conversations.length
    ? previous.nextCursor
    : refreshed.nextCursor
}

function deriveAvailableProviders(conversations: Conversation[]): string[] {
  return Array.from(
    new Set(
      conversations
        .map((conversation) => conversation.channel?.provider)
        .filter((provider): provider is string => Boolean(provider))
    )
  )
}

export function useInboxConversations({ includeArchived, unreadOnly, providerFilter }: UseInboxConversationsOptions) {
  const key = useMemo(
    () => buildConversationsKey(includeArchived, false, unreadOnly, providerFilter),
    [includeArchived, providerFilter, unreadOnly]
  )
  const [loadingMore, setLoadingMore] = useState(false)

  const { data, error, isLoading, mutate } = useSWR<ConversationsResponse>(key, conversationsFetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 2000,
    refreshWhenHidden: false,
    refreshWhenOffline: false,
  })
  const hydratedStatusKeyRef = useRef<string | null>(null)

  const conversations = useMemo(() => data?.conversations ?? [], [data?.conversations])
  const availableProviders = useMemo(() => data?.availableProviders ?? [], [data?.availableProviders])
  const totalCount = data?.totalCount ?? conversations.length
  const unreadConversationCount = data?.unreadConversationCount ?? countUnreadConversations(conversations)

  const fetchConversations = useCallback(
    async (opts?: { silent?: boolean; includeStatus?: boolean }) => {
      try {
        const nextPage = await fetchConversationPage(
          buildPaginatedConversationsUrl(
            buildConversationsKey(includeArchived, opts?.includeStatus !== false, unreadOnly, providerFilter),
            null
          )
        )
        await mutate(
          () => ({
            conversations: nextPage.conversations,
            nextCursor: nextPage.nextCursor,
            availableProviders: nextPage.availableProviders,
            totalCount: nextPage.totalCount,
            unreadConversationCount: nextPage.unreadConversationCount,
          }),
          false
        )
        return { success: true }
      } catch (err) {
        console.warn('[InboxPage] Chatlarni yuklashda xatolik:', err)
        if (!opts?.silent) toast.error("Chatlarni yuklashda xatolik")
        return { success: false }
      }
    },
    [includeArchived, mutate, providerFilter, unreadOnly]
  )

  const refreshFirstPage = useCallback(async () => {
    try {
      const page = await fetchConversationPage(buildPaginatedConversationsUrl(key, null))
      await mutate(
        (prev) => ({
          conversations: mergeRefreshedFirstPage(prev?.conversations ?? [], page.conversations),
          nextCursor: nextCursorAfterRefresh(prev, page),
          availableProviders: page.availableProviders,
          totalCount: page.totalCount,
          unreadConversationCount: page.unreadConversationCount,
        }),
        false
      )
    } catch (err) {
      console.warn('[InboxPage] Chatlar birinchi sahifasini sinxronlashda xatolik:', err)
    }
  }, [key, mutate])

  useEffect(() => {
    if (!data) return
    if (hydratedStatusKeyRef.current === key) return

    hydratedStatusKeyRef.current = key
    void fetchConversations({ silent: true, includeStatus: true })
  }, [data, fetchConversations, key])

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void refreshFirstPage()
    }, 7000)

    return () => {
      window.clearInterval(intervalId)
    }
  }, [refreshFirstPage])

  const loadMoreConversations = useCallback(async () => {
    const cursor = data?.nextCursor ?? null
    if (!cursor || loadingMore) {
      return { success: false }
    }

    setLoadingMore(true)
    try {
      const nextPage = await fetchConversationPage(buildPaginatedConversationsUrl(key, cursor))
      await mutate(
        (prev) => {
          const nextConversations = appendConversations(prev?.conversations ?? [], nextPage.conversations)
          return {
            conversations: nextConversations,
            nextCursor: nextPage.nextCursor,
            availableProviders:
              nextPage.availableProviders.length > 0
                ? Array.from(new Set([...deriveAvailableProviders(nextConversations), ...nextPage.availableProviders]))
                : deriveAvailableProviders(nextConversations),
            totalCount: nextPage.totalCount,
            unreadConversationCount: nextPage.unreadConversationCount,
          }
        },
        false
      )
      return { success: true }
    } catch (err) {
      console.warn('[InboxPage] Qo‘shimcha chatlarni yuklashda xatolik:', err)
      toast.error("Qo'shimcha chatlarni yuklashda xatolik")
      return { success: false }
    } finally {
      setLoadingMore(false)
    }
  }, [data?.nextCursor, key, loadingMore, mutate])

  const updateConversation = useCallback(
    (id: string, update: Partial<Conversation>) => {
      void mutate(
        (prev) => {
          if (!prev) return prev
          const index = prev.conversations.findIndex((item) => item.id === id)
          if (index === -1) return prev

          const current = prev.conversations[index]
          const updated = { ...current, ...update }
          const shouldPromote = update.lastMessageAt !== undefined || update.lastMessage !== undefined
          const nextConversations = shouldPromote
            ? reorderWithConversationOnTop(prev.conversations, id, updated)
            : prev.conversations.map((item) => (item.id === id ? updated : item))

          return {
            ...prev,
            conversations: nextConversations,
            unreadConversationCount: adjustUnreadConversationCount(
              prev.unreadConversationCount,
              current.unreadCount,
              updated.unreadCount
            ),
          }
        },
        false
      )
    },
    [mutate]
  )

  const applyRealtimeMessage = useCallback(
    ({ conversationId, message, isIncoming, selectedConversationId }: ApplyRealtimeMessageInput) => {
      const exists = conversations.some((item) => item.id === conversationId)
      if (!exists) return false

      void mutate(
        (prev) => {
          if (!prev) return prev
          const current = prev.conversations.find((item) => item.id === conversationId)
          if (!current) return prev

          const direction: 'in' | 'out' =
            message?.direction === 'out' ? 'out' : isIncoming ? 'in' : 'out'
          const createdAt = message?.createdAt ?? new Date().toISOString()

          const nextLastMessage = current.lastMessage
            ? {
                ...current.lastMessage,
                id: message?.id ?? current.lastMessage.id,
                text: message?.text ?? current.lastMessage.text,
                direction,
                createdAt,
              }
            : {
                id: message?.id ?? `rt-${Date.now()}`,
                text: message?.text ?? '',
                direction,
                createdAt,
              }

          const shouldIncrementUnread = isIncoming && selectedConversationId !== conversationId
          const nextUnreadCount =
            direction === 'out'
              ? 0
              : selectedConversationId === conversationId
              ? 0
              : shouldIncrementUnread
                ? current.unreadCount + 1
                : current.unreadCount

          const updated: Conversation = {
            ...current,
            unreadCount: nextUnreadCount,
            lastMessageAt: createdAt,
            lastMessage: nextLastMessage,
          }

          return {
            ...prev,
            conversations: reorderWithConversationOnTop(prev.conversations, conversationId, updated),
            unreadConversationCount: adjustUnreadConversationCount(
              prev.unreadConversationCount,
              current.unreadCount,
              updated.unreadCount
            ),
          }
        },
        false
      )

      return true
    },
    [conversations, mutate]
  )

  const removeConversation = useCallback(
    (id: string) => {
      void mutate(
        (prev) => {
          if (!prev) return prev
          const nextConversations = prev.conversations.filter((item) => item.id !== id)
          const removedConversation = prev.conversations.find((item) => item.id === id)
          return {
            ...prev,
            conversations: nextConversations,
            availableProviders: deriveAvailableProviders(nextConversations),
            totalCount: Math.max(prev.totalCount - 1, nextConversations.length),
            unreadConversationCount: removedConversation
              ? adjustUnreadConversationCount(prev.unreadConversationCount, removedConversation.unreadCount, 0)
              : prev.unreadConversationCount,
          }
        },
        false
      )
    },
    [mutate]
  )

  return {
    conversations,
    availableProviders,
    totalCount,
    unreadConversationCount,
    hasMoreConversations: (data?.nextCursor ?? null) !== null,
    loadingMoreConversations: loadingMore,
    // Loader faqat birinchi ochilganda ko'rinadi, background sync paytida emas.
    loading: !data && !error && isLoading,
    fetchConversations,
    loadMoreConversations,
    updateConversation,
    applyRealtimeMessage,
    removeConversation,
  }
}
