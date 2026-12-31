'use client';

import React from 'react';
import Link from 'next/link';
import {
  Archive,
  AtSign,
  Ban,
  Bell,
  BellOff,
  Briefcase,
  ChevronRight,
  Hash,
  Link2,
  Mail,
  MoreVertical,
  Phone,
  Trash,
  User,
  UserPlus,
  X,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toggleConversationMute } from '@/lib/client/sound-manager';
import { cn } from '@/lib/utils';
import type { Conversation, ConversationContactStatus, Message } from '@/lib/types/inbox';
import { CallButton, getConversationCallTarget } from './CallButton';
import { SharedMedia } from './SharedMedia';
import {
  CHAT_ICON_BUTTON,
  copyText,
  describeContactStatus,
  getAvatarColor,
  getConversationAvatarUrl,
  getConversationDisplayName,
  getProviderLabel,
  useConversationMuted,
} from './shared';

const ACTION =
  'flex h-[58px] w-full flex-col items-center justify-center gap-1 rounded-2xl bg-(--chat-panel) text-xs font-normal text-(--chat-text) dark:bg-(--chat-panel) hover:bg-(--chat-secondary)/15 hover:text-(--chat-text) dark:hover:bg-(--chat-secondary)/15';
const MENU_ITEM = 'gap-3 rounded-xl px-3 py-2 text-sm font-medium';

interface RowProps {
  icon: LucideIcon;
  /** Belgining rangi */
  color: string;
  value: string;
  label?: string;
  href?: string;
  onClick?: () => void;
}

function Row({ icon: Icon, color, value, label, href, onClick }: RowProps) {
  const content = (
    <>
      <span className={cn('grid size-[30px] shrink-0 place-items-center rounded-lg text-white', color)}>
        <Icon size={18} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-base/[22px]">{value}</span>
        {label && <span className="block text-sm/[18px] text-(--chat-secondary)">{label}</span>}
      </span>
      {href && <ChevronRight size={18} aria-hidden className="shrink-0 text-(--chat-secondary)" />}
    </>
  );
  const className = 'flex min-h-14 w-full items-center gap-6 px-5 py-2 text-left';
  const interactive =
    'cursor-pointer transition-colors hover:bg-(--chat-secondary)/8 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--chat-accent)';

  if (href) return <Link href={href} className={cn(className, interactive)}>{content}</Link>;
  if (onClick) return <button type="button" onClick={onClick} className={cn(className, interactive)}>{content}</button>;
  return <div className={className}>{content}</div>;
}

function CopyRow(props: Omit<RowProps, 'href' | 'onClick'>) {
  return <Row {...props} onClick={() => void copyText(props.value)} />;
}

const CARD = 'mx-4 overflow-hidden rounded-3xl bg-(--chat-panel) py-1';

interface ChatDetailsPanelProps {
  conversation: Conversation;
  /** Ochiq chatdagi xabarlar */
  messages: Message[];
  onClose: () => void;
  canCall?: boolean;
  /** Quyidagi amallar ruxsati yo'q xodimga berilmaydi va tugmasi ko'rinmaydi */
  onLinkClick?: () => void;
  onCreateLead?: () => void;
  onDelete?: () => void;
  onArchive?: () => void;
  onBlock?: () => void;
  /** Real-time status override (Pusher dan) */
  contactStatusOverride?: ConversationContactStatus;
}

