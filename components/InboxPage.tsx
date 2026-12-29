'use client'

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import useSWR, { mutate as globalMutate } from 'swr'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useConfirmDialog } from '@/components/ui/confirm-dialog'
import { toast } from 'sonner'
import { api } from '@/lib/client/api'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { playNotificationSound, showBrowserNotification } from '@/lib/client/sound-manager'

import type { Message, Conversation, OutgoingAttachmentPayload } from '@/lib/types/inbox'
import type { UserStatusEvent, ConversationUpdatedEvent } from '@/lib/types/pusher'
import { LinkModal, CreateLeadModal, ConversationsSidebar, ChatArea, SmsBroadcastModal } from '@/components/inbox'
import type { MessageAttachmentDraft } from '@/components/inbox/ChatArea'
import { ScriptPlayer } from '@/components/inbox/ScriptPlayer'
import {
  useInboxConversations,
  useInboxMessages,
  useInboxTemplates,
  useRealtimeEvents,
} from '@/components/inbox/hooks'

const INBOX_UNREAD_KEY = '/api/inbox/unread-count'
const ME_KEY = '/api/me'
const PERMISSIONS_KEY = '/api/me/permissions'
// Realtime eventlar ketma-ket kelganda unread-count'ni har biri uchun qayta so'ramaymiz.
const UNREAD_REFRESH_DEBOUNCE_MS = 1500
const UNREAD_REFRESH_MAX_WAIT_MS = 5000
// Ochiq chatga yangi xabar kelganda serverda ham o'qilgan deb belgilash (debounce).
const OPEN_CHAT_READ_DEBOUNCE_MS = 1000

interface MeResponse {
  workspace?: {
    id?: string
  }
  user?: {
    id?: string
    isAdmin?: boolean
  }
  membership?: {
    role?: string | null
  }
}

interface PermissionsResponse {
  permissions?: Record<string, Record<string, boolean>>
}

interface RealtimeMessageEvent {
  conversationId: string
  messageId?: string
  message?: {
    id?: string
    text?: string
    mediaType?: string | null
    mediaUrl?: string | null
    mediaGroupId?: string | null
    hasMedia?: boolean
    direction?: 'in' | 'out'
    createdAt?: string
    callType?: Message['callType']
    callDurationSeconds?: Message['callDurationSeconds']
  }
}

interface SendMessagesResponse {
  messages?: Message[]
  message?: Message | null
}

async function meFetcher(url: string): Promise<MeResponse> {
  const res = await fetch(url, { credentials: 'include', cache: 'no-store' })
  if (!res.ok) return {}
  return res.json() as Promise<MeResponse>
}

async function permissionsFetcher(url: string): Promise<PermissionsResponse> {
  const res = await fetch(url, { credentials: 'include', cache: 'no-store' })
  if (!res.ok) throw new Error('Not ok')
  return res.json() as Promise<PermissionsResponse>
}

