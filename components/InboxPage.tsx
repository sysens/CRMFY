'use client'

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import useSWR, { mutate as globalMutate } from 'swr'
import { TooltipProvider } from '@/components/ui/tooltip'
import { toast } from 'sonner'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'

import type { Message, Conversation } from '@/lib/types/inbox'
import type { UserStatusEvent, ConversationUpdatedEvent } from '@/lib/types/pusher'
import { LinkModal, CreateLeadModal, ConversationsSidebar, ChatArea } from '@/components/inbox'
import {
  useInboxConversations,
  useInboxMessages,
  useInboxTemplates,
  useRealtimeEvents,
} from '@/components/inbox/hooks'

const INBOX_UNREAD_KEY = '/api/inbox/unread-count'
const ME_KEY = '/api/me'

interface MeResponse {
  workspace?: {
    id?: string
  }
}

interface RealtimeMessageEvent {
  conversationId: string
  messageId?: string
  message?: {
    id?: string
    text?: string
    mediaType?: string | null
    mediaUrl?: string | null
    hasMedia?: boolean
    direction?: 'in' | 'out'
    createdAt?: string
    callType?: Message['callType']
    callDurationSeconds?: Message['callDurationSeconds']
  }
}

async function meFetcher(url: string): Promise<MeResponse> {
  const res = await fetch(url, { credentials: 'include', cache: 'no-store' })
  if (!res.ok) return {}
  return res.json() as Promise<MeResponse>
}

function normalizeTelegramStatusKey(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return ''
  const unsigned = trimmed.startsWith('-') ? trimmed.slice(1) : trimmed
  const digitsOnly = unsigned.replace(/\D/g, '')
  if (digitsOnly.startsWith('100') && digitsOnly.length > 3) {
    return digitsOnly.slice(3)
  }
  return digitsOnly || unsigned
}

function buildTelegramStatusKeys(value: string): string[] {
  const raw = value.trim()
  const normalized = normalizeTelegramStatusKey(raw)
  const keys = new Set<string>()
  if (raw) keys.add(raw)
  if (normalized) {
    keys.add(normalized)
    keys.add(`-${normalized}`)
    keys.add(`100${normalized}`)
    keys.add(`-100${normalized}`)
  }
  return Array.from(keys)
}

