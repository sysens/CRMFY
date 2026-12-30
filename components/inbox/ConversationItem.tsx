'use client';

import React, { useMemo } from 'react';
import { Check, Trash, Archive, X, MoreHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { formatDistanceToNowStrict, formatDistanceToNow } from 'date-fns';
import { uz } from 'date-fns/locale';
import type { Conversation } from '@/lib/types/inbox';
import {
  PlatformIcon,
  getConversationAvatarUrl,
  getConversationDisplayName,
} from './shared';

interface ConversationItemProps {
  conversation: Conversation;
  isActive: boolean;
  onClick: () => void;
  onAction: (conversationId: string, action: 'archive' | 'unarchive' | 'delete' | 'block' | 'unblock') => void;
  /** Arxivlash va bloklash (inbox:edit) */
  canEdit: boolean;
  canDelete: boolean;
  /** Real-time status override (Pusher) */
  contactStatusOverride?: { isOnline: boolean; lastSeenAt?: string };
}

function formatLastSeenShort(lastSeenAt: string): string {
  try {
    const date = new Date(lastSeenAt);
    return formatDistanceToNow(date, { addSuffix: true, locale: uz });
  } catch {
    return '—';
  }
}

/** Matnsiz xabar ro'yxatda bo'sh qator bo'lib ko'rinmasin */
function getMediaLabel(mediaType: string | null | undefined): string {
  if (!mediaType) return 'Media xabar';
  if (/^(image|sticker)/i.test(mediaType)) return 'Rasm';
  if (/^video/i.test(mediaType)) return 'Video';
  if (/^(audio|voice)/i.test(mediaType)) return 'Audio';
  return 'Fayl';
}

export function ConversationItem({ conversation, isActive, onClick, onAction, canEdit, canDelete, contactStatusOverride }: ConversationItemProps) {
  const displayName = getConversationDisplayName(conversation);
  const status = contactStatusOverride ?? conversation.contactStatus;
  const isOnline = status?.isOnline ?? false;
  const lastSeenAt = status?.lastSeenAt;
  const statusLabel = isOnline ? 'Onlayn' : lastSeenAt ? formatLastSeenShort(lastSeenAt) : null;

  const lastMsgTime = useMemo(() => {
    if (!conversation.lastMessageAt) return '';
    try {
      const date = new Date(conversation.lastMessageAt);
      return formatDistanceToNowStrict(date, { locale: uz });
    } catch (err) {
      console.warn('[ConversationItem] Sana formatlashda xatolik:', err);
      return '';
    }
  }, [conversation.lastMessageAt]);

  const handleActionClick = (
    e: React.MouseEvent,
    action: 'archive' | 'unarchive' | 'delete' | 'block' | 'unblock'
  ) => {
    e.stopPropagation();
    onAction(conversation.id, action);
  };

  return (
    <div 
      onClick={onClick}
      className={cn(
        "group relative flex w-full min-w-0 max-w-full cursor-pointer items-center gap-3 rounded-2xl border px-1.5 py-1.5 text-left shadow-sm backdrop-blur transition-all ",
        isActive
          ? "bg-[rgb(118,106,200,1)] shadow-primary/10"
          : "border-border/0 hover:bg-neutral-50 dark:bg-transparent dark:hover:bg-neutral-800/50",
        conversation.archivedAt && "opacity-75 dark:bg-transparent"
      )}
    >
      <div className="relative shrink-0">
        <Avatar className="h-12 w-12 border border-border shadow-sm">
          <AvatarImage
            src={getConversationAvatarUrl(conversation)}
            alt={displayName}
            className="object-cover"
            referrerPolicy="no-referrer"
          />
          <AvatarFallback className={cn('bg-white text-xs font-bold text-orange-500', isActive ? 'dark:bg-neutral-900' : 'dark:bg-transparent')}>
            {displayName.substring(0, 2).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        {conversation.channel && (
          <div className="absolute -bottom-1 -right-1">
             <PlatformIcon provider={conversation.channel.provider} className="w-5 h-5 border-2 border-background" />
          </div>
        )}
      </div>

      {conversation.unreadCount > 0 && (
        <div className="absolute right-3 top-3 z-10 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[10px] font-semibold text-white shadow-sm">
          {conversation.unreadCount > 99 ? '99+' : conversation.unreadCount}
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col gap-0.5 pr-8">
        <div className="flex items-center justify-between">
          {/* Bosilganda hodisa qatorning onClick'iga ko'tariladi: klaviatura bilan ham ochiladi */}
          <button
            type="button"
            aria-current={isActive ? 'true' : undefined}
            className={cn("cursor-pointer text-left font-bold truncate text-[15px] leading-tight", isActive ? "text-white" : "text-neutral-950 dark:text-neutral-50")}
          >
            {displayName}
          </button>
          <span className={cn("text-[11px] shrink-0", isActive ? "text-white" : "text-neutral-500 dark:text-white")}>
            {lastMsgTime}
          </span>
        </div>
        {statusLabel != null && (
          <div className={cn("flex items-center gap-1.5 text-[11px]", isActive ? "text-white" : "text-neutral-500 dark:text-neutral-400")}>
            <span
              className={cn(
                'w-1.5 h-1.5 rounded-full shrink-0',
                isOnline ? 'bg-green-500' : 'bg-neutral-500/50'
              )}
            />
            <span className="truncate">{statusLabel}</span>
          </div>
        )}
        <div className="flex items-center gap-2">
          <div className={cn("text-[13px] truncate line-clamp-1 flex-1", isActive ? "text-white" : "text-neutral-500 dark:text-white")}>
            {conversation.lastMessage ? (
              <>
                {conversation.lastMessage.direction === 'out' && (
                  conversation.lastMessage.status === 'failed' ? (
                    <span role="img" aria-label="Yuborilmadi" title="Yuborilmadi">
                      <X size={14} className={cn("inline mr-1", isActive ? "text-white" : "text-red-600 dark:text-red-400")} />
                    </span>
                  ) : (
                    <Check size={14} className={cn("inline mr-1", isActive ? "text-white" : "text-primary")} />
                  )
                )}
                {conversation.lastMessage.text || getMediaLabel(conversation.lastMessage.mediaType)}
              </>
            ) : (
              <span className="italic text-xs opacity-50">Xabarlar yo'q</span>
            )}
          </div>
        </div>
      </div>

      <div className="absolute right-2 top-1/2 z-20 -translate-y-1/2 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100" onClick={(e) => e.stopPropagation()}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button 
              variant="secondary" 
              size="icon"
              aria-label="Chat amallari"
              className="h-9 w-9 rounded-full border border-border/70 bg-neutral-50 dark:bg-neutral-950 shadow-sm transition-transform hover:scale-105"
            >
              <MoreHorizontal size={18} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56 rounded-2xl border-border/70 p-2 shadow-xl">
            <DropdownMenuLabel className="px-3 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">Chat ma&apos;lumotlari</p>
              <div className="mt-1 flex items-center gap-1.5 truncate text-xs font-bold">
                <div className={cn('h-2 w-2 rounded-full', conversation.deal ? 'bg-primary' : 'bg-neutral-500/30')} />
                {conversation.deal ? `Bitimga biriktirilgan: ${conversation.deal.title}` : 'Bitim biriktirilmagan'}
              </div>
            </DropdownMenuLabel>
            {canEdit && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={(e) => handleActionClick(e, conversation.archivedAt ? 'unarchive' : 'archive')} className="gap-3 rounded-xl px-3 py-2 text-sm font-medium">
                  <Archive size={16} className="text-neutral-500 dark:text-neutral-400" />
                  {conversation.archivedAt ? "Arxivdan chiqarish" : "Arxivga qo'shish"}
                </DropdownMenuItem>
              </>
            )}
            {(canEdit || canDelete) && <DropdownMenuSeparator />}
            {canDelete && (
              <DropdownMenuItem onClick={(e) => handleActionClick(e, 'delete')} variant="destructive" className="gap-3 rounded-xl px-3 py-2 text-sm font-medium">
                <Trash size={16} />
                O'chirish
              </DropdownMenuItem>
            )}
            {canEdit && (
              <DropdownMenuItem onClick={(e) => handleActionClick(e, conversation.blockedAt ? 'unblock' : 'block')} variant={conversation.blockedAt ? 'default' : 'destructive'} className="gap-3 rounded-xl px-3 py-2 text-sm font-medium">
                <X size={16} />
                {conversation.blockedAt ? 'Blokdan chiqarish' : 'Bloklash'}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