export function ChatDetailsPanel({
  conversation,
  messages,
  onClose,
  canCall,
  onLinkClick,
  onCreateLead,
  onDelete,
  onArchive,
  onBlock,
  contactStatusOverride,
}: ChatDetailsPanelProps) {
  const { contact, deal, lead, channel, externalChatId } = conversation;
  const displayName = getConversationDisplayName(conversation);
  const { isOnline, label: status } = describeContactStatus(contactStatusOverride ?? conversation.contactStatus);
  const isMuted = useConversationMuted(conversation.id);
  const username = contact?.identities?.find(({ provider }) => provider === channel?.provider)?.username;
  const phone = getConversationCallTarget(conversation);
  const isPhoneChat = phone && phone.replace(/\D/g, '') === externalChatId.replace(/\D/g, '');
  const hasMenu = onArchive || onBlock || onDelete;

  return (
    // Tor ekranda chat yonida joy yo'q, panel uning ustida ochiladi
    <aside
      aria-label="Chat tafsilotlari"
      className="absolute inset-y-0 right-0 z-30 flex w-full shrink-0 animate-in slide-in-from-right duration-300 flex-col sm:w-[360px] overflow-hidden bg-(--chat-field) text-(--chat-text) shadow-[0_0_4px_rgb(0_0_0/0.1)] lg:static lg:my-4 lg:mr-4 lg:rounded-3xl dark:bg-[#181818]"
    >
      <div className="flex h-14 shrink-0 items-center gap-6 px-4">
        <Button variant="ghost" size="icon" className={CHAT_ICON_BUTTON} onClick={onClose} aria-label="Yopish">
          <X className="size-6" />
        </Button>
        <h2 className="text-xl font-medium">Ma&apos;lumotlar</h2>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto wrap-anywhere *:shrink-0">
        <div className="flex flex-col items-center px-4 pt-4 text-center">
          <Avatar className="size-27">
            <AvatarImage
              src={getConversationAvatarUrl(conversation)}
              alt={displayName}
              className="object-cover"
              referrerPolicy="no-referrer"
            />
            <AvatarFallback className={cn('text-[40px]', getAvatarColor(conversation.id))}>
              {displayName.substring(0, 2).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <h3 className="mt-6 text-xl/6 font-medium">{displayName}</h3>
          <p className={cn('mt-0.5 text-sm/5', isOnline ? 'text-(--chat-link)' : 'text-(--chat-secondary)')}>
            {status ?? getProviderLabel(channel?.provider ?? '')}
          </p>

          <div className="mt-6 grid w-full auto-cols-fr grid-flow-col gap-2">
            <CallButton conversation={conversation} canCall={canCall} className={ACTION}>
              <Phone fill="currentColor" strokeWidth={0} className="size-6" />
              Qo&apos;ng&apos;iroq
            </CallButton>
            <Button
              variant="ghost"
              className={ACTION}
              title={isMuted ? 'Chat ovozini yoqish' : "Chat ovozini o'chirish"}
              onClick={() => toggleConversationMute(conversation.id)}
            >
              {isMuted ? <Bell className="size-6" /> : <BellOff className="size-6" />}
              {isMuted ? 'Ovozli' : 'Ovozsiz'}
            </Button>
            {hasMenu && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" className={ACTION}>
                    <MoreVertical className="size-6" />
                    Yana
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60 rounded-2xl border-border/70 p-2 shadow-xl">
                  {onArchive && (
                    <DropdownMenuItem className={MENU_ITEM} onSelect={onArchive}>
                      <Archive />
                      {conversation.archivedAt ? 'Chatni arxivdan chiqarish' : 'Chatni arxivlash'}
                    </DropdownMenuItem>
                  )}
                  {onBlock && (
                    <DropdownMenuItem className={MENU_ITEM} onSelect={onBlock}>
                      <Ban />
                      {conversation.blockedAt ? 'Kontaktni blokdan chiqarish' : 'Kontaktni bloklash'}
                    </DropdownMenuItem>
                  )}
                  {onDelete && (
                    <DropdownMenuItem className={MENU_ITEM} variant="destructive" onSelect={onDelete}>
                      <Trash />
                      Chatni o&apos;chirish
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>

        <div className={cn(CARD, 'mt-2')}>
          {username && <CopyRow icon={AtSign} color="bg-[#2a9ff0]" value={username} label="Username" />}
          {phone && <CopyRow icon={Phone} color="bg-[#3fb950]" value={phone} label="Telefon" />}
          {contact?.email && <CopyRow icon={Mail} color="bg-[#ef8b32]" value={contact.email} label="Email" />}
          {!isPhoneChat && <CopyRow icon={Hash} color="bg-[#8a949e]" value={externalChatId} label="Chat ID" />}
        </div>

        <div className={CARD}>
          {contact && (
            <Row
              icon={User}
              color="bg-[#5b7be0]"
              value={contact.name?.trim() || displayName}
              label="Kontakt profili"
              href={`/contacts/${encodeURIComponent(contact.id)}`}
            />
          )}
          {deal ? (
            <Row
              icon={Briefcase}
              color="bg-[#8a63d2]"
              value={deal.title}
              label="Bitim"
              href={`/deals?id=${encodeURIComponent(deal.id)}`}
            />
          ) : (
            <>
              {lead && (
                <Row
                  icon={UserPlus}
                  color="bg-[#d9578b]"
                  value={lead.title || displayName}
                  label="Lid"
                  href={`/leads?id=${encodeURIComponent(lead.id)}`}
                />
              )}
              <Row
                icon={Briefcase}
                color="bg-[#8a63d2]"
                value={onCreateLead ? 'Bitim yoki lid yaratish' : 'Biriktirilmagan'}
                label={onCreateLead ? 'Bitim biriktirilmagan' : 'Bitim'}
                onClick={onCreateLead}
              />
            </>
          )}
          {onLinkClick && (
            <Row
              icon={Link2}
              color="bg-[#1ea7a0]"
              value="Bog'lash"
              label="Mavjud kontakt yoki bitimga"
              onClick={onLinkClick}
            />
          )}
        </div>

        <SharedMedia key={conversation.id} conversationId={conversation.id} messages={messages} />
      </div>
    </aside>
  );
}
