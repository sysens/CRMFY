import { useState, useCallback, useRef, useMemo, useEffect } from 'react'
import useSWR from 'swr'
import { toast } from 'sonner'

import type { Message, MessagesResponse } from '@/lib/types/inbox'

interface RealtimeMessageInput {
  id: string
  direction?: 'in' | 'out'
  text?: string
  mediaType?: string | null
  mediaUrl?: string | null
  mediaGroupId?: string | null
  createdAt?: string
  callType?: Message['callType']
  callDurationSeconds?: Message['callDurationSeconds']
}

const STORAGE_PREFIX = 'inbox:messages:'
const REALTIME_MESSAGE_MATCH_WINDOW_MS = 2 * 60 * 1000
const MESSAGE_PAGE_LIMIT = 50

function parseTimestampMs(value: string): number | null {
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? timestamp : null
}

function hasMediaPayload(message: Pick<Message, 'mediaType' | 'mediaUrl' | 'mediaGroupId'>): boolean {
  return Boolean(message.mediaType || message.mediaUrl || message.mediaGroupId)
}

function isWithinRealtimeMatchWindow(left: string, right: string): boolean {
  const leftMs = parseTimestampMs(left)
  const rightMs = parseTimestampMs(right)

  if (leftMs === null || rightMs === null) {
    return true
  }

  return Math.abs(leftMs - rightMs) <= REALTIME_MESSAGE_MATCH_WINDOW_MS
}

function isOptimisticOutgoingMessage(message: Message): boolean {
  return (
    message.id.startsWith('temp-') &&
    message.direction === 'out' &&
    message.status === 'pending'
  )
}

function matchesOptimisticOutgoingMessage(optimisticMessage: Message, incomingMessage: Message): boolean {
  if (!isOptimisticOutgoingMessage(optimisticMessage)) {
    return false
  }

  if (!isWithinRealtimeMatchWindow(optimisticMessage.createdAt, incomingMessage.createdAt)) {
    return false
  }

  if (
    optimisticMessage.mediaGroupId &&
    incomingMessage.mediaGroupId &&
    optimisticMessage.mediaGroupId === incomingMessage.mediaGroupId
  ) {
    return true
  }

  const optimisticHasMedia = hasMediaPayload(optimisticMessage)
  const incomingHasMedia = hasMediaPayload(incomingMessage)

  if (optimisticHasMedia !== incomingHasMedia) {
    return false
  }

  if (optimisticMessage.text !== incomingMessage.text) {
    return false
  }

  if (!incomingHasMedia) {
    return optimisticMessage.text.trim().length > 0
  }

  if (optimisticMessage.mediaType && incomingMessage.mediaType) {
    return optimisticMessage.mediaType === incomingMessage.mediaType
  }

  return true
}

async function messagesFetcher(url: string): Promise<MessagesResponse> {
  const res = await fetch(url, { credentials: 'include', cache: 'no-store' })
  if (!res.ok) {
    throw new Error('Failed to fetch messages')
  }
  return res.json() as Promise<MessagesResponse>
}

function buildMessagesUrl(conversationId: string, cursor: string | null): string {
  const nextUrl = new URL(`/api/inbox/conversations/${conversationId}/messages`, 'http://localhost')
  nextUrl.searchParams.set('limit', String(MESSAGE_PAGE_LIMIT))
  if (cursor) {
    nextUrl.searchParams.set('cursor', cursor)
  }
  return `${nextUrl.pathname}${nextUrl.search}`
}

