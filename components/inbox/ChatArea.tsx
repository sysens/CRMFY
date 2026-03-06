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
  replyText: string
  sending: boolean
  showInfo: boolean
  templates: Template[]
  filteredTemplates: Template[]
  attachments: MessageAttachmentDraft[]
  onReplyChange: (text: string) => void
  onSend: () => void
  onToggleInfo: () => void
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
  replyText,
  sending,
  showInfo,
  templates,
  filteredTemplates,
  attachments,
  onReplyChange,
  onSend,
  onToggleInfo,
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
    <div className="flex-1 flex flex-col min-h-0 relative bg-background">
      <ChatHeader
        conversation={conversation}
        showInfo={showInfo}
        onToggleInfo={onToggleInfo}
        contactStatusOverride={contactStatusOverride}
      />

      <div className="flex flex-1 min-h-0 overflow-hidden">
        <div className="flex-1 flex flex-col min-w-0 bg-muted/5 relative">
          <div className="flex-1 overflow-y-auto custom-scrollbar px-2">
            <MessageList messages={messages} loading={messagesLoading} />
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
    <div className="flex-1 flex flex-col items-center justify-center bg-muted/5 relative">
      <div className="absolute inset-0 opacity-[0.03] pointer-events-none" style={{ backgroundImage: 'radial-gradient(circle at 2px 2px, currentColor 1px, transparent 0)', backgroundSize: '24px 24px' }} />
      <div className="text-center max-w-sm px-8 relative z-10">
        <div className="w-24 h-24 bg-background rounded-[40px] shadow-2xl flex items-center justify-center mx-auto mb-8 border border-border/50 rotate-3 animate-in zoom-in-50 duration-500">
          <MessageCircle size={48} className="text-primary/20" />
        </div>
        <h2 className="text-3xl font-black mb-3 tracking-tight">Sizning xabarlaringiz</h2>
        <p className="text-muted-foreground text-sm font-medium leading-relaxed">
          Mijozlar bilan muloqotni boshlash uchun chap tarafdan chatni tanlang.
        </p>
      </div>
    </div>
  )
}
