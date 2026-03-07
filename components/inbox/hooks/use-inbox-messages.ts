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

export function useInboxMessages() {
  const [messages, setMessages] = useState<Message[]>([])
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [activeConvId, setActiveConvId] = useState<string | null>(null)
  const cacheRef = useRef<Record<string, Message[]>>({})
  const messagesRef = useRef<Message[]>([])
  const activeConvIdRef = useRef<string | null>(null)

  const key = useMemo(
    () => (activeConvId ? `/api/inbox/conversations/${activeConvId}/messages` : null),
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
    (convId: string | null, nextMessages: Message[]) => {
      if (!convId) return

      saveCache(convId, nextMessages)
      void mutate(
        (prev) =>
          prev
            ? { ...prev, messages: nextMessages }
            : { messages: nextMessages, nextCursor: null },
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
    saveCache(activeConvId, data.messages)
    setMessages(data.messages)
    setMessagesLoading(false)
  }, [activeConvId, data?.messages, saveCache])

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
      const useCache = opts?.useCache ?? false
      const cached = useCache ? loadCache(convId) : undefined
      const hasCachedData = Boolean(useCache && cached)
      const currentActiveConvId = activeConvIdRef.current

      activeConvIdRef.current = convId
      setActiveConvId(convId)
      if (hasCachedData && cached) {
        messagesRef.current = cached
        setMessages(cached)
        setMessagesLoading(false)
      }

      if (!opts?.silent && !hasCachedData) setMessagesLoading(true)

      try {
        // Bir xil chatda qolgan bo'lsak, darhol revalidate qilamiz.
        if (currentActiveConvId === convId) {
          const next = await mutate()
          if (next?.messages) {
            messagesRef.current = next.messages
            saveCache(convId, next.messages)
            setMessages(next.messages)
          }
        }
        return { success: true }
      } catch (err) {
        console.warn('[InboxPage] Xabarlarni yuklashda xatolik:', err)
        if (!opts?.silent) toast.error("Xabarlarni yuklashda xatolik")
        return { success: false }
      } finally {
        if (!opts?.silent) setMessagesLoading(false)
      }
    },
    [loadCache, mutate, saveCache]
  )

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
      if (!activeConvId || activeConvId !== conversationId) return false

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
    [activeConvId, syncMessages]
  )

  const clearMessages = useCallback(() => {
    activeConvIdRef.current = null
    messagesRef.current = []
    setMessages([])
    setActiveConvId(null)
    setMessagesLoading(false)
  }, [])

  return {
    messages,
    messagesLoading,
    fetchMessages,
    addMessage,
    addMessages,
    updateMessage,
    replaceMessage,
    removeMessages,
    appendRealtimeMessage,
    clearMessages,
  }
}