export function useInboxMessages() {
  const [messages, setMessages] = useState<Message[]>([])
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false)
  const [activeConvId, setActiveConvId] = useState<string | null>(null)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const cacheRef = useRef<Record<string, Message[]>>({})
  const messagesRef = useRef<Message[]>([])
  const activeConvIdRef = useRef<string | null>(null)
  const nextCursorRef = useRef<string | null>(null)
  const fetchRequestIdRef = useRef(0)

  const key = useMemo(
    () => (activeConvId ? buildMessagesUrl(activeConvId, null) : null),
    [activeConvId]
  )

  const { data, error, mutate } = useSWR<MessagesResponse>(key, messagesFetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 1000,
  })

  const saveCache = useCallback((convId: string, dataToSave: Message[]) => {
    cacheRef.current[convId] = dataToSave
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(`${STORAGE_PREFIX}${convId}`, JSON.stringify(dataToSave))
      } catch {
        // localStorage o'chirilgan yoki to'lgan bo'lishi mumkin
      }
    }
  }, [])

  const loadCache = useCallback((convId: string): Message[] | undefined => {
    const inMemory = cacheRef.current[convId]
    if (inMemory) return inMemory

    if (typeof window === 'undefined') return undefined
    try {
      const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${convId}`)
      if (!raw) return undefined
      const parsed = JSON.parse(raw) as Message[]
      cacheRef.current[convId] = parsed
      return parsed
    } catch {
      return undefined
    }
  }, [])

  const syncRemoteCache = useCallback(
    (convId: string | null, nextMessages: Message[], cursorValue: string | null = nextCursorRef.current) => {
      if (!convId) return

      saveCache(convId, nextMessages)
      nextCursorRef.current = cursorValue
      setNextCursor(cursorValue)
      void mutate(
        (prev) =>
          prev
            ? { ...prev, messages: nextMessages, nextCursor: cursorValue }
            : { messages: nextMessages, nextCursor: cursorValue },
        false
      )
    },
    [mutate, saveCache]
  )

  const applyMessages = useCallback(
    (nextMessages: Message[], convId: string | null = activeConvIdRef.current) => {
      messagesRef.current = nextMessages
      setMessages(nextMessages)
      syncRemoteCache(convId, nextMessages)
    },
    [syncRemoteCache]
  )

  useEffect(() => {
    activeConvIdRef.current = activeConvId
  }, [activeConvId])

  useEffect(() => {
    if (!activeConvId || !data?.messages) return
    messagesRef.current = data.messages
    nextCursorRef.current = data.nextCursor
    setNextCursor(data.nextCursor)
    saveCache(activeConvId, data.messages)
    setMessages(data.messages)
    setMessagesLoading(false)
  }, [activeConvId, data?.messages, data?.nextCursor, saveCache])

  useEffect(() => {
    if (!error) return
    setMessagesLoading(false)
  }, [error])

  const syncMessages = useCallback(
    (updater: Message[] | ((prevMessages: Message[]) => Message[])) => {
      const prevMessages = messagesRef.current
      const nextMessages =
        typeof updater === 'function'
          ? (updater as (items: Message[]) => Message[])(prevMessages)
          : updater

      applyMessages(nextMessages)
    },
    [applyMessages]
  )

  const fetchMessages = useCallback(
    async (convId: string, opts?: { silent?: boolean; useCache?: boolean }) => {
      const requestId = ++fetchRequestIdRef.current
      const useCache = opts?.useCache ?? false
      const cached = useCache ? loadCache(convId) : undefined
      const hasCachedData = Boolean(useCache && cached)
      const currentActiveConvId = activeConvIdRef.current

      activeConvIdRef.current = convId
      setActiveConvId(convId)
      nextCursorRef.current = null
      setNextCursor(null)
      if (hasCachedData && cached) {
        messagesRef.current = cached
        setMessages(cached)
        setMessagesLoading(false)
      }

      if (!opts?.silent && !hasCachedData) setMessagesLoading(true)

      try {
        if (currentActiveConvId === convId) {
          const next = await mutate()
          if (next?.messages && activeConvIdRef.current === convId && fetchRequestIdRef.current === requestId) {
            messagesRef.current = next.messages
            nextCursorRef.current = next.nextCursor
            setNextCursor(next.nextCursor)
            saveCache(convId, next.messages)
            setMessages(next.messages)
          }
        } else {
          const next = await messagesFetcher(buildMessagesUrl(convId, null))
          if (activeConvIdRef.current !== convId || fetchRequestIdRef.current !== requestId) {
            return { success: true }
          }
          messagesRef.current = next.messages
          nextCursorRef.current = next.nextCursor
          setNextCursor(next.nextCursor)
          saveCache(convId, next.messages)
          setMessages(next.messages)
        }
        return { success: true }
      } catch (err) {
        if (activeConvIdRef.current !== convId || fetchRequestIdRef.current !== requestId) {
          return { success: true }
        }
        console.warn('[InboxPage] Xabarlarni yuklashda xatolik:', err)
        if (!opts?.silent) toast.error("Xabarlarni yuklashda xatolik")
        return { success: false }
      } finally {
        if (!opts?.silent && activeConvIdRef.current === convId && fetchRequestIdRef.current === requestId) {
          setMessagesLoading(false)
        }
      }
    },
    [loadCache, mutate, saveCache]
  )

  const loadOlderMessages = useCallback(async () => {
    const convId = activeConvIdRef.current
    const cursor = nextCursorRef.current
    if (!convId || !cursor || loadingOlderMessages) {
      return { success: false }
    }

    setLoadingOlderMessages(true)
    try {
      const page = await messagesFetcher(buildMessagesUrl(convId, cursor))
      if (activeConvIdRef.current !== convId || nextCursorRef.current !== cursor) {
        return { success: true }
      }
      const nextMessages = [...page.messages, ...messagesRef.current]
      messagesRef.current = nextMessages
      setMessages(nextMessages)
      syncRemoteCache(convId, nextMessages, page.nextCursor)
      return { success: true }
    } catch (err) {
      console.warn('[InboxPage] Eski xabarlarni yuklashda xatolik:', err)
      toast.error("Eski xabarlarni yuklashda xatolik")
      return { success: false }
    } finally {
      setLoadingOlderMessages(false)
    }
  }, [loadingOlderMessages, syncRemoteCache])

  const addMessage = useCallback(
    (message: Message) => {
      syncMessages((prevMessages) => [...prevMessages, message])
    },
    [syncMessages]
  )

  const addMessages = useCallback(
    (incomingMessages: Message[]) => {
      if (incomingMessages.length === 0) return
      syncMessages((prevMessages) => [...prevMessages, ...incomingMessages])
    },
    [syncMessages]
  )

  const updateMessage = useCallback(
    (id: string, update: Partial<Message>) => {
      syncMessages((prevMessages) =>
        prevMessages.map((item) => (item.id === id ? { ...item, ...update } : item))
      )
    },
    [syncMessages]
  )

  const replaceMessage = useCallback(
    (tempId: string, newMessage: Message) => {
      syncMessages((prevMessages) => {
        const withoutTemp = prevMessages.filter((item) => item.id !== tempId)
        const existingIndex = withoutTemp.findIndex((item) => item.id === newMessage.id)

        if (existingIndex !== -1) {
          const merged = { ...withoutTemp[existingIndex], ...newMessage }
          const next = [...withoutTemp]
          next[existingIndex] = merged
          return next
        }

        const tempIndex = prevMessages.findIndex((item) => item.id === tempId)
        if (tempIndex === -1) {
          return [...withoutTemp, newMessage]
        }

        const next = [...withoutTemp]
        next.splice(Math.min(tempIndex, next.length), 0, newMessage)
        return next
      })
    },
    [syncMessages]
  )

  const removeMessages = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return
      const idsSet = new Set(ids)
      syncMessages((prevMessages) => prevMessages.filter((item) => !idsSet.has(item.id)))
    },
    [syncMessages]
  )

  const appendRealtimeMessage = useCallback(
    (conversationId: string, incoming: RealtimeMessageInput) => {
      // State (activeConvId) bir render kechikishi mumkin; ref fetchMessages() da bir vaqtning o'zida yangilanadi.
      const openId = activeConvIdRef.current
      if (!openId || openId !== conversationId) return false

      const normalized: Message = {
        id: incoming.id,
        direction: incoming.direction === 'out' ? 'out' : 'in',
        text: incoming.text ?? '',
        mediaUrl: incoming.mediaUrl ?? null,
        mediaType: incoming.mediaType ?? null,
        mediaGroupId: incoming.mediaGroupId ?? null,
        status: 'sent',
        createdAt: incoming.createdAt ?? new Date().toISOString(),
        externalMessageId: null,
        callType: incoming.callType ?? null,
        callDurationSeconds: incoming.callDurationSeconds ?? null,
      }

      syncMessages((prevMessages) => {
        if (prevMessages.some((item) => item.id === incoming.id)) {
          return prevMessages
        }
        if (normalized.direction === 'out') {
          const optimisticIndex = prevMessages.findIndex((item) =>
            matchesOptimisticOutgoingMessage(item, normalized)
          )

          if (optimisticIndex !== -1) {
            const next = [...prevMessages]
            next[optimisticIndex] = normalized
            return next
          }
        }
        return [...prevMessages, normalized]
      })
      return true
    },
    [syncMessages]
  )

  const clearMessages = useCallback(() => {
    fetchRequestIdRef.current += 1
    activeConvIdRef.current = null
    nextCursorRef.current = null
    messagesRef.current = []
    setMessages([])
    setActiveConvId(null)
    setNextCursor(null)
    setLoadingOlderMessages(false)
    setMessagesLoading(false)
  }, [])

  return {
    messages,
    messagesLoading,
    hasMoreMessages: nextCursor !== null,
    loadingOlderMessages,
    fetchMessages,
    loadOlderMessages,
    addMessage,
    addMessages,
    updateMessage,
    replaceMessage,
    removeMessages,
    appendRealtimeMessage,
    clearMessages,
  }
}