function toReadCutoffIso(value: string | undefined): string {
  const parsed = value ? Date.parse(value) : Number.NaN
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date().toISOString()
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
  const { confirmAsync } = useConfirmDialog()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [replyText, setReplyText] = useState('')
  const [sending, setSending] = useState(false)
  const [attachments, setAttachments] = useState<MessageAttachmentDraft[]>([])
  const [showLinkModal, setShowLinkModal] = useState(false)
  const [showCreateLeadModal, setShowCreateLeadModal] = useState(false)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const [sourceFilter, setSourceFilter] = useState('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [showInfo, setShowInfo] = useState(false)
  const [manualRefreshing, setManualRefreshing] = useState(false)
  const [showSmsModal, setShowSmsModal] = useState(false)
  const [showScripts, setShowScripts] = useState(false)
  const [userStatusMap, setUserStatusMap] = useState<
    Record<string, { isOnline: boolean; lastSeenAt?: string }>
  >({})
  const [selectedConversationSnapshot, setSelectedConversationSnapshot] =
    useState<Conversation | null>(null)

  const selectedIdRef = useRef<string | null>(null)
  const conversationsRef = useRef<Conversation[]>([])
  const unknownConversationRefreshRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const unreadRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const unreadRefreshFirstRequestedAtRef = useRef<number | null>(null)
  const pendingReadRef = useRef<{ conversationId: string; lastMessageAt: string } | null>(null)
  const pendingReadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const { data: meData } = useSWR<MeResponse>(ME_KEY, meFetcher, {
    revalidateOnFocus: false,
  })
  const { data: permissionsData } = useSWR<PermissionsResponse>(PERMISSIONS_KEY, permissionsFetcher, {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
  })
  const workspaceId = meData?.workspace?.id ?? null
  const isAdmin = Boolean(meData?.user?.isAdmin || meData?.membership?.role === "admin")
  // Workspace inbox kanaliga faqat `inbox:view_all` egalari obuna bo'la oladi (pusher/auth).
  // Qolganlar o'z suhbatlari eventlarini private-user kanalidan oladi.
  const canSubscribeWorkspaceInbox = isAdmin || Boolean(permissionsData?.permissions?.inbox?.view_all)
  const serverProviderFilter = sourceFilter === 'all' ? undefined : sourceFilter

  const {
    conversations,
    availableProviders,
    totalCount,
    unreadConversationCount,
    hasMoreConversations,
    loadingMoreConversations,
    loading: conversationsLoading,
    fetchConversations,
    loadMoreConversations,
    updateConversation,
    applyRealtimeMessage,
    removeConversation,
  } = useInboxConversations({
    includeArchived: showArchived,
    unreadOnly,
    providerFilter: serverProviderFilter,
  })

  const {
    messages,
    messagesLoading,
    hasMoreMessages,
    loadingOlderMessages,
    fetchMessages,
    loadOlderMessages,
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

  const availableSourceOptions = useMemo(
    () => availableProviders,
    [availableProviders]
  )

  useEffect(() => {
    if (sourceFilter === 'all') return
    if (availableSourceOptions.includes(sourceFilter)) return
    setSourceFilter('all')
  }, [availableSourceOptions, sourceFilter])

  const searchableConversations = useMemo(() => {
    const matchesFilters = (item: Conversation) => {
      if (sourceFilter !== 'all') {
        const provider = item.channel?.provider?.trim().toLowerCase() ?? ''
        if (provider !== sourceFilter) return false
      }
      const name = (item.contact?.name || item.externalChatId || '').toLowerCase()
      const deal = (item.deal?.title || '').toLowerCase()
      const query = searchQuery.toLowerCase()
      return name.includes(query) || deal.includes(query)
    }

    const nextConversations = conversations.filter(matchesFilters)
    if (
      selectedConversationSnapshot &&
      selectedConversationSnapshot.id === selectedId &&
      !nextConversations.some((item) => item.id === selectedConversationSnapshot.id) &&
      matchesFilters(selectedConversationSnapshot)
    ) {
      return [selectedConversationSnapshot, ...nextConversations]
    }

    return nextConversations
  }, [conversations, searchQuery, selectedConversationSnapshot, selectedId, sourceFilter])

  const filteredUnreadConversationCount = useMemo(
    () => searchableConversations.filter((item) => item.unreadCount > 0).length,
    [searchableConversations]
  )

  const filteredConversations = useMemo(() => {
    if (!unreadOnly) return searchableConversations
    return searchableConversations.filter((item) => item.unreadCount > 0)
  }, [searchableConversations, unreadOnly])

  useEffect(() => {
    selectedIdRef.current = selectedId
  }, [selectedId])

  useEffect(() => {
    conversationsRef.current = conversations
  }, [conversations])

  useEffect(() => {
    return () => {
      if (unknownConversationRefreshRef.current) {
        clearTimeout(unknownConversationRefreshRef.current)
        unknownConversationRefreshRef.current = null
      }
    }
  }, [])

  const requestUnreadRefresh = useCallback(() => {
    const now = Date.now()
    if (unreadRefreshFirstRequestedAtRef.current === null) {
      unreadRefreshFirstRequestedAtRef.current = now
    }
    const waitedMs = now - unreadRefreshFirstRequestedAtRef.current
    const delayMs = Math.max(0, Math.min(UNREAD_REFRESH_DEBOUNCE_MS, UNREAD_REFRESH_MAX_WAIT_MS - waitedMs))

    if (unreadRefreshTimerRef.current) {
      clearTimeout(unreadRefreshTimerRef.current)
    }
    unreadRefreshTimerRef.current = setTimeout(() => {
      unreadRefreshTimerRef.current = null
      unreadRefreshFirstRequestedAtRef.current = null
      void globalMutate(INBOX_UNREAD_KEY)
    }, delayMs)
  }, [])

  const flushPendingRead = useCallback(async () => {
    const pending = pendingReadRef.current
    if (!pending) return
    // Tab yashirin bo'lsa foydalanuvchi xabarni ko'rmagan — tab ko'ringanda yuboramiz.
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return

    pendingReadRef.current = null
    try {
      const res = await fetchWithCsrf(`/api/inbox/conversations/${pending.conversationId}/read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lastMessageAt: pending.lastMessageAt }),
      })
      if (res.ok) {
        requestUnreadRefresh()
      }
    } catch {
      // vaqtinchalik xatolar — keyingi xabar yoki chat ochilganda qayta sinxronlanadi
    }
  }, [requestUnreadRefresh])

  const scheduleOpenChatRead = useCallback(
    (conversationId: string, messageCreatedAt: string | undefined) => {
      const cutoff = toReadCutoffIso(messageCreatedAt)
      const previous = pendingReadRef.current

      if (previous && previous.conversationId !== conversationId) {
        // Oldingi ochiq chat uchun kutilayotgan o'qishni darhol yuboramiz.
        void flushPendingRead()
      }

      const current = pendingReadRef.current
      const lastMessageAt =
        current &&
        current.conversationId === conversationId &&
        Date.parse(current.lastMessageAt) > Date.parse(cutoff)
          ? current.lastMessageAt
          : cutoff

      pendingReadRef.current = { conversationId, lastMessageAt }
      if (pendingReadTimerRef.current) {
        clearTimeout(pendingReadTimerRef.current)
      }
      pendingReadTimerRef.current = setTimeout(() => {
        pendingReadTimerRef.current = null
        void flushPendingRead()
      }, OPEN_CHAT_READ_DEBOUNCE_MS)
    },
    [flushPendingRead]
  )

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && pendingReadRef.current) {
        void flushPendingRead()
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [flushPendingRead])

  useEffect(() => {
    return () => {
      if (unreadRefreshTimerRef.current) {
        clearTimeout(unreadRefreshTimerRef.current)
        unreadRefreshTimerRef.current = null
      }
      if (pendingReadTimerRef.current) {
        clearTimeout(pendingReadTimerRef.current)
        pendingReadTimerRef.current = null
      }
    }
  }, [])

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
      const previousConversation = conversationsRef.current.find(
        (item) => item.id === event.conversationId
      )
      const hadUnreadBefore = (previousConversation?.unreadCount ?? 0) > 0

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
        if (!unknownConversationRefreshRef.current) {
          unknownConversationRefreshRef.current = setTimeout(() => {
            unknownConversationRefreshRef.current = null
            void fetchConversations({ silent: true })
          }, 250)
        }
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
              mediaGroupId: event.message?.mediaGroupId ?? null,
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
        if (isIncoming) {
          // Lokal 0 qilish yetarli emas — serverda ham o'qilgan deb belgilaymiz,
          // aks holda unreadCount serverda o'sib boradi (sidebar/badge drift).
          scheduleOpenChatRead(currentSelected, event.message?.createdAt)
        }
        window.dispatchEvent(new CustomEvent('inbox:unread-changed'))
        requestUnreadRefresh()
        return
      }

      if (isIncoming) {
        const conversationTitle =
          previousConversation?.contact?.name ||
          previousConversation?.deal?.title ||
          previousConversation?.externalChatId ||
          'Yangi xabar'
        const notificationBody = event.message?.text?.trim() || 'Yangi xabar'

        playNotificationSound(event.conversationId)
        if (typeof document !== 'undefined' && document.hidden) {
          showBrowserNotification(
            conversationTitle,
            notificationBody,
            () => {
              selectedIdRef.current = event.conversationId
              setSelectedId(event.conversationId)
            },
            event.conversationId
          )
        }

        window.dispatchEvent(new CustomEvent('inbox:unread-changed'))
        requestUnreadRefresh()
        return
      }

      if (hadUnreadBefore && existsInList) {
        window.dispatchEvent(new CustomEvent('inbox:unread-changed'))
        requestUnreadRefresh()
      }
    },
    [
      appendRealtimeMessage,
      applyRealtimeMessage,
      fetchConversations,
      fetchMessages,
      requestUnreadRefresh,
      scheduleOpenChatRead,
      selectedId,
      updateConversation,
    ]
  )

  const handleConversationUpdated = useCallback(
    (event: ConversationUpdatedEvent) => {
      if (event.deletedAt || event.blockedAt) {
        removeConversation(event.conversationId)
        if (selectedIdRef.current === event.conversationId) {
          selectedIdRef.current = null
          setSelectedId(null)
          clearMessages()
        }
        window.dispatchEvent(new CustomEvent('inbox:unread-changed'))
        requestUnreadRefresh()
        return
      }

      if (event.archivedAt !== undefined) {
        const shouldRemove =
          (!showArchived && Boolean(event.archivedAt)) ||
          (showArchived && event.archivedAt === null)

        if (shouldRemove) {
          removeConversation(event.conversationId)
          if (selectedIdRef.current === event.conversationId) {
            selectedIdRef.current = null
            setSelectedId(null)
            clearMessages()
          }
        } else {
          updateConversation(event.conversationId, { archivedAt: event.archivedAt })
        }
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
    [clearMessages, removeConversation, requestUnreadRefresh, showArchived, updateConversation]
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
    if (!conv) return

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

  const handleAddAttachments = useCallback((files: FileList | null) => {
    if (!files || files.length === 0) return

    const nextAttachments = Array.from(files).map((file, index) => ({
      id: `${Date.now()}-${index}-${file.name}`,
      file,
    }))

    setAttachments((prev) => [...prev, ...nextAttachments])
  }, [])

  const handleRemoveAttachment = useCallback((attachmentId: string) => {
    setAttachments((prev) => prev.filter((attachment) => attachment.id !== attachmentId))
  }, [])

  useRealtimeEvents({
    onMessageReceived: handleMessageReceived,
    onMessageSent: handleMessageSent,
    onConversationUpdated: handleConversationUpdated,
    onUserStatus: handleUserStatus,
    workspaceId,
    userId: meData?.user?.id ?? null,
    workspaceScopesEnabled: canSubscribeWorkspaceInbox,
  })

  useEffect(() => {
    if (selectedId) {
      let cancelled = false
      const selectedConversationId = selectedId
      const conv = conversationsRef.current.find((item) => item.id === selectedId)
      const useCache = !!conv && (conv.unreadCount ?? 0) === 0
      void fetchMessagesRef.current(selectedId, { useCache }).then(async () => {
        if (cancelled || selectedIdRef.current !== selectedConversationId) {
          return
        }

        if (!conv || (conv.unreadCount ?? 0) <= 0) {
          updateConversationRef.current(selectedConversationId, { unreadCount: 0 })
          window.dispatchEvent(new CustomEvent('inbox:unread-changed'))
          void globalMutate(INBOX_UNREAD_KEY)
          return
        }

        try {
          const res = await fetchWithCsrf(`/api/inbox/conversations/${selectedConversationId}/read`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ lastMessageAt: conv.lastMessageAt ?? null }),
          })
          if (!res.ok || cancelled || selectedIdRef.current !== selectedConversationId) return

          const data = (await res.json().catch(() => ({}))) as { unreadCount?: number }
          const unreadCount = typeof data.unreadCount === 'number' ? data.unreadCount : 0
          updateConversationRef.current(selectedConversationId, { unreadCount })

          if (unreadCount === 0) {
            window.dispatchEvent(new CustomEvent('inbox:unread-changed'))
            void globalMutate(INBOX_UNREAD_KEY)
          }
        } catch {
          // ignore transient read-sync failures
        }
      })

      return () => {
        cancelled = true
      }
    } else {
      clearMessagesRef.current()
    }
  }, [selectedId])

  const handleSendMessage = async () => {
    if (!selectedId || sending) return

    const textToSend = replyText.trim()
    const currentAttachments = [...attachments]
    if (!textToSend && currentAttachments.length === 0) return

    const optimisticCreatedAt = new Date().toISOString()
    const optimisticMediaGroupId =
      currentAttachments.length > 1 ? `outgoing-group-${Date.now()}` : null
    const optimisticMessages: Message[] =
      currentAttachments.length > 0
        ? currentAttachments.map((attachment, index) => ({
            id: `temp-${Date.now()}-${index}`,
            direction: 'out',
            text: index === 0 ? textToSend : '',
            status: 'pending',
            createdAt: optimisticCreatedAt,
            mediaUrl: `pending:${attachment.file.name}`,
            mediaType: attachment.file.type || 'application/octet-stream',
            mediaGroupId: optimisticMediaGroupId,
            externalMessageId: null,
          }))
        : [{
            id: `temp-${Date.now()}`,
            direction: 'out',
            text: textToSend,
            status: 'pending',
            createdAt: optimisticCreatedAt,
            mediaUrl: null,
            mediaType: null,
            mediaGroupId: null,
            externalMessageId: null,
          }]

    optimisticMessages.forEach((message) => addMessage(message))
    setReplyText('')
    setAttachments([])
    setSending(true)

    try {
      const uploadedAttachments: OutgoingAttachmentPayload[] = []
      for (const attachment of currentAttachments) {
        const uploaded = await api.upload.file(attachment.file)
        uploadedAttachments.push({
          url: uploaded.url,
          mediaType: attachment.file.type || 'application/octet-stream',
          fileName: attachment.file.name,
        })
      }

      const res = await fetchWithCsrf(`/api/inbox/conversations/${selectedId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: textToSend || undefined,
          attachments: uploadedAttachments,
        }),
      })

      if (res.ok) {
        const data = (await res.json()) as SendMessagesResponse
        const createdMessages = Array.isArray(data.messages)
          ? data.messages
          : data.message
            ? [data.message]
            : []

        optimisticMessages.forEach((optimisticMessage, index) => {
          const createdMessage = createdMessages[index]
          if (createdMessage) {
            replaceMessage(optimisticMessage.id, createdMessage)
            return
          }
          updateMessage(optimisticMessage.id, { status: 'failed' })
        })

        const lastConversationMessage =
          createdMessages[createdMessages.length - 1] ?? createdMessages[0] ?? null
        updateConversation(selectedId, {
          unreadCount: 0,
          lastMessage: lastConversationMessage ?? undefined,
          lastMessageAt: lastConversationMessage?.createdAt ?? optimisticCreatedAt,
        })
        void globalMutate(INBOX_UNREAD_KEY)
      } else {
        setAttachments(currentAttachments)
        optimisticMessages.forEach((optimisticMessage) => {
          updateMessage(optimisticMessage.id, { status: 'failed' })
        })
        const data = await res.json().catch(() => ({}))
        toast.error(data.error || 'Xabar yuborishda xatolik')
      }
    } catch {
      setAttachments(currentAttachments)
      optimisticMessages.forEach((optimisticMessage) => {
        updateMessage(optimisticMessage.id, { status: 'failed' })
      })
      toast.error('Xabar yuborishda xatolik')
    } finally {
      setSending(false)
    }
  }

  const handleConversationAction = async (
    conversationId: string,
    action: 'archive' | 'unarchive' | 'delete' | 'block'
  ) => {
    if (action === 'delete') {
      const confirmed = await confirmAsync({
        title: "Chatni o'chirish",
        message: "Ushbu chatni o'chirishni xohlaysizmi?",
        confirmLabel: "O'chirish",
        cancelLabel: "Bekor qilish",
        variant: "destructive",
      })
      if (!confirmed) return

      try {
        const res = await fetchWithCsrf(`/api/inbox/conversations/${conversationId}`, { method: 'DELETE' })
        if (res.ok) {
          toast.success("Chat o'chirildi")
          removeConversation(conversationId)
          window.dispatchEvent(new CustomEvent('inbox:unread-changed'))
          void globalMutate(INBOX_UNREAD_KEY)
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
        if (action === 'block') {
          toast.success('Kontakt bloklandi')
        } else if (action === 'archive') {
          toast.success('Chat arxivlandi')
        } else {
          toast.success('Chat arxivdan chiqarildi')
        }

        const shouldRemoveFromCurrentList =
          action === 'block' ||
          (action === 'archive' && !showArchived) ||
          (action === 'unarchive' && showArchived)

        if (shouldRemoveFromCurrentList) {
          removeConversation(conversationId)
          if (selectedId === conversationId) {
            selectedIdRef.current = null
            setSelectedId(null)
            clearMessages()
          }
        } else {
          await fetchConversations({ silent: true })
        }

        window.dispatchEvent(new CustomEvent('inbox:unread-changed'))
        void globalMutate(INBOX_UNREAD_KEY)
      } else {
        const data = await res.json().catch(() => ({}))
        toast.error(data.error || 'Amalni bajarishda xatolik')
      }
    } catch {
      toast.error('Amalni bajarishda xatolik')
    }
  }

  const handleShowAllConversations = useCallback(() => {
    setShowArchived(false)
    setUnreadOnly(false)
  }, [])

  const handleShowUnreadConversations = useCallback(() => {
    setShowArchived(false)
    setUnreadOnly(true)
  }, [])

  const handleShowArchivedConversations = useCallback(() => {
    setShowArchived(true)
    setUnreadOnly(false)
  }, [])

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,color-mix(in_oklab,var(--primary)_12%,transparent),transparent_34%),radial-gradient(circle_at_bottom_right,color-mix(in_oklab,var(--foreground)_8%,transparent),transparent_32%)]" />
      <TooltipProvider delayDuration={0}>
        <div className="relative flex h-full w-full">
          <div className="relative flex min-h-0 w-full overflow-hidden rounded-2xl border border-border/70 bg-neutral-50 shadow-sm backdrop-blur-[28px] backdrop-saturate-200 supports-backdrop-filter:bg-neutral-50 dark:bg-neutral-900/55">
            <div className="relative flex min-h-0 w-full min-w-0 flex-row">
              <ConversationsSidebar
                conversations={filteredConversations}
                totalCount={searchQuery ? searchableConversations.length : totalCount}
                unreadCount={searchQuery ? filteredUnreadConversationCount : unreadConversationCount}
                hasMoreConversations={hasMoreConversations}
                loadingMoreConversations={loadingMoreConversations}
                selectedId={selectedId}
                loading={manualRefreshing || conversationsLoading}
                searchQuery={searchQuery}
                unreadOnly={unreadOnly}
                showArchived={showArchived}
                sourceFilter={sourceFilter}
                sourceOptions={availableSourceOptions}
                onSelectConversation={handleSelectConversation}
                onSearchChange={setSearchQuery}
                onSourceFilterChange={setSourceFilter}
                onShowAll={handleShowAllConversations}
                onShowUnread={handleShowUnreadConversations}
                onShowArchived={handleShowArchivedConversations}
                onRefresh={handleManualRefresh}
                onOpenSms={() => setShowSmsModal(true)}
                showSms={isAdmin}
                onLoadMoreConversations={() => {
                  void loadMoreConversations()
                }}
                onAction={handleConversationAction}
                contactStatusByExternalId={userStatusMap}
              />

              <div className="flex min-h-0 min-w-0 flex-1 bg-neutral-50/24 dark:bg-neutral-950/24">
                <ChatArea
                  conversation={activeConversation}
                  messages={messages}
                  messagesLoading={messagesLoading}
                  hasMoreMessages={hasMoreMessages}
                  loadingOlderMessages={loadingOlderMessages}
                  replyText={replyText}
                  sending={sending}
                  showInfo={showInfo}
                  templates={templates}
                  filteredTemplates={filteredTemplates}
                  attachments={attachments}
                  onReplyChange={setReplyText}
                  onSend={handleSendMessage}
                  onLoadOlderMessages={() => {
                    void loadOlderMessages()
                  }}
                  onToggleInfo={() => setShowInfo(!showInfo)}
                  showScripts={showScripts}
                  onToggleScripts={() => setShowScripts(!showScripts)}
                  onLinkClick={() => setShowLinkModal(true)}
                  onCreateLead={() => setShowCreateLeadModal(true)}
                  onDelete={() => selectedId && handleConversationAction(selectedId, 'delete')}
                  onArchive={() =>
                    selectedId &&
                    handleConversationAction(
                      selectedId,
                      activeConversation?.archivedAt ? 'unarchive' : 'archive'
                    )
                  }
                  onBlock={() => selectedId && handleConversationAction(selectedId, 'block')}
                  contactStatusOverride={selectedConversationStatus}
                  onMarkAsRead={handleMarkAsRead}
                  onAddAttachments={handleAddAttachments}
                  onRemoveAttachment={handleRemoveAttachment}
                />
              </div>

              {/* Sales Script Player panel */}
              {showScripts && (
                <div className="hidden w-[280px] shrink-0 lg:block">
                  <ScriptPlayer onClose={() => setShowScripts(false)} />
                </div>
              )}
            </div>
          </div>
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
              conversation={activeConversation ?? null}
              onCreated={() => {
                void fetchConversations()
                void fetchMessages(selectedId)
              }}
            />
          </>
        )}

        <SmsBroadcastModal
          open={showSmsModal}
          onOpenChange={setShowSmsModal}
          templates={templates}
          isAdmin={isAdmin}
        />
      </TooltipProvider>
    </div>
  )
}
