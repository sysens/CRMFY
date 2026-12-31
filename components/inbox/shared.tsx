'use client';

import React, { useSyncExternalStore } from 'react';
import { Phone } from 'lucide-react';
import { toast } from 'sonner';
import { isConversationMuted, subscribeToConversationMute } from '@/lib/client/sound-manager';
import { cn } from '@/lib/utils';
import { formatDistanceToNow } from 'date-fns';
import { uz } from 'date-fns/locale';
import type { Conversation, ConversationContactStatus, LastSeenPeriod } from '@/lib/types/inbox';

const PROVIDER_META: Record<string, { label: string; shortLabel: string; className: string }> = {
  telegram: { label: 'Telegram', shortLabel: 'TG', className: 'bg-[#0088cc]' },
  instagram: { label: 'Instagram', shortLabel: 'IG', className: 'bg-linear-to-tr from-fuchsia-600 via-pink-500 to-orange-500' },
  facebook: { label: 'Facebook', shortLabel: 'FB', className: 'bg-[#1877F2]' },
  whatsapp: { label: 'WhatsApp', shortLabel: 'WA', className: 'bg-[#25D366]' },
  tiktok: { label: 'TikTok', shortLabel: 'TT', className: 'bg-black dark:bg-white dark:text-black' },
  httpsms: { label: 'SMS', shortLabel: 'SMS', className: 'bg-amber-500' },
  sip: { label: 'SIP telefoniya', shortLabel: 'SIP', className: 'bg-sky-600' },
  utel: { label: 'Utel', shortLabel: 'UT', className: 'bg-sky-600' },
};

export function getProviderLabel(provider: string): string {
  const normalized = provider.trim().toLowerCase();
  return PROVIDER_META[normalized]?.label ?? provider;
}

/** Telefoniya suhbatida faqat qo'ng'iroqlar tarixi bor: server unga xabar yuborishni rad etadi */
export function isCallOnlyConversation(conversation: Conversation): boolean {
  return ['sip', 'utel'].includes(conversation.channel?.provider?.trim().toLowerCase() ?? '');
}

type ConversationIdentity = NonNullable<
  NonNullable<Conversation['contact']>['identities']
>[number]

function normalizeConversationText(value?: string | null): string {
  return value?.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US') ?? '';
}

function isGenericConversationName(name: string, externalChatId: string): boolean {
  const normalizedName = normalizeConversationText(name);
  const normalizedChatId = normalizeConversationText(externalChatId);

  if (!normalizedName) return true;
  if (normalizedName === normalizedChatId) return true;
  if (normalizedName === 'unknown') return true;

  return (
    normalizedName.startsWith('telegram ') ||
    normalizedName.startsWith('whatsapp ') ||
    normalizedName.startsWith('instagram user ') ||
    normalizedName.startsWith('facebook user ') ||
    normalizedName.startsWith('tiktok ') ||
    normalizedName.startsWith('sms ')
  );
}

function getConversationIdentity(conversation: Conversation): ConversationIdentity | null {
  const provider = conversation.channel?.provider?.trim().toLowerCase();
  if (!provider) return null;

  return (
    conversation.contact?.identities?.find(
      (identity) => identity.provider.trim().toLowerCase() === provider
    ) ?? null
  );
}

function getConversationIdentityName(identity: ConversationIdentity | null): string | null {
  if (!identity) return null;

  const fullName = [identity.firstName, identity.lastName].filter(Boolean).join(' ').trim();
  if (fullName) return fullName;
  if (identity.username) return `@${identity.username}`;
  if (identity.phone) return identity.phone;
  return null;
}

function shouldPreferIdentityName(
  conversation: Conversation,
  identityName: string | null
): boolean {
  if (!identityName) return false;

  const contactName = conversation.contact?.name?.trim();
  const channelName = conversation.channel?.name?.trim();

  if (!contactName) return true;
  if (isGenericConversationName(contactName, conversation.externalChatId)) return true;

  return Boolean(
    channelName &&
      normalizeConversationText(contactName) === normalizeConversationText(channelName) &&
      normalizeConversationText(contactName) !== normalizeConversationText(identityName)
  );
}

const LAST_SEEN_PERIOD_LABELS: Record<LastSeenPeriod, string> = {
  recently: 'Yaqinda kirgan',
  week: 'Oxirgi bir hafta ichida kirgan',
  month: 'Oxirgi bir oy ichida kirgan',
  long_ago: 'Ancha oldin kirgan',
};

export function describeContactStatus(
  status: ConversationContactStatus | undefined
): { isOnline: boolean; label: string | null } {
  const lastSeen = status?.lastSeenAt ? Date.parse(status.lastSeenAt) : null;
  // Muddati tugagan "onlayn" — mijoz chiqib ketgan, faqat Telegram bu haqda xabar bermagan
  if (status?.isOnline && (lastSeen === null || lastSeen > Date.now())) return { isOnline: true, label: 'Onlayn' };
  if (lastSeen !== null) {
    const label = Date.now() - lastSeen < 60_000 ? 'Hozirgina' : formatDistanceToNow(lastSeen, { addSuffix: true, locale: uz });
    return { isOnline: false, label };
  }
  return { isOnline: false, label: status?.lastSeenPeriod ? LAST_SEEN_PERIOD_LABELS[status.lastSeenPeriod] : null };
}

