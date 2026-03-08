'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Check, Loader2, Trash, Archive, X, MoreHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { formatDistanceToNowStrict, formatDistanceToNow } from 'date-fns';
import { uz } from 'date-fns/locale';
import type { Conversation } from '@/lib/types/inbox';
import { PlatformIcon, getMediaUrl } from './shared';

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
  const [showActions, setShowActions] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const displayName = conversation.contact?.name || conversation.externalChatId;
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

  useEffect(() => {
    if (!showActions) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowActions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showActions]);

  const handleActionClick = (
    e: React.MouseEvent,
    action: 'archive' | 'unarchive' | 'delete' | 'block'
  ) => {
    e.stopPropagation();
    setShowActions(false);
    onAction(conversation.id, action);
  };

  return (
    <div 
      onClick={onClick}
      className={cn(
        "group relative mx-2 mb-1 flex cursor-pointer items-center gap-3 rounded-2xl border px-3 py-3 text-left transition-all",
        isActive
          ? "border-primary/20 bg-primary/8 shadow-sm"
          : "border-transparent bg-transparent hover:border-border/70 hover:bg-background/80",
        conversation.archivedAt && "opacity-75"
      )}
    >
      <div className="relative shrink-0">
        <Avatar className="h-12 w-12 border border-border shadow-sm">
          <AvatarImage src={getMediaUrl(conversation.contact?.avatarUrl || conversation.contact?.photoUrl)} />
          <AvatarFallback className="bg-primary/5 text-primary text-xs font-bold">
            {displayName.substring(0, 2).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        {conversation.channel && (
          <div className="absolute -bottom-1 -right-1">
             <PlatformIcon provider={conversation.channel.provider} className="w-5 h-5 border-2 border-background" />
          </div>
        )}
      </div>

      <div className="flex-1 min-w-0 flex flex-col gap-0.5">
        <div className="flex items-center justify-between">
          <span className="font-bold truncate text-foreground text-[15px] leading-tight">
            {displayName}
          </span>
          <span className={cn("text-[11px] shrink-0", isActive ? "text-foreground/70" : "text-muted-foreground")}>
            {lastMsgTime}
          </span>
        </div>
        {statusLabel != null && (
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span
              className={cn(
                'w-1.5 h-1.5 rounded-full shrink-0',
                isOnline ? 'bg-green-500' : 'bg-muted-foreground/50'
              )}
            />
            <span className="truncate">{statusLabel}</span>
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          <div className="text-[13px] text-muted-foreground truncate line-clamp-1 flex-1">
            {conversation.lastMessage ? (
              <>
                {conversation.lastMessage.direction === 'out' && <Check size={14} className="inline mr-1 text-blue-500" />}
                {conversation.lastMessage.text}
              </>
            ) : (
              <span className="italic text-xs opacity-50">Xabarlar yo'q</span>
            )}
          </div>
          
          {conversation.unreadCount > 0 && (
            <div className="shrink-0 h-5 min-w-[20px] px-1.5 rounded-full bg-green-500 text-white text-[10px] font-black flex items-center justify-center shadow-sm">
              {conversation.unreadCount}
            </div>
          )}
        </div>
      </div>

      <div 
        className={cn(
          "absolute right-2 top-1/2 z-20 -translate-y-1/2 transition-opacity",
          showActions ? "opacity-100" : "opacity-0 group-hover:opacity-100"
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative" ref={dropdownRef}>
          <Button 
            variant="secondary" 
            size="icon" 
            className="h-9 w-9 rounded-full border border-border/70 bg-background shadow-sm transition-transform hover:scale-105"
            onClick={() => setShowActions(!showActions)}
          >
            <MoreHorizontal size={18} />
          </Button>
          
          {showActions && (
            <div className="absolute right-0 top-full z-40 mt-2 w-56 overflow-hidden rounded-2xl border border-border/70 bg-popover py-2 text-popover-foreground shadow-2xl animate-in fade-in zoom-in-95 duration-200">
                <div className="mb-1 border-b border-border bg-muted/30 px-4 py-2">
                  <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Chat ma'lumotlari</p>
                  <div className="text-xs font-bold truncate mt-0.5 flex items-center gap-1.5">
                    {conversation.deal ? (
                      <>
                        <div className="w-2 h-2 rounded-full bg-blue-500" />
                        Bitimga biriktirilgan: {conversation.deal.title}
                      </>
                    ) : (
                      <>
                        <div className="w-2 h-2 rounded-full bg-muted-foreground/30" />
                        Bitim biriktirilmagan
                      </>
                    )}
                  </div>
                </div>
              
              <div className="p-1">
                <button 
                  onClick={(e) => handleActionClick(e, conversation.archivedAt ? 'unarchive' : 'archive')}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors hover:bg-accent"
                >
                  <Archive size={16} className="text-muted-foreground" />
                  {conversation.archivedAt ? "Arxivdan chiqarish" : "Arxivga qo'shish"}
                </button>
                <Separator className="my-1 mx-2" />
                <button 
                  onClick={(e) => handleActionClick(e, 'delete')}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-destructive transition-colors hover:bg-destructive/10"
                >
                  <Trash size={16} />
                  O'chirish
                </button>
                <button 
                  onClick={(e) => handleActionClick(e, 'block')}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-destructive transition-colors hover:bg-destructive/10"
                >
                  <X size={16} />
                  Bloklash
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
