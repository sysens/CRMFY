'use client';

import React from 'react';
import { Check, CheckCheck, Loader2, X, FileText } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Message } from '@/lib/types/inbox';
import { getMediaUrl } from './shared';

interface MessageBubbleProps {
  message: Message & { items?: Message[] };
}

/** Xabar vaqtini foydalanuvchi lokal vaqtida ko'rsatish (server UTC yoki ISO yuboradi). */
function getLocalTimeString(createdAt: string): string {
  const raw = createdAt.trim();
  const hasOffset = /[Z+-]\d{2}:?\d{2}$/.test(raw) || raw.endsWith('Z');
  const date = new Date(hasOffset ? raw : raw + 'Z');
  const tz = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined;
  return date.toLocaleTimeString('uz-UZ', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    ...(tz ? { timeZone: tz } : {}),
  });
}

export function MessageBubble({ message }: MessageBubbleProps) {
  const isOutgoing = message.direction === 'out';
  const time = getLocalTimeString(message.createdAt);

  const renderMedia = (msg: Message) => {
    const isImage = msg.mediaType?.startsWith('image/');
    const isAudio = msg.mediaType?.startsWith('audio/');
    const isVideo = msg.mediaType?.startsWith('video/') || msg.mediaUrl?.toLowerCase().endsWith('.mp4') || msg.mediaUrl?.toLowerCase().endsWith('.mov');
    const isSticker = msg.mediaType === 'image/webp';
    const isFile = msg.mediaType && !isImage && !isAudio && !isVideo && !isSticker;

    if (!msg.mediaUrl && msg.mediaType) {
      return (
        <div className="flex items-center gap-2 p-3 bg-background/10 rounded-xl mb-1 border border-dashed border-primary/20">
          <Loader2 size={16} className="animate-spin text-primary" />
          <span className="text-[10px] font-bold uppercase opacity-70">Media yuklanmoqda yoki xatolik...</span>
        </div>
      );
    }

    if (isImage && msg.mediaUrl) {
      return (
        <a key={msg.id} href={getMediaUrl(msg.mediaUrl)} target="_blank" rel="noopener noreferrer" className="block mb-1">
          <img 
            src={getMediaUrl(msg.mediaUrl)} 
            alt="Media" 
            className={cn(
              "max-w-full rounded-lg max-h-64 object-contain cursor-pointer hover:opacity-90 transition-opacity",
              isSticker && "max-h-40"
            )}
            onError={(e) => {
              (e.target as HTMLImageElement).style.display = 'none';
            }}
          />
        </a>
      );
    }

    if (isVideo && msg.mediaUrl) {
      return (
        <div key={msg.id} className="flex flex-col gap-1 min-w-[240px] mb-1">
          <video 
            controls 
            preload="metadata"
            playsInline
            className="max-w-full rounded-lg max-h-80 bg-black shadow-lg"
            key={msg.mediaUrl}
          >
            <source src={getMediaUrl(msg.mediaUrl)} type={msg.mediaType || "video/mp4"} />
            Sizning brauzeringiz videoni qo'llab-quvvatlamaydi.
          </video>
        </div>
      );
    }

    if (isAudio && msg.mediaUrl) {
      return (
        <div key={msg.id} className="flex flex-col gap-1 min-w-[240px]">
          <audio 
            src={getMediaUrl(msg.mediaUrl)} 
            controls 
            preload="metadata"
            className="h-10 w-full accent-primary"
          />
          <div className="flex justify-between px-1">
            <span className="text-[9px] opacity-50 uppercase font-bold tracking-tighter">
              {msg.mediaType?.includes('ogg') ? 'Ovozli xabar' : 'Audio fayl'}
            </span>
            <a 
              href={getMediaUrl(msg.mediaUrl)} 
              download
              className="text-[9px] text-primary hover:underline font-bold uppercase tracking-tighter"
              onClick={(e) => e.stopPropagation()}
            >
              Yuklab olish
            </a>
          </div>
        </div>
      );
    }

    if (isFile && msg.mediaUrl) {
      return (
        <div key={msg.id} className="flex items-center gap-3 p-2 bg-background/10 rounded-xl mb-1 min-w-[200px]">
          <div className="p-2 bg-primary/20 rounded-lg">
            <FileText size={24} className="text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold truncate">Fayl</p>
            <a 
              href={getMediaUrl(msg.mediaUrl)} 
              target="_blank" 
              rel="noopener noreferrer"
              className="text-[10px] text-primary hover:underline font-bold uppercase"
            >
              Faylni yuklab olish
            </a>
          </div>
        </div>
      );
    }

    return null;
  };

  const hasItems = message.items && message.items.length > 0;
  const isSticker = message.mediaType === 'image/webp';
  const groupText = hasItems 
    ? message.items?.map(i => i.text).filter(Boolean).join('\n') 
    : message.text;

  return (
    <div className={cn("flex flex-col gap-2 p-4", isOutgoing ? "items-end" : "items-start")}>
      <div className={cn(
        "flex max-w-[75%] flex-col gap-2 rounded-2xl px-4 py-2 text-[14px] shadow-sm",
        isSticker && !groupText
          ? "bg-transparent shadow-none px-0 py-0" 
          : isOutgoing 
            ? "bg-primary text-primary-foreground rounded-br-none" 
            : "bg-muted text-foreground rounded-bl-none"
      )}>
        {hasItems ? (
          <div className={cn(
            "grid gap-1 mb-1",
            message.items!.length === 1 ? "grid-cols-1" : 
            message.items!.length === 2 ? "grid-cols-2" :
            message.items!.length === 3 ? "grid-cols-2" : "grid-cols-2"
          )}>
            {message.items!.map((item, idx) => (
              <div key={item.id} className={cn(
                message.items!.length === 3 && idx === 0 ? "col-span-2" : ""
              )}>
                {renderMedia(item)}
              </div>
            ))}
          </div>
        ) : (
          renderMedia(message)
        )}

        {groupText && <p className="whitespace-pre-wrap wrap-break-word">{groupText}</p>}

        {!groupText && !message.mediaUrl && !hasItems && (
          <p className="italic text-xs opacity-50">Media xabar keldi</p>
        )}
        <div className={cn(
          "text-[10px] mt-1 flex items-center gap-1.5",
          isOutgoing ? "text-primary-foreground/70" : "text-muted-foreground",
          isSticker && !groupText && "bg-background/20 backdrop-blur-sm rounded-full px-2 py-0.5 w-fit self-end"
        )}>
          <span>{time}</span>
          {isOutgoing && message.status === 'pending' && <Loader2 size={12} className="animate-spin" />}
          {isOutgoing && message.status === 'sent' && <Check size={12} />}
          {isOutgoing && message.status === 'read' && (
            <span title="O'qildi"><CheckCheck size={14} /></span>
          )}
          {isOutgoing && message.status === 'failed' && <X size={12} className="text-red-300" />}
        </div>
      </div>
    </div>
  );
}
