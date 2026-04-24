'use client'

import React from 'react'
import { MessageCircle } from 'lucide-react'
import { ChatHeader, ChatDetailsPanel, MessageList, MessageInput } from '@/components/inbox'
import type { Message, Conversation, Template } from '@/lib/types/inbox'

export interface MessageAttachmentDraft {
  id: string
  file: File
}

export interface ChatAreaProps {
  conversation: Conversation | undefined
  messages: Message[]
  messagesLoading: boolean
  hasMoreMessages: boolean
  loadingOlderMessages: boolean
  replyText: string
  sending: boolean
  showInfo: boolean
  templates: Template[]
  filteredTemplates: Template[]
  attachments: MessageAttachmentDraft[]
  onReplyChange: (text: string) => void
  onSend: () => void
  onLoadOlderMessages: () => void
  onToggleInfo: () => void
  showScripts?: boolean
  onToggleScripts?: () => void
  onLinkClick: () => void
  onCreateLead: () => void
  onDelete: () => void
  onArchive: () => void
  onBlock: () => void
  /** Real-time contact status (Pusher) */
  contactStatusOverride?: { isOnline: boolean; lastSeenAt?: string }
  /** CRM dan "o'qildi" deb belgilash tugmasi uchun handler */
  onMarkAsRead?: () => void
  onAddAttachments: (files: FileList | null) => void
  onRemoveAttachment: (attachmentId: string) => void
}

export function ChatArea({
  conversation,
  messages,
  messagesLoading,
  hasMoreMessages,
  loadingOlderMessages,
  replyText,
  sending,
  showInfo,
  templates,
  filteredTemplates,
  attachments,
  onReplyChange,
  onSend,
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
}: ChatAreaProps) {
  if (!conversation) {
    return <EmptyChatArea />
  }

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
      <ChatHeader
        conversation={conversation}
        showInfo={showInfo}
        onToggleInfo={onToggleInfo}
        showScripts={showScripts}
        onToggleScripts={onToggleScripts}
        contactStatusOverride={contactStatusOverride}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-[radial-gradient(circle_at_top,hsl(var(--primary)/0.04),transparent_28%)]">
          <div className="min-h-0 flex-1 overflow-y-auto px-2">
            <MessageList
              messages={messages}
              loading={messagesLoading}
              hasMoreMessages={hasMoreMessages}
              loadingOlderMessages={loadingOlderMessages}
              onLoadOlderMessages={onLoadOlderMessages}
            />
          </div>

          <MessageInput
            conversation={conversation}
            replyText={replyText}
            onReplyChange={onReplyChange}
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
          />
        )}
      </div>
    </div>
  )
}

function EmptyChatArea() {
  return (
    <div className="relative flex flex-1 flex-col items-center justify-center bg-[radial-gradient(circle_at_top,hsl(var(--primary)/0.06),transparent_30%)]">
      <div className="pointer-events-none absolute inset-0 opacity-[0.04]" style={{ backgroundImage: 'radial-gradient(circle at 2px 2px, currentColor 1px, transparent 0)', backgroundSize: '24px 24px' }} />
      <div className="relative z-10 max-w-md px-8 text-center">
        <div className="mx-auto mb-8 flex h-24 w-24 items-center justify-center rounded-2xl border border-border/60 bg-card shadow-xl animate-in zoom-in-50 duration-500">
          <MessageCircle size={48} className="text-primary/20" />
        </div>
        <h2 className="mb-3 text-3xl font-semibold tracking-tight text-foreground">Sizning xabarlaringiz</h2>
        <p className="text-sm font-medium leading-relaxed text-muted-foreground">
          Mijozlar bilan muloqotni boshlash uchun chap tarafdan chatni tanlang.
        </p>
      </div>
    </div>
  )
}