export function InboxPage() {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [replyText, setReplyText] = useState('')
  const [sending, setSending] = useState(false)
  const [showLinkModal, setShowLinkModal] = useState(false)
  const [showCreateLeadModal, setShowCreateLeadModal] = useState(false)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [showInfo, setShowInfo] = useState(false)
  const [manualRefreshing, setManualRefreshing] = useState(false)
  const [userStatusMap, setUserStatusMap] = useState<
    Record<string, { isOnline: boolean; lastSeenAt?: string }>
  >({})
  const [selectedConversationSnapshot, setSelectedConversationSnapshot] =
    useState<Conversation | null>(null)

  const selectedIdRef = useRef<string | null>(null)
  const conversationsRef = useRef<Conversation[]>([])

  const { data: meData } = useSWR<MeResponse>(ME_KEY, meFetcher, {
    revalidateOnFocus: false,
  })
  const workspaceId = meData?.workspace?.id ?? null

  const {
    conversations,
    loading: conversationsLoading,
    fetchConversations,
    updateConversation,
    applyRealtimeMessage,
    removeConversation,
  } = useInboxConversations({ unreadOnly })

  const {
    messages,
    messagesLoading,
    fetchMessages,
    addMessage,
    updateMessage,
    replaceMessage,
    appendRealtimeMessage,
    clearMessages,
  } = useInboxMessages()
  const fetchMessagesRef = useRef(fetchMessages)
  const updateConversationRef = useRef(updateConversation)
  const clearMessagesRef = useRef(clearMessages)

  const { templates, filterTemplates } = useInboxTemplates()

  const selectedConversation = useMemo(
    () => conversations.find((item) => item.id === selectedId),
    [conversations, selectedId]
  )

  useEffect(() => {
    if (selectedConversation) {
      setSelectedConversationSnapshot(selectedConversation)
    }
  }, [selectedConversation])

  useEffect(() => {
    if (!selectedId) {
      setSelectedConversationSnapshot(null)
    }
  }, [selectedId])

  const activeConversation = useMemo(() => {
    if (selectedConversation) return selectedConversation
    if (selectedConversationSnapshot?.id === selectedId) return selectedConversationSnapshot
    return undefined
  }, [selectedConversation, selectedConversationSnapshot, selectedId])

  const filteredTemplates = useMemo(
    () => filterTemplates(replyText),
    [filterTemplates, replyText]
  )

  const filteredConversations = useMemo(() => {
    return conversations.filter((item) => {
      if (unreadOnly && item.unreadCount === 0) return false
      const name = (item.contact?.name || item.externalChatId || '').toLowerCase()
      const deal = (item.deal?.title || '').toLowerCase()
      const query = searchQuery.toLowerCase()
      return name.includes(query) || deal.includes(query)
    })
  }, [conversations, searchQuery, unreadOnly])

  useEffect(() => {
    selectedIdRef.current = selectedId
  }, [selectedId])

  useEffect(() => {
    conversationsRef.current = conversations
  }, [conversations])

  useEffect(() => {
    fetchMessagesRef.current = fetchMessages
  }, [fetchMessages])

  useEffect(() => {
    updateConversationRef.current = updateConversation
  }, [updateConversation])

  useEffect(() => {
    clearMessagesRef.current = clearMessages
  }, [clearMessages])

  const handleSelectConversation = useCallback((id: string) => {
    // Realtime event kelishi state'dan oldin bo'lishi mumkin, ref'ni darhol yangilaymiz.
    selectedIdRef.current = id
    setSelectedId(id)
  }, [])

  const handleManualRefresh = useCallback(async () => {
    setManualRefreshing(true)
    try {
      await fetchConversations({ silent: true })
    } finally {
      setManualRefreshing(false)
    }
  }, [fetchConversations])

  const handleMessageReceived = useCallback(
    (event: RealtimeMessageEvent) => {
      const currentSelected = selectedIdRef.current ?? selectedId
      const direction = event.message?.direction === 'out' ? 'out' : 'in'
      const isIncoming = direction === 'in'

      const existsInList = applyRealtimeMessage({
        conversationId: event.conversationId,
        isIncoming,
        selectedConversationId: currentSelected,
        message: event.message
          ? {
              id: event.message.id ?? event.messageId,
              text: event.message.text,
              direction,
              createdAt: event.message.createdAt,
            }
          : undefined,
      })

      if (!existsInList) {
        // Unknown conversation eventlar listni "sakratmasligi" uchun
        // bu yerda avtomatik full refetch qilmaymiz.
      }

      if (currentSelected && currentSelected === event.conversationId) {
        const realtimeMessageId = event.message?.id ?? event.messageId
        if (realtimeMessageId) {
            const appended = appendRealtimeMessage(currentSelected, {
              id: realtimeMessageId,
              direction,
              text: event.message?.text,
              mediaType: event.message?.mediaType ?? null,
              mediaUrl: event.message?.mediaUrl ?? null,
              createdAt: event.message?.createdAt,
              callType: event.message?.callType ?? null,
              callDurationSeconds: event.message?.callDurationSeconds ?? null,
            })

          // Fallback: realtime payload yetarli bo'lmaganda (masalan media bor, lekin mediaUrl yo'q)gina qayta fetch qilamiz.
          if (!appended || (event.message?.hasMedia && !event.message?.mediaUrl)) {
            void fetchMessages(currentSelected, { silent: true })
          }
        } else {
          void fetchMessages(currentSelected, { silent: true })
        }

        updateConversation(currentSelected, { unreadCount: 0 })
        window.dispatchEvent(new CustomEvent('inbox:unread-changed'))
        void globalMutate(INBOX_UNREAD_KEY)
        return
      }

      if (isIncoming) {
        window.dispatchEvent(new CustomEvent('inbox:unread-changed'))
        void globalMutate(INBOX_UNREAD_KEY)
      }
    },
    [
      appendRealtimeMessage,
      applyRealtimeMessage,
      fetchConversations,
      fetchMessages,
      selectedId,
      updateConversation,
    ]
  )

  const handleConversationUpdated = useCallback(
    (event: ConversationUpdatedEvent) => {
      if (event.deletedAt || event.archivedAt || event.blockedAt) {
        removeConversation(event.conversationId)
        if (selectedIdRef.current === event.conversationId) {
          selectedIdRef.current = null
          setSelectedId(null)
          clearMessages()
        }
        window.dispatchEvent(new CustomEvent('inbox:unread-changed'))
        void globalMutate(INBOX_UNREAD_KEY)
        return
      }

      const patch: Partial<Conversation> = {}
      if (typeof event.unreadCount === 'number') {
        patch.unreadCount =
          selectedIdRef.current === event.conversationId ? 0 : event.unreadCount
      }

      if (Object.keys(patch).length > 0) {
        updateConversation(event.conversationId, patch)
      }
    },
    [clearMessages, removeConversation, updateConversation]
  )

  const handleMessageSent = useCallback(
    (messageId: string, status: 'sent' | 'read' | 'failed') => {
      updateMessage(messageId, { status })
    },
    [updateMessage]
  )

  const handleUserStatus = useCallback((event: UserStatusEvent) => {
    const lastSeenAt =
      typeof event.lastSeen === 'number'
        ? new Date(event.lastSeen * 1000).toISOString()
        : undefined

    const keys = buildTelegramStatusKeys(String(event.userId || ''))
    if (keys.length === 0) return

    setUserStatusMap((prev) => {
      const next = { ...prev }
      for (const key of keys) {
        next[key] = {
          isOnline: Boolean(event.isOnline),
          lastSeenAt,
        }
      }
      return next
    })
  }, [])

  const selectedConversationStatus = useMemo(() => {
    if (!activeConversation) return undefined
    const keys = buildTelegramStatusKeys(activeConversation.externalChatId)
    for (const key of keys) {
      const status = userStatusMap[key]
      if (status) return status
    }
    return undefined
  }, [activeConversation, userStatusMap])

  const handleMarkAsRead = useCallback(async () => {
    const conv = activeConversation
    if (!conv || conv.channel?.provider !== 'telegram') return

    try {
      const res = await fetchWithCsrf(`/api/inbox/conversations/${conv.id}/read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lastMessageAt: conv.lastMessageAt ?? null }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        toast.error(data.error || "O'qilgan sifatida belgilashda xatolik")
        return
      }
      const data = (await res.json().catch(() => ({}))) as { unreadCount?: number }
      const unreadCount = typeof data.unreadCount === 'number' ? data.unreadCount : 0

      updateConversation(conv.id, { unreadCount })
      if (unreadCount === 0) {
        window.dispatchEvent(new CustomEvent('inbox:unread-changed'))
        void globalMutate(INBOX_UNREAD_KEY)
      }
    } catch {
      toast.error("O'qilgan sifatida belgilashda xatolik")
    }
  }, [activeConversation, updateConversation])

  useRealtimeEvents({
    onMessageReceived: handleMessageReceived,
    onMessageSent: handleMessageSent,
    onConversationUpdated: handleConversationUpdated,
    onUserStatus: handleUserStatus,
    workspaceId,
  })

  useEffect(() => {
    if (selectedId) {
      const conv = conversationsRef.current.find((item) => item.id === selectedId)
      const useCache = !!conv && (conv.unreadCount ?? 0) === 0
      void fetchMessagesRef.current(selectedId, { useCache }).then(async () => {
        if (!conv || (conv.unreadCount ?? 0) <= 0) {
          updateConversationRef.current(selectedId, { unreadCount: 0 })
          window.dispatchEvent(new CustomEvent('inbox:unread-changed'))
          void globalMutate(INBOX_UNREAD_KEY)
          return
        }

        try {
          const res = await fetchWithCsrf(`/api/inbox/conversations/${selectedId}/read`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ lastMessageAt: conv.lastMessageAt ?? null }),
          })
          if (!res.ok) return

          const data = (await res.json().catch(() => ({}))) as { unreadCount?: number }
          const unreadCount = typeof data.unreadCount === 'number' ? data.unreadCount : 0
          updateConversationRef.current(selectedId, { unreadCount })

          if (unreadCount === 0) {
            window.dispatchEvent(new CustomEvent('inbox:unread-changed'))
            void globalMutate(INBOX_UNREAD_KEY)
          }
        } catch {
          // ignore transient read-sync failures
        }
      })
    } else {
      clearMessagesRef.current()
    }
  }, [selectedId])

  const handleSendMessage = async () => {
    if (!selectedId || !replyText.trim() || sending) return

    const textToSend = replyText.trim()
    const tempId = `temp-${Date.now()}`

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
    }

    addMessage(optimisticMessage)
    setReplyText('')
    setSending(true)

    try {
      const res = await fetchWithCsrf(`/api/inbox/conversations/${selectedId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: textToSend }),
      })

      if (res.ok) {
        const data = await res.json()
        replaceMessage(tempId, data.message)
        updateConversation(selectedId, {
          unreadCount: 0,
          lastMessage: data.message,
          lastMessageAt: data.message.createdAt,
        })
        void globalMutate(INBOX_UNREAD_KEY)
      } else {
        updateMessage(tempId, { status: 'failed' })
        const data = await res.json().catch(() => ({}))
        toast.error(data.error || 'Xabar yuborishda xatolik')
      }
    } catch {
      updateMessage(tempId, { status: 'failed' })
      toast.error('Xabar yuborishda xatolik')
    } finally {
      setSending(false)
    }
  }

  const handleConversationAction = async (
    conversationId: string,
    action: 'archive' | 'delete' | 'block'
  ) => {
    if (action === 'delete') {
      const confirmed = window.confirm("Ushbu chatni o'chirishni xohlaysizmi?")
      if (!confirmed) return

      try {
        const res = await fetchWithCsrf(`/api/inbox/conversations/${conversationId}`, { method: 'DELETE' })
        if (res.ok) {
          toast.success("Chat o'chirildi")
          removeConversation(conversationId)
          if (selectedId === conversationId) {
            selectedIdRef.current = null
            setSelectedId(null)
            clearMessages()
          }
        }
      } catch {
        toast.error("Chatni o'chirishda xatolik")
      }
      return
    }

    try {
      const res = await fetchWithCsrf(`/api/inbox/conversations/${conversationId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      })

      if (res.ok) {
        toast.success(action === 'archive' ? 'Chat arxivlandi' : 'Kontakt bloklandi')
        removeConversation(conversationId)
        if (selectedId === conversationId) {
          selectedIdRef.current = null
          setSelectedId(null)
          clearMessages()
        }
      } else {
        const data = await res.json().catch(() => ({}))
        toast.error(data.error || 'Amalni bajarishda xatolik')
      }
    } catch {
      toast.error('Amalni bajarishda xatolik')
    }
  }

  return (
    <div className="fixed top-16! inset-0 lg:inset-y-0 lg:left-20 lg:right-0 bg-background flex overflow-hidden z-40">
      <TooltipProvider delayDuration={0}>
        <div className="flex-1 flex flex-row min-h-0 w-full">
          <ConversationsSidebar
            conversations={filteredConversations}
            selectedId={selectedId}
            loading={manualRefreshing || conversationsLoading}
            searchQuery={searchQuery}
            unreadOnly={unreadOnly}
            onSelectConversation={handleSelectConversation}
            onSearchChange={setSearchQuery}
            onToggleUnread={setUnreadOnly}
            onRefresh={handleManualRefresh}
            onAction={handleConversationAction}
            contactStatusByExternalId={userStatusMap}
          />

          <ChatArea
            conversation={activeConversation}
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
            contactStatusOverride={selectedConversationStatus}
            onMarkAsRead={handleMarkAsRead}
          />
        </div>

        {selectedId && (
          <>
            <LinkModal
              open={showLinkModal}
              onClose={() => setShowLinkModal(false)}
              conversationId={selectedId}
              onLinked={() => {
                void fetchConversations()
                void fetchMessages(selectedId)
              }}
            />
            <CreateLeadModal
              open={showCreateLeadModal}
              onClose={() => setShowCreateLeadModal(false)}
              conversationId={selectedId}
              onCreated={() => {
                void fetchConversations()
                void fetchMessages(selectedId)
              }}
            />
          </>
        )}
      </TooltipProvider>
    </div>
  )
}
