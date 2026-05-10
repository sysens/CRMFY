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
  onAction: (conversationId: string, action: 'archive' | 'unarchive' | 'delete' | 'block') => void;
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

export function ConversationItem({ conversation, isActive, onClick, onAction, contactStatusOverride }: ConversationItemProps) {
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
    action: 'archive' | 'unarchive' | 'delete' | 'block'
  ) => {
    e.stopPropagation();
    onAction(conversation.id, action);
  };

  return (
    <div 
      onClick={onClick}
      className={cn(
        "group relative flex w-full min-w-0 max-w-full cursor-pointer items-center gap-3 rounded-2xl border px-3 py-3 text-left shadow-sm backdrop-blur transition-all",
        isActive
          ? "border-orange-500/30 bg-orange-500/10 shadow-primary/10"
          : "border-border/0 bg-neutral-50 dark:bg-neutral-950/28 hover:border-border/70 hover:bg-neutral-50 dark:bg-neutral-950/64",
        conversation.archivedAt && "opacity-75"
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
          <AvatarFallback className="bg-orange-500/5 text-orange-500 text-xs font-bold">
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
        <div className="absolute right-3 top-3 z-10 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-orange-500 px-1.5 text-[10px] font-semibold text-white shadow-sm">
          {conversation.unreadCount > 99 ? '99+' : conversation.unreadCount}
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col gap-0.5 pr-8">
        <div className="flex items-center justify-between">
          <span className="font-bold truncate text-neutral-950 dark:text-neutral-50 text-[15px] leading-tight">
            {displayName}
          </span>
          <span className={cn("text-[11px] shrink-0", isActive ? "text-neutral-950 dark:text-neutral-50/70" : "text-neutral-500 dark:text-neutral-400")}>
            {lastMsgTime}
          </span>
        </div>
        {statusLabel != null && (
          <div className="flex items-center gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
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
          <div className="text-[13px] text-neutral-500 dark:text-neutral-400 truncate line-clamp-1 flex-1">
            {conversation.lastMessage ? (
              <>
                {conversation.lastMessage.direction === 'out' && <Check size={14} className="inline mr-1 text-orange-500" />}
                {conversation.lastMessage.text}
              </>
            ) : (
              <span className="italic text-xs opacity-50">Xabarlar yo'q</span>
            )}
          </div>
        </div>
      </div>

      <div className="absolute right-2 top-1/2 z-20 -translate-y-1/2 opacity-0 transition-opacity group-hover:opacity-100" onClick={(e) => e.stopPropagation()}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button 
              variant="secondary" 
              size="icon" 
              className="h-9 w-9 rounded-full border border-border/70 bg-neutral-50 dark:bg-neutral-950 shadow-sm transition-transform hover:scale-105"
            >
              <MoreHorizontal size={18} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56 rounded-2xl border-border/70 p-2 shadow-xl">
            <DropdownMenuLabel className="px-3 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">Chat ma&apos;lumotlari</p>
              <div className="mt-1 flex items-center gap-1.5 truncate text-xs font-bold">
                <div className={cn('h-2 w-2 rounded-full', conversation.deal ? 'bg-orange-500' : 'bg-neutral-500/30')} />
                {conversation.deal ? `Bitimga biriktirilgan: ${conversation.deal.title}` : 'Bitim biriktirilmagan'}
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={(e) => handleActionClick(e, conversation.archivedAt ? 'unarchive' : 'archive')} className="gap-3 rounded-xl px-3 py-2 text-sm font-medium">
              <Archive size={16} className="text-neutral-500 dark:text-neutral-400" />
              {conversation.archivedAt ? "Arxivdan chiqarish" : "Arxivga qo'shish"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={(e) => handleActionClick(e, 'delete')} variant="destructive" className="gap-3 rounded-xl px-3 py-2 text-sm font-medium">
              <Trash size={16} />
              O'chirish
            </DropdownMenuItem>
            <DropdownMenuItem onClick={(e) => handleActionClick(e, 'block')} variant="destructive" className="gap-3 rounded-xl px-3 py-2 text-sm font-medium">
              <X size={16} />
              Bloklash
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
