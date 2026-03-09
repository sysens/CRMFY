'use client';

import React from 'react';
import { cn } from '@/lib/utils';

const PROVIDER_META: Record<string, { label: string; shortLabel: string; className: string }> = {
  telegram: { label: 'Telegram', shortLabel: 'TG', className: 'bg-sky-500' },
  instagram: { label: 'Instagram', shortLabel: 'IG', className: 'bg-gradient-to-tr from-yellow-400 via-red-500 to-purple-600' },
  facebook: { label: 'Facebook', shortLabel: 'FB', className: 'bg-blue-600' },
  whatsapp: { label: 'WhatsApp', shortLabel: 'WA', className: 'bg-green-500' },
  tiktok: { label: 'TikTok', shortLabel: 'TT', className: 'bg-zinc-900' },
};

export function getProviderLabel(provider: string): string {
  const normalized = provider.trim().toLowerCase();
  return PROVIDER_META[normalized]?.label ?? provider;
}

export const getMediaUrl = (url: string | undefined | null) => {
  if (!url || typeof url !== 'string') return undefined;
  
  const trimmedUrl = url.trim();
  if (!trimmedUrl) return undefined;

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
    return undefined;
  }
  
  const isTelegram = trimmedUrl.includes('cdn-telegram.org') ||
                     trimmedUrl.includes('telegram.org/file');
  const isR2 = trimmedUrl.includes('.r2.dev/');
  
  if (isTelegram || isR2) {
    return `/api/media/proxy?url=${encodeURIComponent(trimmedUrl)}`;
  }
  
  return trimmedUrl;
};

const TelegramIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
    <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/>
  </svg>
);

export function PlatformIcon({ provider, className }: { provider: string, className?: string }) {
  const normalizedProvider = provider.trim().toLowerCase();

  if (normalizedProvider === 'telegram') {
    return (
      <div className={cn("w-5 h-5 rounded-full bg-sky-500 flex items-center justify-center shadow-sm", className)} title="Telegram">
        <TelegramIcon className="w-3 h-3 text-white" />
      </div>
    );
  }

  const fallback = { shortLabel: '?', className: 'bg-muted' };
  const { shortLabel, className: bgClass } = PROVIDER_META[normalizedProvider] ?? fallback;

  return (
    <div
      className={cn(
        "w-5 h-5 rounded-full flex items-center justify-center text-white text-[9px] font-bold shadow-sm",
        bgClass,
        className
      )}
      title={getProviderLabel(normalizedProvider)}
    >
      {shortLabel}
    </div>
  );
}
