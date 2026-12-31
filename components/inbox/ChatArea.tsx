'use client'

import React, { useRef, useState } from 'react'
import { ChatHeader, ChatDetailsPanel, MessageList, MessageInput } from '@/components/inbox'
import type { Message, Conversation, ConversationContactStatus, Template } from '@/lib/types/inbox'
import { toast } from 'sonner'

export interface MessageAttachmentDraft {
  id: string
  file: File
  /** Yuklangan fayl yoki Telegram'dagi stiker manzili. Yuborish xato bilan tugasa ham saqlanadi — fayl qayta yuklanmaydi */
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
  onSendFile?: (file: File, url?: string) => void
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
  onSendFile,
  onBack,
}: ChatAreaProps) {
  const [, refreshWallpaper] = useState(0)
  const wallpaperInputRef = useRef<HTMLInputElement | null>(null)
  const wallpaper =
    conversation?.id && typeof window !== 'undefined'
      ? window.localStorage.getItem(`inbox-wallpaper:${conversation.id}`)
      : null
  const provider = conversation?.channel?.provider?.toLowerCase()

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

  // Fon butun inbox orqasida turadi: joylashuvi InboxPage'dagi umumiy ramkaga nisbatan
  const background = wallpaper ? (
    <div
      className="absolute inset-0 -z-10 bg-cover bg-center"
      style={{ backgroundImage: `url(${JSON.stringify(wallpaper)})` }}
    />
  ) : (
    <div className="chat-wallpaper absolute inset-0 -z-10" data-provider={provider} />
  )

  if (!conversation) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        {background}
        <p className="max-w-md rounded-[14px] bg-(--chat-service) px-3 py-1.5 text-center font-medium text-white">
          Yozishni boshlash uchun chap tarafdan chatni tanlang
        </p>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      {background}
      <input
        ref={wallpaperInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => {
          handleWallpaperChange(event.target.files)
          // Shu faylni keyin yana tanlab bo'lsin
          event.currentTarget.value = ''
        }}
      />

      {/* Xabarlar sarlavha va yozish maydoni ostidan o'tib turadi */}
      <div data-message-scroll className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
        <ChatHeader
          conversation={conversation}
          showInfo={showInfo}
          onToggleInfo={onToggleInfo}
          showScripts={showScripts}
          onToggleScripts={onToggleScripts}
          contactStatusOverride={contactStatusOverride}
          onChangeWallpaper={() => wallpaperInputRef.current?.click()}
          onClearWallpaper={wallpaper ? clearWallpaper : undefined}
          onBack={onBack}
          canCall={canSend}
        />
        <div className="mx-auto flex w-full max-w-[728px] shrink-0 grow flex-col px-4">
          <MessageList
            conversation={conversation}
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
          // Boshqa suhbatga o'tilganda boshlangan ovoz yozuvi o'sha yoqqa ketib qolmasin
          key={conversation.id}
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
          onSendFile={onSendFile}
        />
      </div>

      {showInfo && (
        <ChatDetailsPanel
          conversation={conversation}
          messages={messages}
          canCall={canSend}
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
  )
}
