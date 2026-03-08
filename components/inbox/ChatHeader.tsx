'use client';

import React from 'react';
import {
  Send,
  Phone,
  Video,
  Info,
  RefreshCw,
  Archive,
  Search,
  X,
} from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { uz } from 'date-fns/locale';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import type { Conversation } from '@/lib/types/inbox';
import { PlatformIcon, getMediaUrl } from './shared';

function formatLastSeen(lastSeenAt: string): string {
  try {
    const date = new Date(lastSeenAt);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    if (diffMs < 60 * 1000) return 'Hozirgina';
    return formatDistanceToNow(date, { addSuffix: true, locale: uz });
  } catch {
    return '—';
  }
}

interface ConversationHeaderProps {
  onRefresh: () => void;
  loading: boolean;
  showArchived: boolean;
  onShowArchived: () => void;
}

export function ConversationListHeader({
  onRefresh,
  loading,
  showArchived,
  onShowArchived,
}: ConversationHeaderProps) {
  return (
    <div className="flex h-[72px] items-center justify-between border-b px-6">
      <div className="space-y-0.5">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          Omnichannel inbox
        </p>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">Kiruvchi</h1>
      </div>
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon" onClick={onRefresh} className="h-9 w-9 rounded-full">
          <RefreshCw size={18} className={cn(loading && "animate-spin")} />
        </Button>
        <Button
          variant={showArchived ? "secondary" : "ghost"}
          size="icon"
          className={cn("h-9 w-9 rounded-full", showArchived && "bg-primary/10 text-primary")}
          onClick={onShowArchived}
        >
          <Archive size={18} />
        </Button>
      </div>
    </div>
  );
}

interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
}

export function ConversationSearchBar({ value, onChange }: SearchBarProps) {
  return (
    <div className="p-4 px-6 shrink-0">
      <div className="relative group">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
        <Input
          type="search"
          placeholder="Chatlarni qidirish..."
          className="h-11 rounded-2xl border-border/70 bg-background pl-9 shadow-none transition-all focus-visible:ring-2 focus-visible:ring-primary/10"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    </div>
  );
}

interface FilterTabsProps {
  unreadOnly: boolean;
  showArchived: boolean;
  onShowAll: () => void;
  onShowUnread: () => void;
  onShowArchived: () => void;
}

export function ConversationFilterTabs({
  unreadOnly,
  showArchived,
  onShowAll,
  onShowUnread,
  onShowArchived,
}: FilterTabsProps) {
  return (
    <div className="mb-4 grid shrink-0 grid-cols-3 gap-1 px-6">
      <Button 
        variant={!unreadOnly && !showArchived ? "secondary" : "ghost"} 
        size="sm" 
        className={cn(
          "h-9 rounded-xl text-xs font-medium transition-all",
          !unreadOnly && !showArchived && "bg-primary/10 text-primary shadow-none"
        )}
        onClick={onShowAll}
      >
        Barcha chatlar
      </Button>
      <Button 
        variant={unreadOnly && !showArchived ? "secondary" : "ghost"} 
        size="sm" 
        className={cn(
          "h-9 rounded-xl text-xs font-medium transition-all",
          unreadOnly && !showArchived && "bg-primary/10 text-primary shadow-none"
        )}
        onClick={onShowUnread}
      >
        O'qilmagan
      </Button>
      <Button
        variant={showArchived ? "secondary" : "ghost"}
        size="sm"
        className={cn(
          "h-9 rounded-xl text-xs font-medium transition-all",
          showArchived && "bg-primary/10 text-primary shadow-none"
        )}
        onClick={onShowArchived}
      >
        Arxiv
      </Button>
    </div>
  );
}

interface ChatHeaderProps {
  conversation: Conversation;
  showInfo: boolean;
  onToggleInfo: () => void;
  /** Real-time status override (Pusher dan) */
  contactStatusOverride?: { isOnline: boolean; lastSeenAt?: string };
}

export function ChatHeader({ conversation, showInfo, onToggleInfo, contactStatusOverride }: ChatHeaderProps) {
  const displayName = conversation.contact?.name || conversation.externalChatId;
  const status = contactStatusOverride ?? conversation.contactStatus;
  const isOnline = status?.isOnline ?? false;
  const lastSeenAt = status?.lastSeenAt;
  const statusText = isOnline
    ? 'Onlayn'
    : lastSeenAt
      ? formatLastSeen(lastSeenAt)
      : '—';

  return (
    <div className="relative z-20 flex h-[72px] items-center justify-between border-b bg-background/95 px-6 backdrop-blur">
      <div className="flex items-center gap-4">
        <Avatar className="h-10 w-10 border border-border shadow-sm">
          <AvatarImage src={getMediaUrl(conversation.contact?.avatarUrl || conversation.contact?.photoUrl)} />
          <AvatarFallback className="font-bold">{displayName.substring(0, 2).toUpperCase()}</AvatarFallback>
        </Avatar>
        <div className="flex flex-col">
          <div className="flex items-center gap-2">
            <span className="text-[15px] font-black leading-none tracking-tight">
              {displayName}
            </span>
            {conversation.channel && (
              <PlatformIcon provider={conversation.channel.provider} className="w-4 h-4" />
            )}
          </div>
          <div className="flex items-center gap-2 mt-1">
            <span
              className={cn(
                'w-2 h-2 rounded-full shrink-0',
                isOnline ? 'bg-green-500 animate-pulse' : 'bg-muted-foreground/50'
              )}
            />
            <span className="text-[11px] font-medium text-muted-foreground truncate">
              {statusText}
            </span>
          </div>
        </div>
      </div>
      <div className="flex items-center gap-1.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="h-10 w-10 rounded-full hover:bg-muted/60">
              <Phone size={18} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Qo'ng'iroq</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="h-10 w-10 rounded-full hover:bg-muted/60">
              <Video size={18} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Video qo'ng'iroq</TooltipContent>
        </Tooltip>
        <Separator orientation="vertical" className="mx-2 h-6" />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button 
              variant="secondary" 
              size="icon" 
              className={cn(
                "h-10 w-10 rounded-full border border-border shadow-none transition-all",
                showInfo && "border-primary bg-primary text-primary-foreground"
              )}
              onClick={onToggleInfo}
            >
              <Info size={18} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Chat tafsilotlari</TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}
