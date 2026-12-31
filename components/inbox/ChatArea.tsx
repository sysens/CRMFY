'use client'

import React, { useRef, useState } from 'react'
import { ImageIcon, MessageCircle, X } from 'lucide-react'
import { ChatHeader, ChatDetailsPanel, MessageList, MessageInput } from '@/components/inbox'
import type { Message, Conversation, ConversationContactStatus, Template } from '@/lib/types/inbox'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'

export interface MessageAttachmentDraft {
  id: string
  file: File
  /** Yuborish xato bilan tugasa ham saqlanadi — qayta yuborishda fayl yana yuklanmaydi */
  uploadedUrl?: string
}

export interface ChatAreaProps {
  conversation: Conversation | undefined
  messages: Message[]
  messagesLoading: boolean
  messagesFailed?: boolean
  onRetryMessages?: () => void
  hasMoreMessages: boolean
  loadingOlderMessages: boolean
  replyText: string
  sending: boolean
  showInfo: boolean
  templates: Template[]
  filteredTemplates: Template[]
  attachments: MessageAttachmentDraft[]
  /** Xabar yozish huquqi; bo'lmasa maydon o'rnida sababi aytiladi */
  canSend: boolean
  onReplyChange: (text: string | ((prev: string) => string)) => void
  onTemplateSelect: (template: Template) => void
  onSend: () => void
  onResend: (messageIds: string[]) => void
  onEdit?: (messageId: string, text: string) => Promise<boolean>
  onLoadOlderMessages: () => void
  onToggleInfo: () => void
  showScripts?: boolean
  onToggleScripts?: () => void
  onLinkClick?: () => void
  onCreateLead?: () => void
  onDelete?: () => void
  onArchive?: () => void
  onBlock?: () => void
  /** Real-time contact status (Pusher) */
  contactStatusOverride?: ConversationContactStatus
  /** CRM dan "o'qildi" deb belgilash tugmasi uchun handler */
  onMarkAsRead?: () => void
  onAddAttachments: (files: FileList | null) => void
  onRemoveAttachment: (attachmentId: string) => void
  /** Tor ekranda chatlar ro'yxatiga qaytish */
  onBack?: () => void
}

const MAX_LOCAL_WALLPAPER_BYTES = 1_500_000

