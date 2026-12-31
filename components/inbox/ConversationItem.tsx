'use client';

import React from 'react';
import { Archive, Ban, Check, CheckCheck, Clock, ExternalLink, MoreHorizontal, Trash, Volume2, VolumeX, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toggleConversationMute } from '@/lib/client/sound-manager';
import { cn } from '@/lib/utils';
import { formatUzDate } from '@/lib/shared/uz-date';
import type { Conversation, ConversationContactStatus, ConversationLastMessage } from '@/lib/types/inbox';
import { getLocationLabel } from './location';
import {
  PlatformIcon,
  getAvatarColor,
  getConversationAvatarUrl,
  describeContactStatus,
  getConversationDisplayName,
  getLocalTimeString,
  parseMessageDate,
  useConversationMuted,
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
  contactStatusOverride?: ConversationContactStatus;
}

/** Matnsiz xabar ro'yxatda bo'sh qator bo'lib ko'rinmasin */
function getMediaLabel(mediaType: string | null | undefined): string {
  if (!mediaType) return 'Media xabar';
  if (/^(image\/webp|sticker|video_sticker|application\/x-tgsticker)$/i.test(mediaType)) return 'Stiker';
  if (mediaType === 'animation') return 'GIF';
  if (/^image/i.test(mediaType)) return 'Rasm';
  if (/^video/i.test(mediaType)) return 'Video';
  if (/^(audio|voice)/i.test(mediaType)) return 'Audio';
  return 'Fayl';
}

function getPreview({ text, mediaType }: ConversationLastMessage): string {
  if (!text) return getMediaLabel(mediaType);
  return getLocationLabel(text) ?? text;
}

/** Bugungi xabarning soati, "Kecha", eskirog'ining sanasi */
function getListTime(lastMessageAt: string | null | undefined): string {
  const date = lastMessageAt ? parseMessageDate(lastMessageAt) : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return getLocalTimeString(lastMessageAt!);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Kecha';
  return formatUzDate(date, { year: date.getFullYear() !== now.getFullYear() });
}

