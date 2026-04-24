'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Phone,
  Video,
  Info,
  RefreshCw,
  Archive,
  MessageSquareText,
  Search,
  Bell,
  BellOff,
  VolumeX,
  Volume2,
  BookOpen,
} from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { uz } from 'date-fns/locale';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import type { Conversation } from '@/lib/types/inbox';
import {
  PlatformIcon,
  getConversationAvatarUrl,
  getConversationDisplayName,
  getProviderLabel,
} from './shared';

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
  onOpenSms?: () => void;
  showSms?: boolean;
}

export function ConversationListHeader({
  onRefresh,
  loading,
  showArchived,
  onShowArchived,
  onOpenSms,
  showSms,
}: ConversationHeaderProps) {
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    const { isGloballyMuted } = require('@/lib/client/sound-manager');
    setMuted(isGloballyMuted());

    const handler = (e: CustomEvent<{ muted: boolean }>) => setMuted(e.detail.muted);
    window.addEventListener('crmfy:mute-changed', handler as EventListener);
    return () => window.removeEventListener('crmfy:mute-changed', handler as EventListener);
  }, []);

  const handleToggleMute = useCallback(() => {
    const { toggleGlobalMute } = require('@/lib/client/sound-manager');
    toggleGlobalMute();
  }, []);

  return (
    <div className="flex h-14 items-center justify-between border-b px-4">
      <div className="space-y-0.5">
        <h1 className="text-sm font-semibold tracking-tight text-foreground">Inbox</h1>
      </div>
      <div className="flex items-center gap-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant={muted ? "secondary" : "ghost"}
              size="icon"
              className={cn("h-8 w-8 rounded-md", muted && "bg-orange-500/10 text-orange-500")}
              onClick={handleToggleMute}
            >
              {muted ? <BellOff size={16} /> : <Bell size={16} />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{muted ? "Ovozni yoqish" : "Ovozni o'chirish"}</TooltipContent>
        </Tooltip>
        {showSms && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" onClick={onOpenSms} className="h-8 w-8 rounded-md">
                <MessageSquareText size={16} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>SMS yuborish</TooltipContent>
          </Tooltip>
        )}
        <Button variant="ghost" size="icon" onClick={onRefresh} className="h-8 w-8 rounded-md">
          <RefreshCw size={16} className={cn(loading && "animate-spin")} />
        </Button>
        <Button
          variant={showArchived ? "secondary" : "ghost"}
          size="icon"
          className={cn("h-8 w-8 rounded-md", showArchived && "bg-primary/10 text-primary")}
          onClick={onShowArchived}
        >
          <Archive size={16} />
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
    <div className="shrink-0 px-4 py-3">
      <div className="relative group">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
        <Input
          type="search"
          placeholder="Chatlarni qidirish..."
          className="h-8 rounded-md border-border bg-background pl-9 shadow-none"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    </div>
  );
}

interface FilterTabsProps {
  unreadOnly: boolean;
  totalCount: number;
  unreadCount: number;
  selectedProvider: string;
  providerOptions: string[];
  onShowAll: () => void;
  onShowUnread: () => void;
  onProviderChange: (provider: string) => void;
}