export function ChatArea({
  conversation,
  messages,
  messagesLoading,
  messagesFailed,
  onRetryMessages,
  hasMoreMessages,
  loadingOlderMessages,
  replyText,
  sending,
  showInfo,
  templates,
  filteredTemplates,
  attachments,
  canSend,
  onReplyChange,
  onTemplateSelect,
  onSend,
  onResend,
  onEdit,
  onLoadOlderMessages,
  onToggleInfo,
  showScripts,
  onToggleScripts,
  onLinkClick,
  onCreateLead,
  onDelete,
  onArchive,
  onBlock,
  contactStatusOverride,
  onMarkAsRead,
  onAddAttachments,
  onRemoveAttachment,
  onBack,
}: ChatAreaProps) {
  const [, refreshWallpaper] = useState(0)
  const wallpaperInputRef = useRef<HTMLInputElement | null>(null)
  const wallpaper =
    conversation?.id && typeof window !== 'undefined'
      ? window.localStorage.getItem(`inbox-wallpaper:${conversation.id}`)
      : null
  const provider = conversation?.channel?.provider?.toLowerCase()
  const providerWallpaper =
    provider === 'telegram'
      ? '/chat-background.png'
      : provider === 'whatsapp'
        ? '/ws-bg.jpg'
        : null

  const handleWallpaperChange = (files: FileList | null) => {
    const file = files?.[0]
    if (!file || !conversation?.id) return
    if (!file.type.startsWith('image/')) {
      toast.error("Faqat rasm faylini tanlang")
      return
    }
    if (file.size > MAX_LOCAL_WALLPAPER_BYTES) {
      toast.error("Fon rasmi juda katta. 1.5 MB dan kichik rasm tanlang")
      return
    }

    const reader = new FileReader()
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : null
      if (!result) return
      const image = new Image()
      image.onload = () => {
        try {
          window.localStorage.setItem(`inbox-wallpaper:${conversation.id}`, result)
          refreshWallpaper((value) => value + 1)
        } catch {
          toast.error("Brauzer xotirasida joy yetarli emas. Kichikroq rasm tanlang")
        }
      }
      image.onerror = () => {
        toast.error("Fon rasmini o'qib bo'lmadi")
      }
      image.src = result
    }
    reader.onerror = () => {
      toast.error("Fon rasmini o'qib bo'lmadi")
    }
    reader.readAsDataURL(file)
  }

  const clearWallpaper = () => {
    if (!conversation?.id) return
    window.localStorage.removeItem(`inbox-wallpaper:${conversation.id}`)
    refreshWallpaper((value) => value + 1)
  }

  if (!conversation) {
    return <EmptyChatArea />
  }

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-neutral-50/20 dark:bg-neutral-950/20">
      <ChatHeader
        conversation={conversation}
        showInfo={showInfo}
        onToggleInfo={onToggleInfo}
        showScripts={showScripts}
        onToggleScripts={onToggleScripts}
        contactStatusOverride={contactStatusOverride}
        onBack={onBack}
      />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div
          className={cn(
            "relative flex min-h-0 min-w-0 flex-1 flex-col",
            wallpaper || providerWallpaper ? "bg-transparent" : "bg-neutral-50/72 dark:bg-neutral-950/72"
          )}
          style={
            wallpaper
              ? {
                  backgroundImage: `linear-gradient(color-mix(in oklab, var(--background) 10%, transparent), color-mix(in oklab, var(--background) 10%, transparent)), url(${JSON.stringify(wallpaper)})`,
                  backgroundPosition: 'center',
                  backgroundSize: 'cover',
                }
              : providerWallpaper
                ? {
                    backgroundImage: `linear-gradient(color-mix(in oklab, var(--background) 18%, transparent), color-mix(in oklab, var(--background) 18%, transparent)), url("${providerWallpaper}")`,
                    backgroundPosition: 'center',
                    backgroundSize: 'cover',
                  }
              : undefined
          }
        >
          <div
            className={cn(
              "pointer-events-none absolute inset-0",
              wallpaper
                ? "bg-neutral-50/8 dark:bg-neutral-950/[0.14]"
                : "bg-neutral-50/18 dark:bg-neutral-950/18"
            )}
          />
          <div className="absolute right-4 top-4 z-10 flex items-center gap-2">
            <input
              ref={wallpaperInputRef}
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(event) => {
                handleWallpaperChange(event.target.files)
                // Shu faylni keyin yana tanlab bo'lsin
                event.currentTarget.value = ''
              }}
            />
            {wallpaper ? (
              <button
                type="button"
                onClick={clearWallpaper}
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-border/60 bg-neutral-50/70 dark:bg-neutral-950/70 text-neutral-500 dark:text-neutral-400 shadow-sm backdrop-blur-xl transition-colors hover:text-neutral-950 dark:hover:text-neutral-50"
                title="Chat fonini olib tashlash"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => wallpaperInputRef.current?.click()}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-border/60 bg-neutral-50/70 dark:bg-neutral-950/70 text-neutral-500 dark:text-neutral-400 shadow-sm backdrop-blur-xl transition-colors hover:text-neutral-950 dark:hover:text-neutral-50"
              title="Chat fonini o'zgartirish"
            >
              <ImageIcon className="h-4 w-4" />
            </button>
          </div>
          <div data-message-scroll className="relative z-0 min-h-0 flex-1 overflow-y-auto px-2 pt-10">
            <MessageList
              messages={messages}
              loading={messagesLoading}
              failed={messagesFailed}
              onRetry={onRetryMessages}
              hasMoreMessages={hasMoreMessages}
              loadingOlderMessages={loadingOlderMessages}
              onLoadOlderMessages={onLoadOlderMessages}
              onResend={canSend ? onResend : undefined}
              onEdit={onEdit}
            />
          </div>

          <MessageInput
            conversation={conversation}
            canSend={canSend}
            replyText={replyText}
            onReplyChange={onReplyChange}
            onTemplateSelect={onTemplateSelect}
            onSend={onSend}
            sending={sending}
            templates={templates}
            filteredTemplates={filteredTemplates}
            onMarkAsRead={onMarkAsRead}
            attachments={attachments}
            onAddAttachments={onAddAttachments}
            onRemoveAttachment={onRemoveAttachment}
          />
        </div>

        {showInfo && (
          <ChatDetailsPanel
            conversation={conversation}
            onClose={onToggleInfo}
            onLinkClick={onLinkClick}
            onCreateLead={onCreateLead}
            onDelete={onDelete}
            onArchive={onArchive}
            onBlock={onBlock}
            contactStatusOverride={contactStatusOverride}
          />
        )}
      </div>
    </div>
  )
}

function EmptyChatArea() {
  return (
    <div className="relative flex flex-1 flex-col items-center justify-center bg-neutral-50/24 dark:bg-neutral-950/24">
      <div className="pointer-events-none absolute inset-0 opacity-[0.04]" style={{ backgroundImage: 'radial-gradient(circle at 2px 2px, currentColor 1px, transparent 0)', backgroundSize: '24px 24px' }} />
      <div className="relative z-10 max-w-md px-8 text-center">
        <h2 className="mb-3 text-3xl font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">Sizning xabarlaringiz</h2>
        <p className="text-sm font-medium leading-relaxed text-neutral-500 dark:text-neutral-400">
          Mijozlar bilan muloqotni boshlash uchun chap tarafdan chatni tanlang.
        </p>
      </div>
    </div>
  )
}