export function ConversationItem({ conversation, isActive, onClick, onAction, canEdit, canDelete, contactStatusOverride }: ConversationItemProps) {
  const displayName = getConversationDisplayName(conversation);
  const { isOnline } = describeContactStatus(contactStatusOverride ?? conversation.contactStatus);
  const { lastMessage } = conversation;
  const DeliveryIcon = lastMessage?.status === 'pending' ? Clock : lastMessage?.status === 'read' ? CheckCheck : Check;
  const secondary = isActive ? 'text-white' : 'text-(--chat-secondary)';

  const isMuted = useConversationMuted(conversation.id);

  /** "⋯" tugmasi va o'ng tugma bitta ro'yxatni ochadi */
  const renderActions = (Item: typeof DropdownMenuItem | typeof ContextMenuItem) => {
    const className = 'gap-3 rounded-xl px-3 py-2 text-sm font-medium';
    const act = (action: Parameters<typeof onAction>[1]) => () => onAction(conversation.id, action);
    return (
      <>
        <Item className={className} onSelect={() => window.open(`/inbox?id=${conversation.id}`, '_blank', 'noopener')}>
          <ExternalLink />
          Yangi oynada ochish
        </Item>
        <Item className={className} onSelect={() => toggleConversationMute(conversation.id)}>
          {isMuted ? <Volume2 /> : <VolumeX />}
          {isMuted ? 'Ovozini yoqish' : "Ovozini o'chirish"}
        </Item>
        {canEdit && (
          <>
            <Item className={className} onSelect={act(conversation.archivedAt ? 'unarchive' : 'archive')}>
              <Archive />
              {conversation.archivedAt ? 'Arxivdan chiqarish' : "Arxivga qo'shish"}
            </Item>
            <Item className={className} onSelect={act(conversation.blockedAt ? 'unblock' : 'block')}>
              <Ban />
              {conversation.blockedAt ? 'Blokdan chiqarish' : 'Bloklash'}
            </Item>
          </>
        )}
        {canDelete && (
          <Item className={className} variant="destructive" onSelect={act('delete')}>
            <Trash />
            O&apos;chirish
          </Item>
        )}
      </>
    );
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          onClick={onClick}
          className={cn(
            'group relative flex h-[72px] w-full min-w-0 cursor-pointer items-center gap-[9px] rounded-2xl px-[9px]',
            isActive ? 'bg-(--chat-accent) text-white' : 'text-(--chat-text) hover:bg-(--chat-secondary)/10',
            conversation.archivedAt && 'opacity-75'
          )}
        >
          <div className="relative shrink-0">
            <Avatar className="size-[54px]">
              <AvatarImage
                src={getConversationAvatarUrl(conversation)}
                alt={displayName}
                className="object-cover"
                referrerPolicy="no-referrer"
              />
              <AvatarFallback className={cn('text-xl', getAvatarColor(conversation.id))}>
                {displayName.substring(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            {isOnline && (
              <span
                role="img"
                aria-label="Onlayn"
                title="Onlayn"
                className={cn('absolute right-0.5 top-0.5 size-3 rounded-full border-2 bg-green-500', isActive ? 'border-(--chat-accent)' : 'border-(--chat-panel)')}
              />
            )}
            {conversation.channel && (
              <PlatformIcon
                provider={conversation.channel.provider}
                className={cn('absolute -right-0.5 -bottom-0.5 size-5 border-2 shadow-none', isActive ? 'border-(--chat-accent)' : 'border-(--chat-panel)')}
              />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex h-6 items-center gap-2">
              {/* Bosilganda hodisa qatorning onClick'iga ko'tariladi: klaviatura bilan ham ochiladi */}
              <button
                type="button"
                aria-current={isActive ? 'true' : undefined}
                className="min-w-0 cursor-pointer truncate rounded-sm text-left text-base font-medium outline-none focus-visible:outline-2 focus-visible:outline-current"
              >
                {displayName}
              </button>
              <span className={cn('ml-auto flex shrink-0 items-center gap-0.5 text-xs', secondary)}>
                {lastMessage?.direction === 'out' &&
                  (lastMessage.status === 'failed' ? (
                    <span role="img" aria-label="Yuborilmadi" title="Yuborilmadi">
                      <X size={16} className={cn(!isActive && 'text-red-600 dark:text-red-400')} />
                    </span>
                  ) : (
                    <DeliveryIcon size={16} className={cn(!isActive && 'text-(--chat-link)')} />
                  ))}
                {getListTime(conversation.lastMessageAt)}
              </span>
            </div>
            <div className="flex h-6 items-center gap-2">
              <p className={cn('min-w-0 flex-1 truncate text-base', secondary)}>
                {lastMessage ? getPreview(lastMessage) : "Xabarlar yo'q"}
              </p>
              {conversation.unreadCount > 0 && (
                // Sensorli ekranda pastki burchakda amallar tugmasi doim turadi
                <span
                  className={cn(
                    'inline-flex h-[22px] min-w-[22px] shrink-0 items-center justify-center rounded-full px-1.5 text-sm font-medium pointer-coarse:mr-9',
                    isActive ? 'bg-white text-(--chat-accent)' : 'bg-(--chat-accent) text-white'
                  )}
                >
                  {conversation.unreadCount > 99 ? '99+' : conversation.unreadCount}
                </span>
              )}
            </div>
          </div>

          <div className="absolute right-1.5 bottom-1.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 has-data-[state=open]:opacity-100 pointer-coarse:opacity-100" onClick={(e) => e.stopPropagation()}>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Chat amallari"
                  className="size-8 rounded-full bg-(--chat-panel) dark:bg-(--chat-panel) text-(--chat-secondary) shadow-sm hover:bg-(--chat-field) hover:text-(--chat-text) dark:hover:bg-(--chat-field)"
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
                <DropdownMenuSeparator />
                {renderActions(DropdownMenuItem)}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-56 rounded-2xl border-border/70 p-2 shadow-xl">
        {renderActions(ContextMenuItem)}
      </ContextMenuContent>
    </ContextMenu>
  );
}
