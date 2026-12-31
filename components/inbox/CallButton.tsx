'use client';

import React from 'react';
import { Phone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useTelegramCall } from '@/components/telegram-call/TelegramCallPanel';
import { useUtelSoftphone } from '@/components/utel/UtelSoftphoneProvider';
import { isTelegramCallActive, startTelegramCall } from '@/lib/client/telegram-call';
import type { Conversation } from '@/lib/types/inbox';
import { PlatformIcon, getConversationAvatarUrl, getConversationDisplayName } from './shared';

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

interface CallButtonProps {
  conversation: Conversation;
  /** Xabar yozish huquqi: Telegram orqali qo'ng'iroq qilish uchun ham shu kerak */
  canCall?: boolean;
  className?: string;
  children: React.ReactNode;
}

/** Mijozga Telegram yoki UTEL orqali qo'ng'iroq; ikkalasi ham mumkin bo'lsa, qaysi biri ekanini so'raydi */
export function CallButton({ conversation, canCall, className, children }: CallButtonProps) {
  const softphone = useUtelSoftphone();
  const telegramCall = useTelegramCall();
  const callTarget = getConversationCallTarget(conversation);
  const isBusy =
    ['connecting', 'calling', 'ringing', 'in-call'].includes(softphone.status) || isTelegramCallActive(telegramCall);

  const hasTelegramCall = canCall && conversation.channel?.provider === 'telegram';
  const hasUtelCall = !hasTelegramCall || Boolean(callTarget && softphone.config?.enabled);
  const handleTelegramCall = () =>
    startTelegramCall({
      conversationId: conversation.id,
      name: getConversationDisplayName(conversation),
      avatarUrl: getConversationAvatarUrl(conversation),
    });
  const handleUtelCall = () => {
    if (callTarget) void softphone.call(callTarget);
  };

  if (hasTelegramCall && hasUtelCall) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className={className}
            disabled={isBusy}
            aria-label="Qo'ng'iroq qilish"
            title="Qo'ng'iroq qilish"
          >
            {children}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60 rounded-xl">
          <DropdownMenuItem onSelect={handleTelegramCall}>
            <PlatformIcon provider="telegram" className="size-4" />
            Telegram orqali
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={handleUtelCall}>
            <Phone />
            UTEL orqali, {callTarget}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  const label = hasTelegramCall ? "Telegram orqali qo'ng'iroq" : "UTEL orqali qo'ng'iroq";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={className}
          onClick={hasTelegramCall ? handleTelegramCall : handleUtelCall}
          disabled={isBusy || (!hasTelegramCall && !callTarget)}
          aria-label={label}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