export function useConversationMuted(conversationId: string): boolean {
  return useSyncExternalStore(
    (onChange) => subscribeToConversationMute(conversationId, onChange),
    () => isConversationMuted(conversationId),
    () => false
  );
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success('Nusxa olindi');
  } catch {
    toast.error("Nusxa olib bo'lmadi");
  }
}

/** Inbox ichidagi dumaloq tugmalar */
export const CHAT_ICON_BUTTON =
  'size-10 shrink-0 rounded-full bg-transparent text-(--chat-secondary) dark:bg-transparent hover:bg-(--chat-secondary)/12 hover:text-(--chat-text) dark:hover:bg-(--chat-secondary)/12 [&_svg]:size-[22px]';

const AVATAR_COLORS = [
  'from-[#f2845c] to-[#d4483b]',
  'from-[#e8a03c] to-[#c96a1b]',
  'from-[#a18be8] to-[#6f55c9]',
  'from-[#62b84f] to-[#2f8a3c]',
  'from-[#4fb8cf] to-[#1f86a3]',
  'from-[#5ea6e8] to-[#2a78c6]',
  'from-[#ee82a5] to-[#c94474]',
];

/** Rasmsiz suhbat doim bir xil rangda turadi */
export function getAvatarColor(conversationId: string): string {
  const sum = [...conversationId].reduce((total, char) => total + char.charCodeAt(0), 0);
  return `bg-linear-to-b text-white font-medium ${AVATAR_COLORS[sum % AVATAR_COLORS.length]}`;
}

/** Audio va video davomiyligi: "0:05" */
export function formatMediaTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  return `${Math.floor(seconds / 60)}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`;
}

/** Server UTC yoki ISO vaqt yuboradi */
export function parseMessageDate(createdAt: string): Date {
  const raw = createdAt.trim();
  const hasOffset = /[Z+-]\d{2}:?\d{2}$/.test(raw) || raw.endsWith('Z');
  return new Date(hasOffset ? raw : raw + 'Z');
}

/** Xabar vaqtini foydalanuvchi lokal vaqtida ko'rsatish. */
export function getLocalTimeString(createdAt: string): string {
  const tz = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined;
  return parseMessageDate(createdAt).toLocaleTimeString('uz-UZ', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    ...(tz ? { timeZone: tz } : {}),
  });
}

export function getConversationDisplayName(conversation: Conversation): string {
  const identityName = getConversationIdentityName(getConversationIdentity(conversation));
  if (shouldPreferIdentityName(conversation, identityName)) {
    return identityName ?? conversation.externalChatId;
  }

  return conversation.contact?.name?.trim() || identityName || conversation.externalChatId;
}

export function getConversationAvatarUrl(conversation: Conversation): string | undefined {
  return getMediaUrl(conversation.contact?.avatarUrl || conversation.contact?.photoUrl);
}

