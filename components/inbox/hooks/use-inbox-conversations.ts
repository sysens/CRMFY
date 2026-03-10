import { useCallback, useEffect, useMemo, useState } from 'react'
import useSWR from 'swr'
import { toast } from 'sonner'

import type { Conversation, ConversationsResponse } from '@/lib/types/inbox'

interface UseInboxConversationsOptions {
  unreadOnly: boolean
  includeArchived: boolean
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
  unreadOnly: boolean,
  includeArchived: boolean,
  includeStatus: boolean
): string {
  const params = new URLSearchParams()
  if (unreadOnly) params.set('unreadOnly', 'true')
  if (includeArchived) params.set('includeArchived', 'true')
  if (!includeStatus) params.set('includeStatus', 'false')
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
  const mergedConversations: Conversation[] = []
  const seenConversationIds = new Set<string>()
  let availableProviders: string[] = []
  let cursor: string | null = null

  for (;;) {
    const page = await fetchConversationPage(buildPaginatedConversationsUrl(url, cursor))
    if (availableProviders.length === 0) {
      availableProviders = page.availableProviders
    }

    for (const conversation of page.conversations) {
      if (seenConversationIds.has(conversation.id)) continue
      seenConversationIds.add(conversation.id)
      mergedConversations.push(conversation)
    }

    if (!page.nextCursor) {
      return {
        conversations: mergedConversations,
        nextCursor: null,
        availableProviders,
      }
    }

    cursor = page.nextCursor
  }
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

export function useInboxConversations({ unreadOnly, includeArchived }: UseInboxConversationsOptions) {
  const key = useMemo(
    () => buildConversationsKey(unreadOnly, includeArchived, false),
    [includeArchived, unreadOnly]
  )

  const { data, error, isLoading, mutate } = useSWR<ConversationsResponse>(key, conversationsFetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 2000,
    refreshInterval: 7000,
    refreshWhenHidden: false,
    refreshWhenOffline: false,
  })
  const [hasInitialized, setHasInitialized] = useState(false)
  const [statusHydrated, setStatusHydrated] = useState(false)

  useEffect(() => {
    setStatusHydrated(false)
  }, [key])

  useEffect(() => {
    if (hasInitialized) return
    if (data || error) {
      setHasInitialized(true)
    }
  }, [data, error, hasInitialized])

  const conversations = data?.conversations ?? []
  const availableProviders = data?.availableProviders ?? []

  const fetchConversations = useCallback(
    async (opts?: { silent?: boolean; includeStatus?: boolean }) => {
      try {
        const nextData = await conversationsFetcher(
          buildConversationsKey(unreadOnly, includeArchived, opts?.includeStatus !== false)
        )
        await mutate(nextData, false)
        return { success: true }
      } catch (err) {
        console.warn('[InboxPage] Chatlarni yuklashda xatolik:', err)
        if (!opts?.silent) toast.error("Chatlarni yuklashda xatolik")
        return { success: false }
      }
    },
    [includeArchived, mutate, unreadOnly]
  )

  useEffect(() => {
    if (statusHydrated) return
    if (!data) return

    setStatusHydrated(true)
    void fetchConversations({ silent: true, includeStatus: true })
  }, [data, fetchConversations, statusHydrated])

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

          return {
            ...prev,
            conversations: shouldPromote
              ? reorderWithConversationOnTop(prev.conversations, id, updated)
              : prev.conversations.map((item) => (item.id === id ? updated : item)),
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
          return {
            ...prev,
            conversations: prev.conversations.filter((item) => item.id !== id),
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
    // Loader faqat birinchi ochilganda ko'rinadi, background sync paytida emas.
    loading: !hasInitialized && isLoading,
    fetchConversations,
    updateConversation,
    applyRealtimeMessage,
    removeConversation,
  }
}
