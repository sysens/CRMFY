'use client'

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import useSWR, { mutate as globalMutate } from 'swr'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useConfirmDialog } from '@/components/ui/confirm-dialog'
import { toast } from 'sonner'
import { api, ApiError } from '@/lib/client/api'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { useDebounce } from '@/lib/client/hooks'
import { useRealtimeConnection } from '@/lib/client/use-pusher'
import { cn } from '@/lib/utils'
import { playNotificationSound, showBrowserNotification } from '@/lib/client/sound-manager'

import { getUploadFileError, MAX_MESSAGE_ATTACHMENTS } from '@/lib/shared/upload-policy'
import type { Message, Conversation, OutgoingAttachmentPayload, Template } from '@/lib/types/inbox'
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
const SEARCH_DEBOUNCE_MS = 400
const SEND_FAILED = "Xabar yuborilmadi. Birozdan keyin qayta urinib ko'ring."
const SEND_FAILED_OFFLINE = "Xabar yuborilmadi. Internet aloqasini tekshirib, qayta urinib ko'ring."

interface ReplyDraft {
  text: string
  attachments: MessageAttachmentDraft[]
}

const EMPTY_DRAFT: ReplyDraft = { text: '', attachments: [] }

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
  /** Bloklangan chatning xabari: ovoz va bildirishnoma chiqmaydi */
  muted?: boolean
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
  if (!res.ok) throw new Error('Not ok')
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
  const router = useRouter()
  const requestedChatId = useSearchParams()?.get('id') ?? null
  const [selectedId, setSelectedId] = useState<string | null>(null)
  // Har bir chatning o'z qoralamasi bor, aks holda matn boshqa mijozga ketib qolishi mumkin.
  const [drafts, setDrafts] = useState<Record<string, ReplyDraft>>({})
  const [sending, setSending] = useState(false)
  const [showLinkModal, setShowLinkModal] = useState(false)
  const [showCreateLeadModal, setShowCreateLeadModal] = useState(false)
  const [unreadTab, setUnreadTab] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const [showBlocked, setShowBlocked] = useState(false)
  // Arxiv yoki bloklanganlar yopilganda avval tanlangan yorliq qaytadi
  const unreadOnly = unreadTab && !showArchived && !showBlocked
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
  const openChatLastMessageRef = useRef<{ conversationId: string; messageId: string | null } | null>(null)

  const { text: replyText, attachments } = (selectedId ? drafts[selectedId] : undefined) ?? EMPTY_DRAFT
  const updateDraft = useCallback(
    (conversationId: string, updater: (draft: ReplyDraft) => ReplyDraft) => {
      setDrafts((prev) => ({ ...prev, [conversationId]: updater(prev[conversationId] ?? EMPTY_DRAFT) }))
    },
    []
  )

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
  const canCreateLead = permissionsData?.permissions?.leads?.create !== false
  const canCreateDeal = permissionsData?.permissions?.deals?.create !== false
  const canEditChat = permissionsData?.permissions?.inbox?.edit !== false
  const canDeleteChat = permissionsData?.permissions?.inbox?.delete !== false
  const serverProviderFilter = sourceFilter === 'all' ? undefined : sourceFilter
  const isSearching = searchQuery.trim() !== ''
  const debouncedSearch = useDebounce(searchQuery.trim(), SEARCH_DEBOUNCE_MS)

  const {
    conversations,
    availableProviders,
    totalCount,
    unreadConversationCount,
    hasMoreConversations,
    loadingMoreConversations,
    loading: conversationsLoading,
    loaded: conversationsLoaded,
    fetchConversations,
    loadMoreConversations,
    updateConversation,
    updateLastMessageStatus,
    applyRealtimeMessage,
    removeConversation,
  } = useInboxConversations({
    includeArchived: showArchived,
    blockedOnly: showBlocked,
    unreadOnly,
    providerFilter: serverProviderFilter,
    search: debouncedSearch,
  })

  const {
    messages,
    messagesLoading,
    messagesFailed,
    hasMoreMessages,
    loadingOlderMessages,
    fetchMessages,
    loadOlderMessages,
    addMessage,
    updateMessage,
    replaceMessage,
    removeMessages,
    appendRealtimeMessage,
    clearMessages,
  } = useInboxMessages()
  const [openChatAttempt, setOpenChatAttempt] = useState(0)
  const messagesRef = useRef(messages)
  const fetchMessagesRef = useRef(fetchMessages)
  const updateConversationRef = useRef(updateConversation)
  const clearMessagesRef = useRef(clearMessages)

  const { isConnected: realtimeConnected } = useRealtimeConnection()
  const { templates, filterTemplates } = useInboxTemplates()

  const selectedConversation = useMemo(
    () => conversations.find((item) => item.id === selectedId),
    [conversations, selectedId]
  )

  // Ochiq chat ro'yxatdan chiqib ketsa ham (filtr, keyingi sahifa) oxirgi ko'ringan holati saqlanadi
  const nextSnapshot = selectedId ? selectedConversation ?? selectedConversationSnapshot : null
  if (nextSnapshot !== selectedConversationSnapshot) setSelectedConversationSnapshot(nextSnapshot)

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

  // Ro'yxat yuklanmaguncha (yoki yuklash xato bersa) manbalar noma'lum, filtrni tashlab yubormaymiz.
  if (sourceFilter !== 'all' && conversationsLoaded && !availableSourceOptions.includes(sourceFilter)) {
    setSourceFilter('all')
  }

  const searchableConversations = useMemo(() => {
    const matchesFilters = (item: Conversation) =>
      sourceFilter === 'all' || item.channel?.provider?.trim().toLowerCase() === sourceFilter

    const nextConversations = conversations.filter(matchesFilters)
    if (
      selectedConversationSnapshot &&
      selectedConversationSnapshot.id === selectedId &&
      !isSearching &&
      Boolean(selectedConversationSnapshot.blockedAt) === showBlocked &&
      (showBlocked || Boolean(selectedConversationSnapshot.archivedAt) === showArchived) &&
      !nextConversations.some((item) => item.id === selectedConversationSnapshot.id) &&
      matchesFilters(selectedConversationSnapshot)
    ) {
      return [selectedConversationSnapshot, ...nextConversations]
    }

    return nextConversations
  }, [conversations, isSearching, selectedConversationSnapshot, selectedId, showArchived, showBlocked, sourceFilter])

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
        // Tab yashirin payt kelgan xabarlar ro'yxatda o'qilmagan bo'lib turadi
        const data = (await res.json().catch(() => ({}))) as { unreadCount?: number }
        updateConversationRef.current(pending.conversationId, { unreadCount: data.unreadCount ?? 0 })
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
    messagesRef.current = messages
  }, [messages])

  useEffect(() => {
    fetchMessagesRef.current = fetchMessages
  }, [fetchMessages])

  useEffect(() => {
    updateConversationRef.current = updateConversation
  }, [updateConversation])

  useEffect(() => {
    clearMessagesRef.current = clearMessages
  }, [clearMessages])

  // Realtime ulanmaganda yangi xabarni faqat chatlar ro'yxatining polling'i ko'rsatadi, ochiq chatni ham yangilaymiz.
  useEffect(() => {
    if (!selectedConversation) return
    const { id, lastMessage, lastMessageAt, unreadCount } = selectedConversation
    const messageId = lastMessage?.id ?? null
    const previous = openChatLastMessageRef.current
    openChatLastMessageRef.current = { conversationId: id, messageId }
    if (!messageId || previous?.conversationId !== id || previous.messageId === messageId) return

    // Realtime'siz oxirgi xabar o'zimizniki bo'lsa ham, undan oldin mijoz yozgan bo'lishi mumkin.
    if (!realtimeConnected || !messagesRef.current.some((message) => message.id === messageId)) {
      void fetchMessagesRef.current(id, { silent: true })
    }
    if (unreadCount > 0) {
      if (!document.hidden) updateConversationRef.current(id, { unreadCount: 0 })
      scheduleOpenChatRead(id, lastMessageAt ?? undefined)
    }
  }, [realtimeConnected, scheduleOpenChatRead, selectedConversation])

  const handleSelectConversation = useCallback((id: string) => {
    // Realtime event kelishi state'dan oldin bo'lishi mumkin, ref'ni darhol yangilaymiz.
    selectedIdRef.current = id
    setSelectedId(id)
  }, [])

  const handleCloseConversation = useCallback(() => {
    selectedIdRef.current = null
    setSelectedId(null)
  }, [])

  // Bildirishnoma havolasi: /inbox?id=... Manzil tozalanadi, shunda o'sha havola keyin yana ishlaydi.
  const [handledChatId, setHandledChatId] = useState<string | null>(null)
  if (requestedChatId !== handledChatId) {
    setHandledChatId(requestedChatId)
    if (requestedChatId) setSelectedId(requestedChatId)
  }
  useEffect(() => {
    if (requestedChatId) router.replace('/inbox')
  }, [requestedChatId, router])

  const loadConversationSnapshot = useCallback(async (id: string) => {
    const res = await fetch(`/api/inbox/conversations/${id}`, { credentials: 'include', cache: 'no-store' }).catch(
      () => null
    )
    const data = (await res?.json().catch(() => null)) as { conversation?: Conversation } | null | undefined
    if (!res?.ok || !data?.conversation) return false
    if (selectedIdRef.current === id) setSelectedConversationSnapshot(data.conversation)
    return true
  }, [])

  // Bildirishnomadan ochilgan chat ro'yxatda bo'lmasligi mumkin (filtr, keyingi sahifa), uni alohida yuklaymiz.
  const isSelectedChatMissing = Boolean(selectedId) && !activeConversation && !conversationsLoading
  useEffect(() => {
    if (!selectedId || !isSelectedChatMissing) return
    void loadConversationSnapshot(selectedId).then((found) => {
      if (found || selectedIdRef.current !== selectedId) return
      toast.error("Chat topilmadi yoki unga ruxsatingiz yo'q")
      selectedIdRef.current = null
      setSelectedId(null)
    })
  }, [isSelectedChatMissing, loadConversationSnapshot, selectedId])

  const refreshConversationLinks = useCallback(
    (id: string) => {
      void fetchConversations({ silent: true })
      const isListed = conversationsRef.current.some((item) => item.id === id)
      if (!isListed && selectedIdRef.current === id) void loadConversationSnapshot(id)
    },
    [fetchConversations, loadConversationSnapshot]
  )

  const handleManualRefresh = useCallback(async () => {
    setManualRefreshing(true)
    try {
      const [, messagesResult] = await Promise.all([
        fetchConversations(),
        selectedIdRef.current ? fetchMessages(selectedIdRef.current, { silent: true }) : undefined,
      ])
      if (messagesResult && !messagesResult.success) toast.error("Xabarlarni yuklashda xatolik")
    } finally {
      setManualRefreshing(false)
    }
  }, [fetchConversations, fetchMessages])

  const handleMessageReceived = useCallback(
    (event: RealtimeMessageEvent) => {
      const currentSelected = selectedIdRef.current ?? selectedId
      const direction = event.message?.direction === 'out' ? 'out' : 'in'
      const isIncoming = direction === 'in'
      const previousConversation = conversationsRef.current.find(
        (item) => item.id === event.conversationId
      )
      const hadUnreadBefore = (previousConversation?.unreadCount ?? 0) > 0
      // Tab yashirin bo'lsa ochiq chatdagi xabar ham hali ko'rilmagan
      const isTabHidden = document.hidden

      const notifyIncoming = () => {
        const conversationTitle =
          previousConversation?.contact?.name ||
          previousConversation?.deal?.title ||
          previousConversation?.externalChatId ||
          'Yangi xabar'
        const notificationBody = event.message?.text?.trim() || 'Yangi xabar'

        playNotificationSound(event.conversationId)
        if (isTabHidden) {
          showBrowserNotification(
            conversationTitle,
            notificationBody,
            () => handleSelectConversation(event.conversationId),
            event.conversationId
          )
        }
      }

      const existsInList = applyRealtimeMessage({
        conversationId: event.conversationId,
        isIncoming,
        selectedConversationId: isTabHidden ? null : currentSelected,
        message: event.message
          ? {
              id: event.message.id ?? event.messageId,
              text: event.message.text,
              mediaType: event.message.mediaType,
              direction,
              createdAt: event.message.createdAt,
            }
          : undefined,
      })

      if (!existsInList && !event.muted) {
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

          // Fallback: realtime payload yetarli bo'lmaganda (masalan media bor, lekin mediaUrl yo'q)
          // yoki chat tarixi yuklanmay qolgan bo'lsagina qayta fetch qilamiz.
          if (!appended || messagesFailed || (event.message?.hasMedia && !event.message?.mediaUrl)) {
            void fetchMessages(currentSelected, { silent: true })
          }
        } else {
          void fetchMessages(currentSelected, { silent: true })
        }

        if (!isIncoming || !isTabHidden) updateConversation(currentSelected, { unreadCount: 0 })
        if (isIncoming) {
          // Lokal 0 qilish yetarli emas — serverda ham o'qilgan deb belgilaymiz,
          // aks holda unreadCount serverda o'sib boradi (sidebar/badge drift).
          scheduleOpenChatRead(currentSelected, event.message?.createdAt)
          if (isTabHidden && !event.muted) notifyIncoming()
        }
        window.dispatchEvent(new CustomEvent('inbox:unread-changed'))
        requestUnreadRefresh()
        return
      }

      if (event.muted) return

      if (isIncoming) {
        notifyIncoming()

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
      handleSelectConversation,
      messagesFailed,
      requestUnreadRefresh,
      scheduleOpenChatRead,
      selectedId,
      updateConversation,
    ]
  )

  const handleConversationUpdated = useCallback(
    (event: ConversationUpdatedEvent) => {
      const leavesCurrentView =
        event.blockedAt !== undefined && Boolean(event.blockedAt) !== showBlocked
      if (event.deletedAt || leavesCurrentView) {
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
        // Bloklanganlar ro'yxatida arxivdagi chatlar ham ko'rinadi
        const shouldRemove = !showBlocked && Boolean(event.archivedAt) !== showArchived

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

      // Boshqa xodim chatni mijoz yoki bitimga bog'ladi
      if (event.contactId !== undefined || event.dealId !== undefined) {
        refreshConversationLinks(event.conversationId)
      }

      if (event.editedMessages || event.deletedMessageIds) {
        for (const { id, text } of event.editedMessages ?? []) updateMessage(id, { text })
        removeMessages(event.deletedMessageIds ?? [])
        // Ro'yxatdagi oxirgi xabar matni ham eskirgan bo'lishi mumkin
        void fetchConversations({ silent: true })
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
    [
      clearMessages,
      fetchConversations,
      refreshConversationLinks,
      removeConversation,
      removeMessages,
      requestUnreadRefresh,
      showArchived,
      showBlocked,
      updateConversation,
      updateMessage,
    ]
  )

  const handleMessageSent = useCallback(
    (messageId: string, status: Message['status'], failureReason: string | null = null) => {
      updateMessage(messageId, { status, failureReason })
      if (status) updateLastMessageStatus(messageId, status)
    },
    [updateLastMessageStatus, updateMessage]
  )

  const handleResendMessages = async (messageIds: string[]) => {
    if (!selectedId) return
    for (const messageId of messageIds) {
      updateMessage(messageId, { status: 'pending' })
      const res = await fetchWithCsrf(
        `/api/inbox/conversations/${selectedId}/messages/${messageId}/resend`,
        { method: 'POST' }
      ).catch(() => null)
      if (res?.ok) continue

      updateMessage(messageId, { status: 'failed' })
      const data = await res?.json().catch(() => null)
      toast.error(data?.error || (res ? SEND_FAILED : SEND_FAILED_OFFLINE))
      // 409: xabar holati boshqa joyda o'zgargan — serverdagi holatni ko'rsatamiz.
      if (res?.status === 409 && selectedIdRef.current === selectedId) {
        void fetchMessagesRef.current(selectedId, { useCache: false })
      }
      return
    }
  }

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
    if (!selectedId || !files || files.length === 0) return

    const validFiles = Array.from(files).filter((file) => {
      const error = getUploadFileError(file)
      if (error) toast.error(error)
      return !error
    })
    const freeSlots = Math.max(0, MAX_MESSAGE_ATTACHMENTS - attachments.length)
    if (validFiles.length > freeSlots) {
      toast.error(`Bitta xabarga ko'pi bilan ${MAX_MESSAGE_ATTACHMENTS} ta fayl biriktirish mumkin`)
    }
    const nextAttachments = validFiles.slice(0, freeSlots).map((file, index) => ({
      id: `${Date.now()}-${index}-${file.name}`,
      file,
    }))

    updateDraft(selectedId, (draft) => ({
      ...draft,
      attachments: [...draft.attachments, ...nextAttachments],
    }))
  }, [attachments.length, selectedId, updateDraft])

  const handleRemoveAttachment = useCallback((attachmentId: string) => {
    if (!selectedId) return
    updateDraft(selectedId, (draft) => ({
      ...draft,
      attachments: draft.attachments.filter((attachment) => attachment.id !== attachmentId),
    }))
  }, [selectedId, updateDraft])

  const handleReplyChange = useCallback((text: string | ((prev: string) => string)) => {
    if (!selectedId) return
    updateDraft(selectedId, (draft) => ({
      ...draft,
      text: typeof text === 'function' ? text(draft.text) : text,
    }))
  }, [selectedId, updateDraft])

  const handleTemplateSelect = async (template: Template) => {
    if (!selectedId) return
    const conversationId = selectedId
    let body = template.body

    if (body.includes('{{')) {
      const res = await fetchWithCsrf('/api/inbox-templates/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          templateId: template.id,
          contactId: activeConversation?.contact?.id,
          dealId: activeConversation?.deal?.id,
        }),
      }).catch(() => null)
      const data = (await res?.json().catch(() => null)) as { rendered?: string } | null | undefined
      if (!res?.ok || typeof data?.rendered !== 'string') {
        // To'ldirilmagan {{...}} matni mijozga ketmasligi kerak
        toast.error("Shablonni mijoz ma'lumotlari bilan to'ldirib bo'lmadi")
        return
      }
      body = data.rendered
    }

    updateDraft(conversationId, (draft) => ({
      ...draft,
      text: draft.text && !draft.text.startsWith('/') ? `${draft.text}\n${body}` : body,
    }))
  }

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
      void fetchMessagesRef.current(selectedId, { useCache }).then(async (result) => {
        // Xabarlar ko'rinmagan bo'lsa chatni o'qilgan deb belgilamaymiz.
        if (!result.success || cancelled || selectedIdRef.current !== selectedConversationId) {
          return
        }

        // Ro'yxatda yo'q chatning o'qilmaganlar soni noma'lum, serverga albatta xabar beramiz.
        if (conv && (conv.unreadCount ?? 0) <= 0) {
          updateConversationRef.current(selectedConversationId, { unreadCount: 0 })
          window.dispatchEvent(new CustomEvent('inbox:unread-changed'))
          void globalMutate(INBOX_UNREAD_KEY)
          return
        }

        try {
          const res = await fetchWithCsrf(`/api/inbox/conversations/${selectedConversationId}/read`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ lastMessageAt: conv?.lastMessageAt ?? null }),
          })
          if (!res.ok || cancelled || selectedIdRef.current !== selectedConversationId) return

          const data = (await res.json().catch(() => ({}))) as { unreadCount?: number }
          const unreadCount = typeof data.unreadCount === 'number' ? data.unreadCount : 0
          updateConversationRef.current(selectedConversationId, { unreadCount })
          setSelectedConversationSnapshot((prev) =>
            prev?.id === selectedConversationId ? { ...prev, unreadCount } : prev
          )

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
  }, [selectedId, openChatAttempt])

  const handleSendMessage = async () => {
    if (!selectedId || sending) return
    const conversationId = selectedId
    const chatName = activeConversation?.contact?.name || activeConversation?.externalChatId
    // Yuborish tugaguncha boshqa chat ochilgan bo'lishi mumkin
    const isChatOpen = () => selectedIdRef.current === conversationId

    const textToSend = replyText.trim()
    const currentAttachments = attachments.map((attachment) => ({ ...attachment }))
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
    updateDraft(conversationId, () => EMPTY_DRAFT)
    setSending(true)

    const handleSendFailure = (message: string) => {
      updateDraft(conversationId, (draft) => ({
        text: [textToSend, draft.text].filter(Boolean).join('\n'),
        attachments: [...currentAttachments, ...draft.attachments],
      }))
      if (isChatOpen()) removeMessages(optimisticMessages.map((item) => item.id))
      toast.error(isChatOpen() || !chatName ? message : `${chatName}: ${message}`)
    }

    try {
      const uploadedAttachments: OutgoingAttachmentPayload[] = []
      for (const attachment of currentAttachments) {
        attachment.uploadedUrl ??= (await api.upload.file(attachment.file)).url
        uploadedAttachments.push({
          url: attachment.uploadedUrl,
          mediaType: attachment.file.type || 'application/octet-stream',
          fileName: attachment.file.name,
        })
      }

      const res = await fetchWithCsrf(`/api/inbox/conversations/${conversationId}/messages`, {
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

        if (isChatOpen()) {
          optimisticMessages.forEach((optimisticMessage, index) => {
            const createdMessage = createdMessages[index]
            if (createdMessage) {
              replaceMessage(optimisticMessage.id, createdMessage)
              return
            }
            updateMessage(optimisticMessage.id, { status: 'failed' })
          })
          // Instagram/Facebook'da fayl izohi alohida xabar bo'lib qaytadi.
          createdMessages
            .slice(optimisticMessages.length)
            .forEach((createdMessage) => replaceMessage(createdMessage.id, createdMessage))
        }

        const lastConversationMessage =
          createdMessages[createdMessages.length - 1] ?? createdMessages[0] ?? null
        updateConversation(conversationId, {
          unreadCount: 0,
          lastMessage: lastConversationMessage ?? undefined,
          lastMessageAt: lastConversationMessage?.createdAt ?? optimisticCreatedAt,
        })
        void globalMutate(INBOX_UNREAD_KEY)
      } else {
        const data = await res.json().catch(() => ({}))
        handleSendFailure(data.error || SEND_FAILED)
      }
    } catch (error) {
      handleSendFailure(error instanceof ApiError ? error.message : SEND_FAILED_OFFLINE)
    } finally {
      setSending(false)
    }
  }

  const handleConversationAction = async (
    conversationId: string,
    action: 'archive' | 'unarchive' | 'delete' | 'block' | 'unblock'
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
        } else {
          const data = await res.json().catch(() => ({}))
          toast.error(data.error || "Chatni o'chirishda xatolik")
        }
      } catch {
        toast.error("Chatni o'chirishda xatolik")
      }
      return
    }

    if (action === 'block') {
      const confirmed = await confirmAsync({
        title: "Kontaktni bloklash",
        message: "Chat ro'yxatdan yashiriladi. Uni \"Bloklangan chatlar\" bo'limidan blokdan chiqarish mumkin.",
        confirmLabel: "Bloklash",
        cancelLabel: "Bekor qilish",
        variant: "destructive",
      })
      if (!confirmed) return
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
        } else if (action === 'unblock') {
          toast.success('Kontakt blokdan chiqarildi')
        } else if (action === 'archive') {
          toast.success('Chat arxivlandi')
        } else {
          toast.success('Chat arxivdan chiqarildi')
        }

        const shouldRemoveFromCurrentList =
          action === 'block' || action === 'unblock'
            ? (action === 'block') !== showBlocked
            : !showBlocked && (action === 'archive') !== showArchived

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
    setShowBlocked(false)
    setUnreadTab(false)
  }, [])

  const handleShowUnreadConversations = useCallback(() => {
    setShowArchived(false)
    setShowBlocked(false)
    setUnreadTab(true)
  }, [])

  const handleToggleArchivedConversations = useCallback(() => {
    setShowArchived((prev) => !prev)
    setShowBlocked(false)
  }, [])

  const handleToggleBlockedConversations = useCallback(() => {
    setShowArchived(false)
    setShowBlocked((prev) => !prev)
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
                totalCount={totalCount}
                unreadCount={unreadConversationCount}
                hasMoreConversations={hasMoreConversations}
                loadingMoreConversations={loadingMoreConversations}
                selectedId={selectedId}
                loading={manualRefreshing || conversationsLoading}
                searchQuery={searchQuery}
                unreadOnly={unreadOnly}
                showArchived={showArchived}
                showBlocked={showBlocked}
                sourceFilter={sourceFilter}
                sourceOptions={availableSourceOptions}
                onSelectConversation={handleSelectConversation}
                onSearchChange={setSearchQuery}
                onSourceFilterChange={setSourceFilter}
                onShowAll={handleShowAllConversations}
                onShowUnread={handleShowUnreadConversations}
                onShowArchived={handleToggleArchivedConversations}
                onShowBlocked={handleToggleBlockedConversations}
                onRefresh={handleManualRefresh}
                onOpenSms={() => setShowSmsModal(true)}
                showSms={isAdmin}
                onLoadMoreConversations={() => {
                  void loadMoreConversations()
                }}
                onAction={handleConversationAction}
                canEdit={canEditChat}
                canDelete={canDeleteChat}
                contactStatusByExternalId={userStatusMap}
              />

              <div className={cn("min-h-0 min-w-0 flex-1 bg-neutral-50/24 dark:bg-neutral-950/24 md:flex", selectedId ? "flex" : "hidden")}>
                <ChatArea
                  conversation={activeConversation}
                  messages={messages}
                  messagesLoading={messagesLoading}
                  messagesFailed={messagesFailed}
                  onRetryMessages={() => setOpenChatAttempt((attempt) => attempt + 1)}
                  hasMoreMessages={hasMoreMessages}
                  loadingOlderMessages={loadingOlderMessages}
                  replyText={replyText}
                  sending={sending}
                  showInfo={showInfo}
                  templates={templates}
                  filteredTemplates={filteredTemplates}
                  attachments={attachments}
                  onReplyChange={handleReplyChange}
                  onTemplateSelect={handleTemplateSelect}
                  onSend={handleSendMessage}
                  onResend={handleResendMessages}
                  onLoadOlderMessages={() => {
                    void loadOlderMessages()
                  }}
                  onToggleInfo={() => setShowInfo(!showInfo)}
                  showScripts={showScripts}
                  onToggleScripts={() => setShowScripts(!showScripts)}
                  onLinkClick={canEditChat ? () => setShowLinkModal(true) : undefined}
                  onCreateLead={
                    canEditChat && (canCreateLead || canCreateDeal) ? () => setShowCreateLeadModal(true) : undefined
                  }
                  onDelete={
                    canDeleteChat
                      ? () => selectedId && handleConversationAction(selectedId, 'delete')
                      : undefined
                  }
                  onArchive={
                    canEditChat
                      ? () =>
                          selectedId &&
                          handleConversationAction(
                            selectedId,
                            activeConversation?.archivedAt ? 'unarchive' : 'archive'
                          )
                      : undefined
                  }
                  onBlock={
                    canEditChat
                      ? () =>
                          selectedId &&
                          handleConversationAction(
                            selectedId,
                            activeConversation?.blockedAt ? 'unblock' : 'block'
                          )
                      : undefined
                  }
                  contactStatusOverride={selectedConversationStatus}
                  onMarkAsRead={handleMarkAsRead}
                  onAddAttachments={handleAddAttachments}
                  onRemoveAttachment={handleRemoveAttachment}
                  onBack={handleCloseConversation}
                />
              </div>

              {/* Sales Script Player panel */}
              {showScripts && (
                <div className="absolute inset-y-0 right-0 z-30 w-[280px] shrink-0 lg:static">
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
                refreshConversationLinks(selectedId)
                void fetchMessages(selectedId, { silent: true })
              }}
            />
            <CreateLeadModal
              open={showCreateLeadModal}
              onClose={() => setShowCreateLeadModal(false)}
              conversationId={selectedId}
              conversation={activeConversation ?? null}
              canCreateLead={canCreateLead}
              canCreateDeal={canCreateDeal}
              onCreated={() => {
                refreshConversationLinks(selectedId)
                void fetchMessages(selectedId, { silent: true })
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