export const getMediaUrl = (url: string | undefined | null) => {
  if (!url || typeof url !== 'string') return undefined;
  
  const trimmedUrl = url.trim();
  if (!trimmedUrl) return undefined;
  if (trimmedUrl.startsWith('[')) return undefined;

  // Allow only safe base64 data URLs used by WhatsApp/Telegram media payloads.
  if (trimmedUrl.startsWith('data:')) {
    const commaIndex = trimmedUrl.indexOf(',');
    if (commaIndex <= 5) return undefined;

    const rawHeader = trimmedUrl.slice(5, commaIndex);
    const payload = trimmedUrl.slice(commaIndex + 1);
    const compactHeader = rawHeader.replace(/\s+/g, '');
    const mediaType = compactHeader.split(';')[0]?.toLowerCase();
    if (!mediaType) return undefined;

    const normalizedDataUrl = `data:${mediaType}`;
    const allowedDataPrefixes = [
      'data:image/',
      'data:video/',
      'data:audio/',
      'data:application/pdf',
      'data:application/msword',
      'data:application/vnd.ms-',
      'data:application/vnd.openxmlformats-officedocument',
      'data:application/octet-stream',
      'data:text/plain',
    ];

    const isAllowedDataType = allowedDataPrefixes.some((prefix) => normalizedDataUrl.startsWith(prefix));
    const isBase64Payload = compactHeader.toLowerCase().includes(';base64');
    if (!isAllowedDataType || !isBase64Payload || !payload) return undefined;

    // Normalize problematic headers like `audio/ogg; codecs=opus;base64`.
    return `data:${mediaType};base64,${payload}`;
  }
  
  // Handle pending media - return undefined to show loading state
  if (trimmedUrl.startsWith('pending:')) {
    return undefined;
  }

  const isBareStorageKey =
    trimmedUrl.startsWith('uploads/') ||
    trimmedUrl.startsWith('/uploads/') ||
    trimmedUrl.startsWith('avatars/') ||
    trimmedUrl.startsWith('/avatars/');
  
  try {
    const parsed = new URL(trimmedUrl, window.location.origin);
    const allowedProtocols = ['http:', 'https:'];
    if (!allowedProtocols.includes(parsed.protocol)) {
      // Handle tg:// protocol separately
      if (trimmedUrl.startsWith('tg://')) {
        return `/api/media/telegram?url=${encodeURIComponent(trimmedUrl)}`;
      }
      return undefined;
    }
    
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
      return trimmedUrl;
    }
  } catch {
    // If URL parsing fails, check for tg:// protocol
    if (trimmedUrl.startsWith('tg://')) {
      return `/api/media/telegram?url=${encodeURIComponent(trimmedUrl)}`;
    }
    if (isBareStorageKey) {
      return trimmedUrl.startsWith('/') ? trimmedUrl : `/${trimmedUrl}`;
    }
    return undefined;
  }
  
  const isTelegram = trimmedUrl.includes('cdn-telegram.org') ||
                     trimmedUrl.includes('telegram.org/file');
  const isR2 = trimmedUrl.includes('.r2.dev/');
  const isWhatsAppAvatar = trimmedUrl.includes('pps.whatsapp.net/');

  let metaHost = ''
  let metaPath = ''
  try {
    const parsedMetaUrl = new URL(trimmedUrl)
    metaHost = parsedMetaUrl.hostname.toLowerCase()
    metaPath = parsedMetaUrl.pathname.toLowerCase()
  } catch {
    metaHost = ''
    metaPath = ''
  }

  const isInstagramPermalink =
    /(^|\.)instagram\.com$/i.test(metaHost) &&
    /^\/(p|reel|reels|tv)\//i.test(metaPath)
  const isFacebookPermalink =
    /(^|\.)facebook\.com$/i.test(metaHost) &&
    /^\/(share|watch|reel|reels|video|videos)\//i.test(metaPath)
  const isMetaAvatar =
    metaHost.endsWith('fbcdn.net') ||
    metaHost.endsWith('cdninstagram.com') ||
    metaHost.endsWith('fbsbx.com') ||
    ((/\.instagram\.com$/i.test(metaHost) || /\.facebook\.com$/i.test(metaHost)) &&
      !isInstagramPermalink &&
      !isFacebookPermalink);

  if (isInstagramPermalink || isFacebookPermalink) {
    return undefined;
  }
  
  if (isTelegram || isR2 || isWhatsAppAvatar || isMetaAvatar) {
    return `/api/media/proxy?url=${encodeURIComponent(trimmedUrl)}`;
  }

  if (isBareStorageKey) {
    return trimmedUrl.startsWith('/') ? trimmedUrl : `/${trimmedUrl}`;
  }
  
  return trimmedUrl;
};

const TelegramIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/>
  </svg>
);

const InstagramIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm3.98-10.169a1.44 1.44 0 1 1-2.88 0 1.44 1.44 0 0 1 2.88 0z"/>
  </svg>
);

const FacebookIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.469h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.469h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
  </svg>
);

const WhatsAppIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
  </svg>
);

const TikTokIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"/>
  </svg>
);

export function PlatformIcon({ provider, className }: { provider: string, className?: string }) {
  const normalizedProvider = provider.trim().toLowerCase();

  const fallback = { shortLabel: '?', className: 'bg-neutral-200 dark:bg-neutral-800' };
  const { shortLabel, className: bgClass } = PROVIDER_META[normalizedProvider] ?? fallback;

  const iconClass = "w-3 h-3 text-white dark:text-neutral-50";

  let IconComponent = null;
  if (normalizedProvider === 'telegram') {
    IconComponent = <TelegramIcon className={iconClass} />;
  } else if (normalizedProvider === 'instagram') {
    IconComponent = <InstagramIcon className={iconClass} />;
  } else if (normalizedProvider === 'facebook') {
    IconComponent = <FacebookIcon className={iconClass} />;
  } else if (normalizedProvider === 'whatsapp') {
    IconComponent = <WhatsAppIcon className={iconClass} />;
  } else if (normalizedProvider === 'tiktok') {
    IconComponent = <TikTokIcon className={iconClass} />;
  } else if (normalizedProvider === 'sip' || normalizedProvider === 'utel') {
    IconComponent = <Phone className="h-3 w-3 text-white" />;
  }

  return (
    <div
      className={cn(
        "w-5 h-5 rounded-full flex items-center justify-center text-white dark:text-neutral-50 text-[9px] font-bold shadow-sm",
        bgClass,
        className
      )}
      title={getProviderLabel(normalizedProvider)}
    >
      {IconComponent ? IconComponent : shortLabel}
    </div>
  );
}
