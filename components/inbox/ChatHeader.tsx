'use client';

import React, { useSyncExternalStore } from 'react';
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
  Image as ImageIcon,
  MoreVertical,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
import type { Conversation, ConversationContactStatus } from '@/lib/types/inbox';
import { CallButton } from './CallButton';
import {
  CHAT_ICON_BUTTON,
  PlatformIcon,
  getAvatarColor,
  getConversationAvatarUrl,
  describeContactStatus,
  getConversationDisplayName,
  getProviderLabel,
  useConversationMuted,
} from './shared';
import {
  isGloballyMuted,
  subscribeToGlobalMute,
  toggleConversationMute,
  toggleGlobalMute,
} from '@/lib/client/sound-manager';

const HEADER_BUTTON = cn(CHAT_ICON_BUTTON, 'size-9 [&_svg]:size-[18px]');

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
  const muteLabel = muted ? "Ovozni yoqish" : "Ovozni o'chirish";
  const pressed = 'bg-(--chat-accent) text-white dark:bg-(--chat-accent)';

  return (
    <div className="px-2 pt-1">
      <div className="flex h-13 items-center justify-between pl-3">
        <h1 className="text-xl font-medium text-(--chat-text)">Inbox</h1>
        <div className="flex items-center">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className={cn(HEADER_BUTTON, muted && pressed)}
                onClick={toggleGlobalMute}
                aria-label={muteLabel}
              >
                {muted ? <BellOff /> : <Bell />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{muteLabel}</TooltipContent>
          </Tooltip>
          {showSms && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" onClick={onOpenSms} className={HEADER_BUTTON} aria-label="SMS yuborish">
                  <MessageSquareText />
                </Button>
              </TooltipTrigger>
              <TooltipContent>SMS yuborish</TooltipContent>
            </Tooltip>
          )}
          <Button variant="ghost" size="icon" onClick={onRefresh} className={HEADER_BUTTON} aria-label="Yangilash" title="Yangilash">
            <RefreshCw className={cn(loading && "animate-spin")} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className={cn(HEADER_BUTTON, showArchived && pressed)}
            onClick={onShowArchived}
            aria-label="Arxivlangan chatlar"
            title="Arxivlangan chatlar"
            aria-pressed={showArchived}
          >
            <Archive />
          </Button>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className={cn(HEADER_BUTTON, showBlocked && pressed)}
                onClick={onShowBlocked}
                aria-label="Bloklangan chatlar"
                aria-pressed={showBlocked}
              >
                <Ban />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Bloklangan chatlar</TooltipContent>
          </Tooltip>
        </div>
      </div>
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-(--chat-secondary)" />
        <Input
          type="search"
          aria-label="Chatlarni qidirish"
          placeholder="Qidirish"
          className="h-11 rounded-full border-2 border-transparent bg-(--chat-field) pl-12 text-base text-(--chat-text) shadow-none placeholder:text-(--chat-secondary) focus-visible:border-(--chat-accent) focus-visible:ring-0 md:text-base dark:bg-(--chat-field)"
          value={searchValue}
          onChange={(e) => onSearchChange(e.target.value)}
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
  const tabs = [
    { label: 'Barchasi', count: totalCount, selected: !unreadOnly && !otherViewOpen, onClick: onShowAll },
    { label: "O'qilmagan", count: unreadCount, selected: unreadOnly, onClick: onShowUnread },
  ];
  return (
    // Eng uzun manba nomi tugmalar yoniga sig'masa kesilmaydi, keyingi qatorga tushadi
    <div className="flex flex-wrap items-center gap-1 px-2 py-2">
      {tabs.map(({ label, count, selected, onClick }) => (
        <button
          key={label}
          type="button"
          aria-pressed={selected}
          onClick={onClick}
          className={cn(
            'flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--chat-accent)',
            selected ? 'bg-(--chat-accent) text-white' : 'text-(--chat-secondary) hover:bg-(--chat-secondary)/12'
          )}
        >
          {label}
          <span className="tabular-nums">{count}</span>
        </button>
      ))}
      <Select value={selectedProvider} onValueChange={onProviderChange}>
          <SelectTrigger className="ml-auto h-8 min-w-0 gap-1 rounded-full border-0 bg-transparent px-3 text-sm text-(--chat-secondary) shadow-none hover:bg-(--chat-secondary)/12 dark:bg-transparent" aria-label="Manba">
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
  contactStatusOverride?: ConversationContactStatus;
  onChangeWallpaper: () => void;
  /** Faqat xodimning o'zi qo'ygan fon bo'lsa */
  onClearWallpaper?: () => void;
  /** Tor ekranda ro'yxat va chat navbat bilan ko'rinadi: ro'yxatga qaytish */
  onBack?: () => void;
  /** Xabar yozish huquqi: mijozga qo'ng'iroq qilish uchun ham shu kerak */
  canCall?: boolean;
}

export function ChatHeader({
  conversation,
  showInfo,
  onToggleInfo,
  showScripts,
  onToggleScripts,
  contactStatusOverride,
  onChangeWallpaper,
  onClearWallpaper,
  onBack,
  canCall,
}: ChatHeaderProps) {
  const displayName = getConversationDisplayName(conversation);
  const contactProfileHref = conversation.contact?.id
    ? `/contacts/${encodeURIComponent(conversation.contact.id)}`
    : null;
  const { isOnline, label: statusText } = describeContactStatus(contactStatusOverride ?? conversation.contactStatus);
  const muted = useConversationMuted(conversation.id);
  const pressed = 'bg-(--chat-accent) text-white dark:bg-(--chat-accent) hover:bg-(--chat-accent)/90 hover:text-white dark:hover:bg-(--chat-accent)/90';

  return (
    // Tagidan xabarlar o'tadi: atrofidagi bo'sh joy bosishni to'smaydi
    <div className="pointer-events-none sticky top-0 z-20 shrink-0 px-2 pt-2 md:px-4 md:pt-4">
      <div className="pointer-events-auto mx-auto flex h-12 max-w-[696px] items-center gap-3 rounded-full bg-(--chat-panel) px-1 text-(--chat-text) shadow-[0_1px_5px_-1px_rgb(0_0_0/0.21)]">
        {onBack && (
          <Button
            variant="ghost"
            size="icon"
            className={cn(CHAT_ICON_BUTTON, '-mr-3 md:hidden')}
            onClick={onBack}
            aria-label="Chatlar ro'yxatiga qaytish"
          >
            <ArrowLeft />
          </Button>
        )}
        <Avatar className="size-10">
          <AvatarImage
            src={getConversationAvatarUrl(conversation)}
            alt={displayName}
            className="object-cover"
            referrerPolicy="no-referrer"
          />
          <AvatarFallback className={getAvatarColor(conversation.id)}>{displayName.substring(0, 2).toUpperCase()}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-base/5 font-medium">
            {contactProfileHref ? (
              <Link
                href={contactProfileHref}
                className="truncate rounded-sm hover:text-(--chat-link) focus-visible:outline-2 focus-visible:outline-(--chat-accent)"
              >
                {displayName}
              </Link>
            ) : (
              <span className="truncate">{displayName}</span>
            )}
            {conversation.channel && (
              <PlatformIcon provider={conversation.channel.provider} className="size-4 shrink-0" />
            )}
            {muted && <VolumeX role="img" aria-label="Ovozi o'chirilgan" className="size-4 shrink-0 text-(--chat-secondary)" />}
          </div>
          {/* Instagram, WhatsApp va boshqa kanallar bu holatni bermaydi */}
          {statusText && (
            <p className={cn('truncate text-sm/[18px]', isOnline ? 'text-(--chat-link)' : 'text-(--chat-secondary)')}>
              {statusText}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center">
          <CallButton conversation={conversation} canCall={canCall} className={CHAT_ICON_BUTTON}>
            <Phone />
          </CallButton>
          {onToggleScripts && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className={cn(CHAT_ICON_BUTTON, showScripts && pressed)}
                  onClick={onToggleScripts}
                  aria-label="Sotuv skriptlari"
                  aria-pressed={showScripts}
                >
                  <BookOpen />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Sotuv skriptlari</TooltipContent>
            </Tooltip>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className={cn(CHAT_ICON_BUTTON, showInfo && pressed)}
                onClick={onToggleInfo}
                aria-label="Chat tafsilotlari"
                aria-pressed={showInfo}
              >
                <Info />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Chat tafsilotlari</TooltipContent>
          </Tooltip>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className={CHAT_ICON_BUTTON} aria-label="Chat sozlamalari">
                <MoreVertical />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60 rounded-xl">
              <DropdownMenuItem onSelect={() => toggleConversationMute(conversation.id)}>
                {muted ? <Volume2 /> : <VolumeX />}
                {muted ? "Chat ovozini yoqish" : "Chat ovozini o'chirish"}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onChangeWallpaper}>
                <ImageIcon />
                Chat fonini o&apos;zgartirish
              </DropdownMenuItem>
              {onClearWallpaper && (
                <DropdownMenuItem onSelect={onClearWallpaper}>
                  <X />
                  Chat fonini olib tashlash
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </div>
  );
}
