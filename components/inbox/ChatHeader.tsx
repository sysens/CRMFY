'use client';

import React, { useCallback, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Phone,
  Info,
  RefreshCw,
  Archive,
  Ban,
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
import { toast } from 'sonner';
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
import {
  isConversationMuted,
  isGloballyMuted,
  subscribeToConversationMute,
  subscribeToGlobalMute,
  toggleConversationMute,
  toggleGlobalMute,
} from '@/lib/client/sound-manager';
import { useUtelSoftphone } from '@/components/utel/UtelSoftphoneProvider';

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

function toCallablePhone(value: string | null | undefined): string | null {
  const text = value?.trim()
  if (!text) return null
  const digits = text.replace(/\D/g, "")
  return digits.length >= 5 ? text : null
}

// Faqat shu kanallarda chat ID — telefon raqamining o'zi; messenjerlarda u ichki foydalanuvchi ID'si
const PHONE_CHAT_ID_PROVIDERS = new Set(['httpsms', 'sip', 'utel'])

export function getConversationCallTarget(conversation: Conversation): string | null {
  const contactPhone = toCallablePhone(conversation.contact?.phone)
  if (contactPhone) return contactPhone

  const identityPhone = conversation.contact?.identities
    ?.map((identity) => toCallablePhone(identity.phone))
    .find((phone): phone is string => Boolean(phone))
  if (identityPhone) return identityPhone

  const provider = conversation.channel?.provider ?? ''
  const chatId = conversation.externalChatId
  if (provider === 'whatsapp') {
    // Faqat raqam yoki telefon JID'i; LID va guruh ID'lari telefon emas
    return /^\+?(\d{5,20})(?::\d+)?(?:@s\.whatsapp\.net)?$/.exec(chatId)?.[1] ?? null
  }
  return PHONE_CHAT_ID_PROVIDERS.has(provider) ? toCallablePhone(chatId) : null
}

interface ConversationHeaderProps {
  onRefresh: () => void;
  loading: boolean;
  showArchived: boolean;
  onShowArchived: () => void;
  showBlocked: boolean;
  onShowBlocked: () => void;
  searchValue: string;
  onSearchChange: (value: string) => void;
  onOpenSms?: () => void;
  showSms?: boolean;
}

export function ConversationListHeader({
  onRefresh,
  loading,
  showArchived,
  onShowArchived,
  showBlocked,
  onShowBlocked,
  searchValue,
  onSearchChange,
  onOpenSms,
  showSms,
}: ConversationHeaderProps) {
  const muted = useSyncExternalStore(subscribeToGlobalMute, isGloballyMuted, () => false);
  const [searchExpanded, setSearchExpanded] = React.useState(false);
  const isSearchExpanded = searchExpanded || searchValue.trim().length > 0;

  const handleToggleMute = useCallback(() => {
    toggleGlobalMute();
  }, []);

  return (
    <div className="flex h-14 items-center justify-between border-b border-border/70 px-4">
      <div className="space-y-0.5">
        <h1 className="text-sm font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">Inbox</h1>
      </div>
      <div className="flex items-center gap-1">
        <div
          className={cn(
            "overflow-hidden transition-all duration-300 ease-out",
            isSearchExpanded ? "mr-1 max-w-[15rem] opacity-100" : "mr-0 max-w-0 opacity-0"
          )}
        >
          <div className="relative w-60">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500 dark:text-neutral-400" />
            <Input
              type="search"
              autoFocus={searchExpanded}
              placeholder="Chatlarni qidirish..."
              className="h-8 rounded-md border-border/70 bg-neutral-50 dark:bg-neutral-950/55 pl-9 shadow-none"
              value={searchValue}
              onChange={(e) => onSearchChange(e.target.value)}
              onBlur={() => {
                if (searchValue.trim().length === 0) {
                  setSearchExpanded(false);
                }
              }}
            />
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className={cn("h-8 w-8 rounded-md transition-colors", isSearchExpanded && "bg-primary/10 text-primary")}
          onClick={() => setSearchExpanded((prev) => !prev)}
          aria-label="Chatlarni qidirish"
          aria-expanded={isSearchExpanded}
        >
          <Search size={16} />
        </Button>
        <div
          className={cn(
            "flex items-center gap-1 overflow-hidden transition-all duration-300 ease-out",
            isSearchExpanded ? "pointer-events-none max-w-0 translate-x-2 opacity-0" : "max-w-[16rem] translate-x-0 opacity-100"
          )}
        >
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant={muted ? "secondary" : "ghost"}
              size="icon"
              className={cn("h-8 w-8 rounded-md", muted && "bg-primary/10 text-primary")}
              onClick={handleToggleMute}
              aria-label={muted ? "Ovozni yoqish" : "Ovozni o'chirish"}
            >
              {muted ? <BellOff size={16} /> : <Bell size={16} />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{muted ? "Ovozni yoqish" : "Ovozni o'chirish"}</TooltipContent>
        </Tooltip>
        {showSms && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" onClick={onOpenSms} className="h-8 w-8 rounded-md" aria-label="SMS yuborish">
                <MessageSquareText size={16} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>SMS yuborish</TooltipContent>
          </Tooltip>
        )}
        <Button variant="ghost" size="icon" onClick={onRefresh} className="h-8 w-8 rounded-md" aria-label="Yangilash" title="Yangilash">
          <RefreshCw size={16} className={cn(loading && "animate-spin")} />
        </Button>
        <Button
          variant={showArchived ? "secondary" : "ghost"}
          size="icon"
          className={cn("h-8 w-8 rounded-md", showArchived && "bg-primary/10 text-primary")}
          onClick={onShowArchived}
          aria-label="Arxivlangan chatlar"
          title="Arxivlangan chatlar"
          aria-pressed={showArchived}
        >
          <Archive size={16} />
        </Button>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant={showBlocked ? "secondary" : "ghost"}
              size="icon"
              className={cn("h-8 w-8 rounded-md", showBlocked && "bg-primary/10 text-primary")}
              onClick={onShowBlocked}
              aria-label="Bloklangan chatlar"
              aria-pressed={showBlocked}
            >
              <Ban size={16} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Bloklangan chatlar</TooltipContent>
        </Tooltip>
        </div>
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
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-500 dark:text-neutral-400 group-focus-within:text-primary transition-colors" />
        <Input
          type="search"
          placeholder="Chatlarni qidirish..."
          className="h-8 rounded-md border-border/70 bg-neutral-50 dark:bg-neutral-950/55 pl-9 shadow-none backdrop-blur"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    </div>
  );
}

interface FilterTabsProps {
  unreadOnly: boolean;
  /** Arxiv yoki bloklanganlar ochiq: bu tugmalarning hech biri joriy ro'yxatni ko'rsatmaydi */
  otherViewOpen: boolean;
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
  otherViewOpen,
  totalCount,
  unreadCount,
  selectedProvider,
  providerOptions,
  onShowAll,
  onShowUnread,
  onProviderChange,
}: FilterTabsProps) {
  const showingAll = !unreadOnly && !otherViewOpen;
  return (
    // Eng uzun manba nomi tugmalar yoniga sig'masa kesilmaydi, keyingi qatorga tushadi
    <div className="flex flex-wrap items-center gap-2 px-3 pb-3">
      <div className="flex shrink-0 items-start">
        <Button 
          variant={showingAll ? "secondary" : "ghost"} 
          aria-pressed={showingAll}
          size="sm" 
          className={cn(
            "relative mr-2 h-8 w-fit rounded-md px-2 pr-5 text-xs font-medium transition-all",
            showingAll && "bg-primary/10 text-primary shadow-none"
          )}
          onClick={onShowAll}
        >
          Barchasi
          <Badge
            variant={showingAll ? 'secondary' : 'outline'}
            className="absolute -right-1 -top-1 h-4 min-w-4 rounded-full px-1 text-[10px] leading-none"
          >
            {totalCount}
          </Badge>
        </Button>
        <Button 
          variant={unreadOnly ? "secondary" : "ghost"} 
          aria-pressed={unreadOnly}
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
          <SelectTrigger className="ml-auto h-8 min-w-0 gap-1 rounded-md px-2 text-xs" aria-label="Manba">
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
  /** Tor ekranda ro'yxat va chat navbat bilan ko'rinadi: ro'yxatga qaytish */
  onBack?: () => void;
}

export function ChatHeader({ conversation, showInfo, onToggleInfo, showScripts, onToggleScripts, contactStatusOverride, onBack }: ChatHeaderProps) {
  const displayName = getConversationDisplayName(conversation);
  const softphone = useUtelSoftphone();
  const callTarget = getConversationCallTarget(conversation);
  const contactProfileHref = conversation.contact?.id
    ? `/contacts/${encodeURIComponent(conversation.contact.id)}`
    : null;
  const status = contactStatusOverride ?? conversation.contactStatus;
  const isOnline = status?.isOnline ?? false;
  const lastSeenAt = status?.lastSeenAt;
  const statusText = isOnline
    ? 'Onlayn'
    : lastSeenAt
      ? formatLastSeen(lastSeenAt)
      : '—';
  const callBusy =
    softphone.status === "connecting" ||
    softphone.status === "calling" ||
    softphone.status === "ringing" ||
    softphone.status === "in-call";

  const handleCall = useCallback(async () => {
    if (!callTarget) {
      toast.error("Bu suhbatda telefon raqami topilmadi")
      return
    }
    await softphone.call(callTarget)
  }, [callTarget, softphone])

  return (
    <div className="relative z-20 flex h-14 items-center justify-between border-b border-border/70 bg-neutral-50/58 dark:bg-neutral-900/58 px-4 backdrop-blur-xl">
      <div className="flex min-w-0 items-center gap-3">
        {onBack && (
          <Button
            variant="ghost"
            size="icon"
            className="-ml-2 h-8 w-8 shrink-0 md:hidden"
            onClick={onBack}
            aria-label="Chatlar ro'yxatiga qaytish"
          >
            <ArrowLeft size={18} />
          </Button>
        )}
        <Avatar className="h-8 w-8 border border-border shadow-sm">
          <AvatarImage
            src={getConversationAvatarUrl(conversation)}
            alt={displayName}
            className="object-cover"
            referrerPolicy="no-referrer"
          />
          <AvatarFallback className="font-bold">{displayName.substring(0, 2).toUpperCase()}</AvatarFallback>
        </Avatar>
        <div className="flex min-w-0 flex-col">
          <div className="flex items-center gap-2">
            {contactProfileHref ? (
              <Link
                href={contactProfileHref}
                className="truncate py-0.5 text-sm font-semibold leading-none tracking-tight underline-offset-4 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {displayName}
              </Link>
            ) : (
              <span className="truncate py-0.5 text-sm font-semibold leading-none tracking-tight">
                {displayName}
              </span>
            )}
            {conversation.channel && (
              <PlatformIcon provider={conversation.channel.provider} className="w-4 h-4" />
            )}
          </div>
          <div className="flex items-center gap-2 mt-1">
            <span
              className={cn(
                'w-2 h-2 rounded-full shrink-0',
                isOnline ? 'bg-green-500 animate-pulse' : 'bg-neutral-500/50'
              )}
            />
            <span className="truncate text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              {statusText}
            </span>
          </div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <ConversationMuteButton conversationId={conversation.id} />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 rounded-md hover:bg-neutral-200/60 dark:hover:bg-neutral-800/60"
              onClick={() => void handleCall()}
              disabled={!callTarget || callBusy}
              aria-label="UTEL orqali qo'ng'iroq"
            >
              <Phone size={16} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{callTarget ? "UTEL orqali qo'ng'iroq" : "Telefon raqami topilmadi"}</TooltipContent>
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
                  showScripts && "border-primary bg-primary text-white hover:bg-primary/90"
                )}
                onClick={onToggleScripts}
                aria-label="Sotuv skriptlari"
                aria-pressed={showScripts}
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
                showInfo && "border-primary bg-primary text-white hover:bg-primary/90"
              )}
              onClick={onToggleInfo}
              aria-label="Chat tafsilotlari"
              aria-pressed={showInfo}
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
  const muted = useSyncExternalStore(
    (onChange) => subscribeToConversationMute(conversationId, onChange),
    () => isConversationMuted(conversationId),
    () => false
  );

  const handleToggle = useCallback(() => {
    toggleConversationMute(conversationId);
  }, [conversationId]);

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={cn("h-8 w-8 rounded-md hover:bg-neutral-200/60 dark:hover:bg-neutral-800/60", muted && "text-primary")}
          onClick={handleToggle}
          aria-label={muted ? "Chat ovozini yoqish" : "Chat ovozini o'chirish"}
        >
          {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{muted ? "Chat ovozini yoqish" : "Chat ovozini o'chirish"}</TooltipContent>
    </Tooltip>
  );
}