export function ConversationFilterTabs({
  unreadOnly,
  totalCount,
  unreadCount,
  selectedProvider,
  providerOptions,
  onShowAll,
  onShowUnread,
  onProviderChange,
}: FilterTabsProps) {
  return (
    <div className="flex items-center gap-2 px-3 pb-3">
      <div className="w-full flex items-start justify-start min-w-0 ">
        <Button 
          variant={!unreadOnly ? "secondary" : "ghost"} 
          size="sm" 
          className={cn(
            "relative mr-2 h-8 w-fit rounded-md px-2 pr-5 text-xs font-medium transition-all",
            !unreadOnly && "bg-primary/10 text-primary shadow-none"
          )}
          onClick={onShowAll}
        >
          Barchasi
          <Badge
            variant={!unreadOnly ? 'secondary' : 'outline'}
            className="absolute -right-1 -top-1 h-4 min-w-4 rounded-full px-1 text-[10px] leading-none"
          >
            {totalCount}
          </Badge>
        </Button>
        <Button 
          variant={unreadOnly ? "secondary" : "ghost"} 
          size="sm" 
          className={cn(
            "relative h-8 rounded-md px-2 pr-5 text-xs font-medium transition-all",
            unreadOnly && "bg-primary/10 text-primary shadow-none"
          )}
          onClick={onShowUnread}
        >
          O'qilmagan
          <Badge
            variant={unreadOnly ? 'secondary' : 'outline'}
            className="absolute -right-1 -top-1 h-4 min-w-4 rounded-full px-1 text-[10px] leading-none"
          >
            {unreadCount}
          </Badge>
        </Button>
      </div>
      <Select value={selectedProvider} onValueChange={onProviderChange}>
          <SelectTrigger className="h-8 rounded-md text-xs">
            <SelectValue placeholder="Manba" />
          </SelectTrigger>
        <SelectContent align="end">
          <SelectItem value="all">Barchasi</SelectItem>
          {providerOptions.map((provider) => (
            <SelectItem key={provider} value={provider}>
              {getProviderLabel(provider)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

interface ChatHeaderProps {
  conversation: Conversation;
  showInfo: boolean;
  onToggleInfo: () => void;
  showScripts?: boolean;
  onToggleScripts?: () => void;
  /** Real-time status override (Pusher dan) */
  contactStatusOverride?: { isOnline: boolean; lastSeenAt?: string };
}

export function ChatHeader({ conversation, showInfo, onToggleInfo, showScripts, onToggleScripts, contactStatusOverride }: ChatHeaderProps) {
  const displayName = getConversationDisplayName(conversation);
  const status = contactStatusOverride ?? conversation.contactStatus;
  const isOnline = status?.isOnline ?? false;
  const lastSeenAt = status?.lastSeenAt;
  const statusText = isOnline
    ? 'Onlayn'
    : lastSeenAt
      ? formatLastSeen(lastSeenAt)
      : '—';

  return (
    <div className="relative z-20 flex h-14 items-center justify-between border-b bg-background px-4">
      <div className="flex items-center gap-3">
        <Avatar className="h-8 w-8 border border-border shadow-sm">
          <AvatarImage src={getConversationAvatarUrl(conversation)} />
          <AvatarFallback className="font-bold">{displayName.substring(0, 2).toUpperCase()}</AvatarFallback>
        </Avatar>
        <div className="flex flex-col">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold leading-none tracking-tight">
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
            <span className="truncate text-[11px] font-medium text-muted-foreground">
              {statusText}
            </span>
          </div>
        </div>
      </div>
      <div className="flex items-center gap-1.5">
        <ConversationMuteButton conversationId={conversation.id} />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8 rounded-md hover:bg-muted/60">
              <Phone size={16} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Qo'ng'iroq</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8 rounded-md hover:bg-muted/60">
              <Video size={16} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Video qo'ng'iroq</TooltipContent>
        </Tooltip>
        <Separator orientation="vertical" className="mx-1 h-5" />
        {onToggleScripts && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button 
                variant="secondary" 
                size="icon" 
                className={cn(
                  "h-8 w-8 rounded-md border border-border shadow-none transition-all mr-1",
                  showScripts && "border-primary bg-primary text-primary-foreground"
                )}
                onClick={onToggleScripts}
              >
                <BookOpen size={16} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Sotuv skriptlari</TooltipContent>
          </Tooltip>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button 
              variant="secondary" 
              size="icon" 
              className={cn(
                "h-8 w-8 rounded-md border border-border shadow-none transition-all",
                showInfo && "border-primary bg-primary text-primary-foreground"
              )}
              onClick={onToggleInfo}
            >
              <Info size={16} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Chat tafsilotlari</TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}

/** Per-conversation mute toggle button */
function ConversationMuteButton({ conversationId }: { conversationId: string }) {
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    const { isConversationMuted } = require('@/lib/client/sound-manager');
    setMuted(isConversationMuted(conversationId));
  }, [conversationId]);

  const handleToggle = useCallback(() => {
    const { toggleConversationMute } = require('@/lib/client/sound-manager');
    const nowMuted = toggleConversationMute(conversationId);
    setMuted(nowMuted);
  }, [conversationId]);

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={cn("h-8 w-8 rounded-md hover:bg-muted/60", muted && "text-orange-500")}
          onClick={handleToggle}
        >
          {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{muted ? "Chatni bezzvuk qilish bekor" : "Chatni bezzvukka olish"}</TooltipContent>
    </Tooltip>
  );
}
