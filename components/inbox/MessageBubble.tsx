'use client';

import React, { useState, useRef, useEffect } from 'react';
import dynamic from 'next/dynamic';
import { Check, CheckCheck, Loader2, Pencil, X, FileText, Play, Pause, Phone, ArrowUpRight, ArrowDownLeft } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Message, MessageCallType } from '@/lib/types/inbox';
import { getMediaUrl } from './shared';
import { siteFileUrl } from '@/lib/client/file-url';
import 'yet-another-react-lightbox/styles.css';
import { FormattedMessageText } from './FormattedMessageText';
import Image from 'next/image';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { ViewOnMap } from '@/components/ui/view-on-map';
import { TranscribeVoiceMessage } from '@/components/ui/voice-transcribe';

const Lightbox = dynamic(
  () => import('yet-another-react-lightbox').then((mod) => mod.default),
  { ssr: false }
);

const ReactPlayer = dynamic(() => import('react-player').then((m) => m.default), {
  ssr: false,
  loading: () => (
    <div className="relative h-full min-h-[200px] w-full overflow-hidden rounded-2xl bg-neutral-200/40 dark:bg-neutral-800/40">
      <div className="absolute inset-0 bg-linear-to-br from-primary/15 via-muted/35 to-background/40" />
      <div className="absolute inset-0 flex flex-col justify-end gap-3 p-4">
        <Skeleton className="h-10 w-10 rounded-full bg-neutral-50/10" />
        <Skeleton className="h-3 w-1/2 bg-neutral-50/10" />
        <Skeleton className="h-3 w-1/3 bg-neutral-50/10" />
      </div>
    </div>
  ),
});

function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

const MEDIA_PLACEHOLDER_PATTERN = /^\[(Image|Video|Audio|Document|Sticker|File|Media)\]$/;

/** Izohsiz fayl bazada "[Image]" kabi matn bilan saqlanadi: faylning o'zi ko'rinsa, bu matn ortiqcha. */
function getMessageText({ text, mediaUrl }: Pick<Message, 'text' | 'mediaUrl'>) {
  return mediaUrl && text && MEDIA_PLACEHOLDER_PATTERN.test(text) ? '' : text;
}

/** Telegram xabarni yuborilganidan keyin 48 soat ichida tahrirlashga ruxsat beradi. */
const EDIT_WINDOW_MS = 48 * 60 * 60 * 1000;

/** Tahrirlab bo'ladigan matn; albomda matn odatda bitta faylning izohi bo'ladi */
function findEditableMessage(message: Message & { items?: Message[] }): Message | null {
  const withText = (message.items ?? [message]).filter(getMessageText);
  const [editable] = withText;
  if (withText.length !== 1 || editable.direction !== 'out' || editable.callType) return null;
  if (editable.status !== 'sent' && editable.status !== 'read') return null;
  return Date.now() - Date.parse(editable.createdAt) < EDIT_WINDOW_MS ? editable : null;
}

function EditMessageForm({
  text,
  onSave,
  onClose,
}: {
  text: string;
  onSave: (text: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [value, setValue] = useState(text);
  const [saving, setSaving] = useState(false);
  const nextText = value.trim();

  const save = async () => {
    if (!nextText || saving) return;
    if (nextText !== text) {
      setSaving(true);
      const saved = await onSave(nextText);
      setSaving(false);
      if (!saved) return;
    }
    onClose();
  };

  return (
    <div className="w-80 max-w-full space-y-2 py-1">
      <Textarea
        autoFocus
        value={value}
        maxLength={4096}
        disabled={saving}
        aria-label="Xabarni tahrirlash"
        className="max-h-60 min-h-0 border-white/40 bg-white/10 text-white dark:bg-white/10"
        onFocus={(event) => event.currentTarget.setSelectionRange(value.length, value.length)}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose();
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            void save();
          }
        }}
      />
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={saving}
          className="text-white hover:bg-white/15 hover:text-white"
          onClick={onClose}
        >
          Bekor qilish
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!nextText || saving}
          className="bg-white text-neutral-950 hover:bg-white/90"
          onClick={() => void save()}
        >
          {saving && <Loader2 className="animate-spin" />}
          Saqlash
        </Button>
      </div>
    </div>
  );
}

/** Qo'ng'iroq davomiyligini "1 min 14 s" ko'rinishida */
function formatCallDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 1) return '';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  if (m > 0) return `${m} min ${s} s`;
  return `${s} s`;
}

/** Telegram uslubidagi qo'ng'iroq xabari: matn, vaqt, davomiylik, telefon ikonkasi */
function CallMessageBubble({
  text,
  time,
  callType,
  durationSeconds,
  isOutgoing,
}: {
  text: string;
  time: string;
  callType: MessageCallType;
  durationSeconds?: number | null;
  isOutgoing: boolean;
}) {
  const isMissedOrDeclined = callType === 'missed' || callType === 'declined' || callType === 'canceled';
  // Eski yozuvlarda javobsiz qo'ng'iroqning jiringlash vaqti davomiylik bo'lib saqlangan.
  const durationStr = !isMissedOrDeclined && durationSeconds != null && durationSeconds > 0 ? formatCallDuration(durationSeconds) : null;
  const timeAndDuration = durationStr ? `${time}, ${durationStr}` : time;
  return (
    <div
      className={cn(
        'flex items-center gap-3 py-2.5 px-3 rounded-2xl min-w-50 max-w-70 shadow-sm',
        isOutgoing
          ? 'border border-primary/25 bg-primary text-white'
          : 'border border-border/70 bg-neutral-50/82 dark:bg-neutral-900/65 text-neutral-950 dark:text-neutral-50 backdrop-blur-xl'
      )}
    >
      <div className="flex-1 min-w-0">
        <p className={cn("text-sm font-medium", isOutgoing ? "text-white" : "text-neutral-950 dark:text-neutral-50")}>{text}</p>
        <div className={cn("mt-0.5 flex items-center gap-1.5 text-[11px]", isOutgoing ? "text-white/75" : "text-neutral-500 dark:text-neutral-400")}>
          {callType === 'outgoing' && <ArrowUpRight size={12} className={cn("shrink-0", isOutgoing ? "text-white" : "text-primary")} />}
          {(callType === 'incoming' || callType === 'missed') && <ArrowDownLeft size={12} className={cn('shrink-0', isMissedOrDeclined ? 'text-red-500' : isOutgoing ? 'text-white' : 'text-primary')} />}
          {(callType === 'declined' || callType === 'canceled') && <ArrowDownLeft size={12} className="shrink-0 text-red-500" />}
          <span>{timeAndDuration}</span>
        </div>
      </div>
      <Phone size={18} className={cn('shrink-0', isMissedOrDeclined ? 'text-red-500' : isOutgoing ? 'text-white' : 'text-primary')} />
    </div>
  );
}

/** Rasm yuklanmasa (masalan FILE_REFERENCE_EXPIRED) placeholder ko'rsatadi */
function ImageWithExpiredFallback({
  src,
  alt,
  className,
  buttonClassName,
  fallbackClassName,
  onClick,
}: {
  src?: string | null;
  alt: string;
  className?: string;
  buttonClassName?: string;
  fallbackClassName?: string;
  onClick?: () => void;
}) {
  return (
    <ImageWithExpiredFallbackBody
      key={src ?? '__missing-image-src__'}
      src={src}
      alt={alt}
      className={className}
      buttonClassName={buttonClassName}
      fallbackClassName={fallbackClassName}
      onClick={onClick}
    />
  );
}

function ImageWithExpiredFallbackBody({
  src,
  alt,
  className,
  buttonClassName,
  fallbackClassName,
  onClick,
}: {
  src?: string | null;
  alt: string;
  className?: string;
  buttonClassName?: string;
  fallbackClassName?: string;
  onClick?: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const imageSrc = retryNonce > 0 && src ? `${src}${src.includes('?') ? '&' : '?'}retry=${retryNonce}` : src;

  if (failed || !src) {
    return (
      <div className={cn("space-y-2", fallbackClassName)}>
        <PendingMediaPlaceholder kind="image" variant="unavailable" className="mb-0" />
        {src ? (
          <button
            type="button"
            className="rounded-full border border-neutral-200 bg-neutral-50 px-3 py-1 text-xs font-semibold text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300"
            onClick={() => {
              setFailed(false);
              setLoaded(false);
              setRetryNonce((value) => value + 1);
            }}
          >
            Mediani qayta yuklash
          </button>
        ) : null}
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "relative block overflow-hidden rounded-2xl bg-neutral-200/40 dark:bg-neutral-800/40 text-left outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2",
        // Ichidagi rasm (fill) joy egallamaydi: o'lcham berilmasa tugma 0 px bo'lib qoladi
        buttonClassName ? "mb-1 h-full w-full" : "mb-1 aspect-square w-60 max-w-full",
        buttonClassName
      )}
    >
      {!loaded ? (
        <div className="absolute inset-0">
          <PendingMediaPlaceholder
            kind="image"
            variant="pending"
            className="h-full w-full max-w-none rounded-none border-0"
          />
        </div>
      ) : null}
      <Image
        src={imageSrc ?? src}
        alt={alt}
        loading="lazy"
        fill
        sizes="(max-width: 768px) 240px, 320px"
        className={cn(
          "object-cover transition-opacity duration-200",
          loaded ? "opacity-100" : "opacity-0",
          className
        )}
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        unoptimized={typeof src === "string" && (src.startsWith("/api/media/") || src.startsWith("data:"))}
      />
    </button>
  );
}

function PendingMediaPlaceholder({
  kind,
  variant = 'pending',
  className,
}: {
  kind: 'image' | 'video' | 'audio' | 'file' | 'unknown';
  variant?: 'pending' | 'unavailable';
  className?: string;
}) {
  const isPending = variant === 'pending';

  if (kind === 'audio') {
    return (
      <div
        className={cn(
          "flex items-center gap-3 py-2.5 px-3 rounded-2xl min-w-55 max-w-75 shadow-sm bg-neutral-200/70 dark:bg-neutral-800/70 mb-1 border border-border/40",
          className
        )}
      >
        <div className="shrink-0 flex h-10 w-10 items-center justify-center rounded-full bg-primary/20 text-primary">
          {isPending ? <Loader2 size={18} className="animate-spin" /> : <div className="h-4 w-4 rounded-full bg-primary/60" />}
        </div>
        <div className="flex-1 min-w-0">
          <Skeleton className="h-3 w-24 bg-neutral-500/20" />
          <Skeleton className="mt-2 h-1.5 w-full bg-neutral-500/20" />
        </div>
      </div>
    );
  }

  if (kind === 'file') {
    return (
      <div
        className={cn(
          "flex items-center gap-3 p-2 bg-neutral-50/10 dark:bg-neutral-950/10 rounded-xl mb-1 min-w-50 border border-border/40",
          className
        )}
      >
        <div className="rounded-lg bg-primary/20 p-2">
          <FileText size={24} className="text-primary" />
        </div>
        <div className="flex-1 min-w-0">
          <Skeleton className="h-3 w-28 bg-neutral-500/20" />
          <Skeleton className="mt-2 h-1.5 w-full bg-neutral-500/20" />
        </div>
      </div>
    );
  }

  if (kind === 'video') {
    return (
      <div
        className={cn(
          "relative mb-1 w-[320px] max-w-full min-h-50 overflow-hidden rounded-2xl border border-border/40 bg-neutral-200/40 dark:bg-neutral-800/40",
          className
        )}
      >
        <div className="aspect-video w-full" />
        <div className="absolute inset-0 bg-linear-to-br from-primary/15 via-muted/35 to-background/40" />
        <div className="absolute inset-0 flex flex-col justify-end gap-3 p-4">
          <Skeleton className="h-10 w-10 rounded-full bg-neutral-50/10" />
          <Skeleton className="h-3 w-1/2 bg-neutral-50/10" />
          <Skeleton className="h-3 w-1/3 bg-neutral-50/10" />
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "relative mb-1 w-60 max-w-full min-h-45 overflow-hidden rounded-2xl border border-border/40 bg-neutral-200/40 dark:bg-neutral-800/40",
        className
      )}
    >
      <div className="aspect-square w-full" />
      <div className="absolute inset-0 bg-linear-to-br from-primary/20 via-muted/30 to-background/40 blur-2xl" />
      <div className="absolute inset-0 bg-neutral-50/5" />
      <div className="absolute inset-0 flex flex-col justify-end gap-2 p-3">
        <Skeleton className="h-[55%] w-full rounded-xl bg-neutral-50/10" />
        <div className="space-y-1">
          <Skeleton className="h-3 w-2/3 bg-neutral-50/10" />
          <Skeleton className="h-3 w-1/3 bg-neutral-50/10" />
        </div>
      </div>
    </div>
  );
}

/** Telegram uslubidagi dumaloq video note pleer */
function VideoNotePlayer({ src, time }: { src: string; time: string }) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const progress = duration > 0 ? Math.min(currentTime / duration, 1) : 0;
  const radius = 48;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) void el.play();
    else el.pause();
  };

  return (
    <div className="flex flex-col gap-1 mb-1 items-center">
      <div className="relative w-[280px] h-[280px] rounded-full overflow-hidden bg-neutral-950 shadow-lg ring-2 ring-black/10">
        <div className="absolute inset-0">
          <video
            ref={videoRef}
            src={src}
            className="w-full h-full object-cover rounded-full"
            playsInline
            controls={false}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onLoadedMetadata={(e) => {
              if (!Number.isNaN(e.currentTarget.duration)) {
                setDuration(e.currentTarget.duration);
              }
            }}
            onTimeUpdate={(e) => {
              setCurrentTime(e.currentTarget.currentTime);
            }}
          />
        </div>

        {/* Dumaloq progress halqasi */}
        <svg className="absolute inset-0" viewBox="0 0 100 100">
          <circle
            cx="50"
            cy="50"
            r={radius}
            stroke="rgba(255,255,255,0.25)"
            strokeWidth="1"
            fill="transparent"
          />
          <circle
            cx="50"
            cy="50"
            r={radius}
            stroke="#fff"
            strokeWidth="1"
            fill="transparent"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            strokeLinecap="round"
            transform="rotate(-90 50 50)"
          />
        </svg>

        {/* Play / Pause tugmasi */}
        <button
          type="button"
          onClick={togglePlay}
          aria-label={isPlaying ? "Pauza" : "Ko'rish"}
          className="absolute inset-0 m-auto flex h-16 w-16 items-center justify-center rounded-full bg-neutral-950/50 text-white shadow-md hover:bg-neutral-950/70 transition"
        >
          {isPlaying ? <Pause size={24} fill="currentColor" /> : <Play size={24} fill="currentColor" className="ml-0.5" />}
        </button>

        {/* Pastki badge'lar */}
        <div className="absolute bottom-3 left-4 flex items-center gap-1 text-[11px] text-white/90">
          <span className="px-2 py-0.5 rounded-full bg-neutral-950/60">
            {formatAudioTime(duration || 0)}
          </span>
        </div>
        <div className="absolute bottom-3 right-4 flex items-center gap-1 text-[11px] text-white/90">
          <span className="px-2 py-0.5 rounded-full bg-neutral-950/60">
            {time}
          </span>
        </div>
      </div>
    </div>
  );
}

/** Telegram uslubidagi ovozli xabar pleer: play tugmasi, waveform progress, vaqt */
function AudioMessagePlayer({ msg }: { msg: Message; isOutgoing: boolean }) {
  const src = msg.mediaUrl ? siteFileUrl(getMediaUrl(msg.mediaUrl)) : '';
  return (
    <div className="min-w-55 max-w-[320px] rounded-2xl border border-border/40 bg-neutral-200/70 shadow-sm backdrop-blur-xl dark:bg-neutral-800/70">
      <TranscribeVoiceMessage audioSrc={src} duration={0} transcription="" showTranscriptionToggle={false} className="p-2" />
    </div>
  );
}

interface MessageBubbleProps {
  message: Message & { items?: Message[] };
  onResend?: (messageIds: string[]) => void;
  /** Xabarni kanalda tahrirlaydi; false – tahrir saqlanmadi */
  onEdit?: (messageId: string, text: string) => Promise<boolean>;
}

function inferMediaKind(msg: Message): {
  isImage: boolean;
  isAudio: boolean;
  isVideo: boolean;
  isVideoNote: boolean;
  isSticker: boolean;
  isFile: boolean;
} {
  const mediaUrl = (msg.mediaUrl ?? "").toLowerCase();
  const mediaType = (msg.mediaType ?? "").toLowerCase();
  const hasMediaUrl = mediaUrl.length > 0;
  const mediaPath = mediaUrl.split(/[?#]/, 1)[0] ?? mediaUrl;
  const isGenericFileType =
    mediaType === "file" ||
    mediaType === "attachment" ||
    mediaType === "media" ||
    mediaType === "application/octet-stream";

  const looksLikeTelegramPhoto = mediaPath.includes("/photo_");
  const looksLikeImageByExt =
    mediaPath.endsWith(".jpg") ||
    mediaPath.endsWith(".jpeg") ||
    mediaPath.endsWith(".png") ||
    mediaPath.endsWith(".gif") ||
    mediaPath.endsWith(".webp") ||
    mediaPath.endsWith(".heic");
  const looksLikeAudioByExt =
    mediaPath.endsWith(".mp3") ||
    mediaPath.endsWith(".m4a") ||
    mediaPath.endsWith(".ogg") ||
    mediaPath.endsWith(".wav") ||
    mediaPath.endsWith(".aac");
  const looksLikeVideoByExt =
    mediaPath.endsWith(".mp4") ||
    mediaPath.endsWith(".mov") ||
    mediaPath.endsWith(".webm") ||
    mediaPath.endsWith(".m4v") ||
    mediaPath.endsWith(".avi");

  const isSticker = mediaType === "image/webp" || mediaType === "sticker";
  const isVideoNote = mediaType === "video_note";
  const isImage =
    mediaType === "image" ||
    mediaType.startsWith("image/") ||
    ((mediaType.length === 0 || isGenericFileType) && (looksLikeTelegramPhoto || looksLikeImageByExt));
  const isAudio =
    mediaType === "audio" ||
    mediaType.startsWith("audio/") ||
    ((mediaType.length === 0 || isGenericFileType) && looksLikeAudioByExt);
  const isVideo =
    isVideoNote ||
    mediaType === "video" ||
    mediaType.startsWith("video/") ||
    mediaType === "application/mp4" ||
    mediaType === "application/x-mpegurl" ||
    ((mediaType.length === 0 || isGenericFileType) && looksLikeVideoByExt);
  const isFile = hasMediaUrl && !isImage && !isAudio && !isVideo && !isSticker;

  return { isImage, isAudio, isVideo, isVideoNote, isSticker, isFile };
}

/** Original file name, when the storage key carries one (our uploads and Telegram documents). */
function getFileName(mediaUrl?: string | null): string {
  const name = mediaUrl?.match(/\/(?:uploads\/[^/]+\/[^/]+\/|telegram\/document_\d+_)([^/?#]+)/)?.[1];
  try {
    return name ? decodeURIComponent(name) : 'Fayl';
  } catch {
    return 'Fayl';
  }
}

function isGroupedImageCandidate(msg: Message): boolean {
  const { isImage, isSticker } = inferMediaKind(msg);
  return isImage || isSticker;
}

function getResolvedMediaUrl(mediaUrl: string | null | undefined): string | null {
  const resolved = getMediaUrl(mediaUrl);
  return typeof resolved === 'string' && resolved.length > 0 ? resolved : null;
}

// {0,100}: cheklanmasa, bo'sh joysiz juda uzun matn sahifani soniyalab qotirib qo'yadi.
const MAP_LINK_REGEX =
  /(?:(?:location|joylashuv|xarita):\s*)?(geo:-?[\d.]+,\s*-?[\d.]+\S*|[^\s(]{0,100}(?:maps\.google|google\.com\/maps|maps\.app\.goo\.gl)\S*)/i;

/** Xaritada ochiladigan manzil va xabarning qolgan matni (u ham mijoz yozgan matn, yashirilmaydi) */
function parseLocation(msg: Message): { address: string; text: string } | null {
  const text = msg.text?.trim() ?? "";
  if (!text) return null;
  if ((msg.mediaType ?? "").toLowerCase() === "location") return { address: text, text: "" };
  // Rasm yoki faylning izohidagi havola: faylning o'zi ko'rinishi kerak, havola matnda bosiladi
  if (msg.mediaUrl) return null;

  const link = text.match(MAP_LINK_REGEX);
  if (link?.[1]) {
    const rest = text.replace(link[0], "").trim();
    return {
      address: link[1].replace(/[.,!?)]+$/, ""),
      text: /[\p{L}\p{N}]/u.test(rest) ? rest : "",
    };
  }

  const prefixed = text.match(/^(?:location|joylashuv|xarita):\s*(.+)$/i);
  return prefixed?.[1] ? { address: prefixed[1].trim(), text } : null;
}

function isPendingMediaUrl(mediaUrl: string | null | undefined): boolean {
  return typeof mediaUrl === 'string' && mediaUrl.trim().startsWith('pending:');
}

function shouldShowMediaPlaceholder(msg: Message, resolvedMediaUrl: string | null): boolean {
  if (resolvedMediaUrl) {
    return false;
  }

  const hasMediaDescriptor =
    Boolean(msg.mediaType) ||
    Boolean(msg.mediaGroupId) ||
    (typeof msg.mediaUrl === 'string' && msg.mediaUrl.trim().length > 0);

  return hasMediaDescriptor;
}

function getGroupedImageGridClass(count: number): string {
  if (count <= 1) {
    return 'grid grid-cols-1 w-[320px] max-w-full';
  }

  return 'grid grid-cols-2 gap-1 w-[360px] max-w-full';
}

function getGroupedImageTileClass(count: number, index: number): string {
  if (count === 1) {
    return 'aspect-[4/5]';
  }

  if (count === 3 && index === 2) {
    return 'col-span-2 aspect-[16/7]';
  }

  return 'aspect-[4/5]';
}

/** Server UTC yoki ISO vaqt yuboradi */
export function parseMessageDate(createdAt: string): Date {
  const raw = createdAt.trim();
  const hasOffset = /[Z+-]\d{2}:?\d{2}$/.test(raw) || raw.endsWith('Z');
  return new Date(hasOffset ? raw : raw + 'Z');
}

/** Xabar vaqtini foydalanuvchi lokal vaqtida ko'rsatish. */
function getLocalTimeString(createdAt: string): string {
  const tz = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined;
  return parseMessageDate(createdAt).toLocaleTimeString('uz-UZ', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    ...(tz ? { timeZone: tz } : {}),
  });
}

export function MessageBubble({ message, onResend, onEdit }: MessageBubbleProps) {
  const isOutgoing = message.direction === 'out';
  const time = getLocalTimeString(message.createdAt);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [isEditing, setIsEditing] = useState(false);

  const hasItems = message.items && message.items.length > 0;
  // `temp-` xabar serverda yo'q, uni qayta navbatga qo'yib bo'lmaydi.
  const failedItems = (hasItems ? message.items! : [message]).filter((item) => item.status === 'failed');
  const failedIds = failedItems.filter((item) => !item.id.startsWith('temp-')).map((item) => item.id);
  const failureReason = failedItems.find((item) => item.failureReason)?.failureReason;
  const imageMessages = hasItems
    ? message.items!.filter((item) => isGroupedImageCandidate(item) && Boolean(getResolvedMediaUrl(item.mediaUrl)))
    : isGroupedImageCandidate(message) && getResolvedMediaUrl(message.mediaUrl)
      ? [message]
      : [];
  const groupedImageItems = hasItems
    ? message.items!.filter((item) => isGroupedImageCandidate(item))
    : [];
  const showsImageGroupLayout =
    groupedImageItems.length > 0 && groupedImageItems.length === message.items?.length;
  const visibleGroupedImageItems =
    showsImageGroupLayout && groupedImageItems.length > 4
      ? groupedImageItems.slice(0, 4)
      : groupedImageItems;
  const hiddenGroupedImageCount =
    showsImageGroupLayout && groupedImageItems.length > 4
      ? groupedImageItems.length - visibleGroupedImageItems.length
      : 0;
  const imageSlides = imageMessages
    .map((m) => siteFileUrl(getMediaUrl(m.mediaUrl!)))
    .filter((url): url is string => typeof url === 'string' && url.length > 0)
    .map((src) => ({ src }));

  const openLightboxAt = (index: number) => {
    setLightboxIndex(index);
    setLightboxOpen(true);
  };

  const renderMedia = (
    msg: Message,
    options?: {
      imageButtonClassName?: string;
      imageClassName?: string;
    }
  ) => {
    const { isImage, isAudio, isVideoNote, isVideo, isSticker, isFile } = inferMediaKind(msg);
    const resolvedMediaUrl = getResolvedMediaUrl(msg.mediaUrl);
    const placeholderVariant = isPendingMediaUrl(msg.mediaUrl) ? 'pending' : 'unavailable';
    const imageBoxClassName =
      options?.imageButtonClassName ?? (isSticker ? 'size-40 min-h-0 bg-transparent dark:bg-transparent' : undefined);

    if (shouldShowMediaPlaceholder(msg, resolvedMediaUrl)) {
      const pendingKind: 'image' | 'video' | 'audio' | 'file' | 'unknown' =
        isImage || isSticker ? 'image' :
        isVideo || isVideoNote ? 'video' :
        isAudio ? 'audio' :
        isFile ? 'file' :
        'unknown';

      return (
        <PendingMediaPlaceholder
          kind={pendingKind}
          variant={placeholderVariant}
          className={imageBoxClassName}
        />
      );
    }

    if ((isImage || isSticker) && resolvedMediaUrl) {
      const imageIndex = imageMessages.findIndex((m) => m.id === msg.id);
      return (
        <ImageWithExpiredFallback
          key={msg.id}
          src={resolvedMediaUrl}
          alt="Media"
          className={cn(
            'max-w-full rounded-2xl max-h-64 object-contain cursor-pointer hover:opacity-90 transition-opacity',
            options?.imageClassName
          )}
          buttonClassName={imageBoxClassName}
          fallbackClassName={options?.imageButtonClassName}
          onClick={() => imageIndex >= 0 && openLightboxAt(imageIndex)}
        />
      );
    }

    if (isVideo && resolvedMediaUrl) {
      const videoSrc = siteFileUrl(resolvedMediaUrl);
      if (isVideoNote) {
        return (
          <VideoNotePlayer key={msg.id} src={videoSrc} time={time} />
        );
      }
      return (
        <div key={msg.id} className="flex flex-col gap-1 min-w-60 max-w-full mb-1 rounded-2xl overflow-hidden bg-neutral-950/5 shadow-md border border-border/50">
          <div className="relative w-full aspect-video max-h-80 min-h-50 [&_video]:rounded-2xl">
            <div className="absolute inset-0">
              <ReactPlayer
                src={videoSrc}
                controls
                width="100%"
                height="100%"
                style={{ position: 'absolute', top: 0, left: 0 }}
                playsInline
              />
            </div>
          </div>
        </div>
      );
    }

    if (isAudio && resolvedMediaUrl) {
      return (
        <div key={msg.id}>
          <AudioMessagePlayer msg={{ ...msg, mediaUrl: resolvedMediaUrl }} isOutgoing={isOutgoing} />
        </div>
      );
    }

    if (isFile && resolvedMediaUrl) {
      return (
        <div key={msg.id} className="flex items-center gap-3 p-2 bg-neutral-50/10 dark:bg-neutral-950/10 rounded-xl mb-1 min-w-50">
          <div className={cn("p-2 rounded-lg", isOutgoing ? "bg-white/20 text-white" : "bg-primary/20 text-primary")}>
            <FileText size={24} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold truncate" title={getFileName(msg.mediaUrl)}>{getFileName(msg.mediaUrl)}</p>
            <a 
              href={siteFileUrl(resolvedMediaUrl)}
              target="_blank" 
              rel="noopener noreferrer"
              className={cn("text-[10px] hover:underline font-bold uppercase", isOutgoing ? "text-white" : "text-primary")}
            >
              Faylni yuklab olish
            </a>
          </div>
        </div>
      );
    }

    return null;
  };
  const { isAudio, isVideo } = inferMediaKind(message);
  const isSticker = message.mediaType === 'image/webp' || message.mediaType === 'sticker';
  const location = !hasItems ? parseLocation(message) : null;
  const locationAddress = location?.address;
  const isLocationMessage = Boolean(locationAddress);
  const groupText = hasItems 
    ? message.items?.map(getMessageText).filter(Boolean).join('\n')
    : getMessageText(message);
  const visibleText = location ? location.text : groupText;
  const editable = onEdit && !location ? findEditableMessage(message) : null;
  const isCallMessage = Boolean(message.callType);
  const hasMedia = hasItems || Boolean(message.mediaUrl);
  const hasVisualContent = hasMedia || isLocationMessage;
  const isAudioMessage = !hasItems && isAudio;
  const isSimpleTextMessage = !isCallMessage && !hasVisualContent && Boolean(visibleText);

  return (
    <div className={cn("flex flex-col px-4 py-2", isOutgoing ? "items-end" : "items-start")}>
      <div className={cn(
        "flex flex-col max-w-[min(29rem,100%)] text-[14px] shadow-sm overflow-hidden",
        hasVisualContent ? "px-0.5 pb-2" : "px-3 py-2",
        isSimpleTextMessage && "rounded",
        isAudioMessage && "bg-transparent p-0 shadow-none",
        isVideo && "rounded-full shadow-none bg-[rgb(118,106,200,1)] px-0 py-0",
        isLocationMessage
          ? cn(
              isOutgoing
                ? "rounded-[28px] bg-[rgb(118,106,200,1)] px-2 py-2 text-white"
                : "bg-transparent p-0 shadow-none"
            )
          : isCallMessage
            ? "bg-transparent shadow-none p-0"
            : isSticker && !groupText
              ? "bg-transparent shadow-none px-0 py-0"
              : isAudioMessage
                ? "bg-transparent text-neutral-950 dark:text-neutral-50"
                : isOutgoing
                  ? cn(
                      "bg-[rgb(118,106,200,1)] text-white flex-row",
                      isSimpleTextMessage ? "rounded" : "rounded-full rounded-br-none"
                    )
                  : cn(
                      // Chat foni to'q rasm: fonsiz pufakda vaqt ko'rinmay qoladi
                      "bg-neutral-50 dark:bg-neutral-900 text-neutral-950 dark:text-neutral-50",
                      isSimpleTextMessage ? "rounded" : "rounded-full rounded-bl-none"
                    ),
        isVideo && "dark:bg-transparent",
        hasVisualContent && "flex-col rounded",
        // Sabab uzun matn: bir qatorda turganda vaqt va "Qayta yuborish" tugmasini siqib qo'yardi
        (failureReason || isEditing) && "flex-col"
      )}>
        {locationAddress ? (
          <ViewOnMap address={locationAddress} isOutgoing={isOutgoing} />
        ) : isCallMessage ? (
          <div className="space-y-2">
            <CallMessageBubble
              text={message.text}
              time={time}
              callType={message.callType!}
              durationSeconds={message.callDurationSeconds}
              isOutgoing={isOutgoing}
            />
            {message.mediaUrl ? (
              <AudioMessagePlayer msg={message} isOutgoing={isOutgoing} />
            ) : null}
          </div>
        ) : hasItems ? (
          showsImageGroupLayout ? (
            <div className={getGroupedImageGridClass(visibleGroupedImageItems.length)}>
              {visibleGroupedImageItems.map((item, idx) => {
                const imageIndex = imageMessages.findIndex((imageMessage) => imageMessage.id === item.id);
                const overlayCount =
                  hiddenGroupedImageCount > 0 && idx === visibleGroupedImageItems.length - 1
                    ? hiddenGroupedImageCount
                    : 0;

                return (
                  <div
                    key={item.id}
                    className={cn(
                      "relative overflow-hidden rounded-2xl bg-neutral-950/5",
                      getGroupedImageTileClass(visibleGroupedImageItems.length, idx)
                    )}
                  >
                    {renderMedia(item, {
                      imageButtonClassName: 'h-full w-full mb-0 focus:ring-0 focus:ring-offset-0',
                      imageClassName: 'h-full w-full rounded-none max-h-none',
                    })}
                    {overlayCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => openLightboxAt(imageIndex >= 0 ? imageIndex : idx)}
                        className="absolute inset-0 flex items-center justify-center bg-neutral-950/55 text-2xl font-bold text-white"
                      >
                        +{overlayCount}
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className={cn("grid gap-1", groupedImageItems.length > 1 ? "grid-cols-2" : "grid-cols-1")}>
              {message.items!.map((item) => (
                // Fayl kartasi telefonda yarim ustunga sig'maydi
                <div key={item.id} className={cn(groupedImageItems.length > 1 && !isGroupedImageCandidate(item) && "col-span-2")}>
                  {renderMedia(item)}
                </div>
              ))}
            </div>
          )
        ) : (
          renderMedia(message)
        )}

        {isEditing && onEdit && editable ? (
          <EditMessageForm
            text={editable.text}
            onSave={(text) => onEdit(editable.id, text)}
            onClose={() => setIsEditing(false)}
          />
        ) : !isCallMessage && visibleText && (
          <p className="min-w-0 max-w-full whitespace-pre-wrap wrap-break-words wrap-anywhere">
            <FormattedMessageText
              text={visibleText}
              linkClassName={isOutgoing ? 'text-white underline' : 'text-neutral-950 dark:text-neutral-50 underline'}
            />
          </p>
        )}

        {!isCallMessage && !groupText && !message.mediaUrl && !hasItems && !locationAddress && (
          <p className="italic text-xs opacity-50">Media xabar keldi</p>
        )}
        {!isCallMessage && (
          <sub className={cn(
            // <sub> da qator balandligi 0: leading-4 bo'lmasa vaqt pufak chetiga chiqadi, tugma esa 0 px qoladi
            "text-[10px] ml-2 flex items-center gap-1.5 leading-4",
            isOutgoing ? "text-white/70" : "bottom-0 self-end text-neutral-500 dark:text-neutral-400",
            isSticker && !groupText && "bg-neutral-50/20 dark:bg-neutral-950/20 backdrop-blur-sm rounded-full px-2 py-0.5 w-fit self-end"
          )}>
            <span>{time}</span>
            {isOutgoing && message.status === 'pending' && <Loader2 size={12} className="animate-spin" />}
            {isOutgoing && message.status === 'sent' && <Check size={12} />}
            {isOutgoing && message.status === 'read' && (
              <span title="O'qildi"><CheckCheck size={14} /></span>
            )}
            {isOutgoing && (message.status === 'failed' || failedIds.length > 0) && (
              <span role="img" aria-label="Yuborilmadi" title="Yuborilmadi">
                <X size={12} className="text-red-300" />
              </span>
            )}
            {editable && !isEditing && (
              <button
                type="button"
                aria-label="Tahrirlash"
                title="Tahrirlash"
                onClick={() => setIsEditing(true)}
                className="-m-1 rounded-sm p-1 hover:text-white focus-visible:outline-2 focus-visible:outline-current"
              >
                <Pencil size={11} />
              </button>
            )}
            {isOutgoing && onResend && failedIds.length > 0 && (
              <button
                type="button"
                onClick={() => onResend(failedIds)}
                className="rounded-sm underline underline-offset-2 hover:text-white focus-visible:outline-2 focus-visible:outline-current"
              >
                Qayta yuborish
              </button>
            )}
          </sub>
        )}
        {isOutgoing && failureReason && (
          <p className="mt-1 text-xs text-white/90">Yuborilmadi: {failureReason}</p>
        )}
      </div>
      {imageSlides.length > 0 && (
        <Lightbox
          open={lightboxOpen}
          close={() => setLightboxOpen(false)}
          index={lightboxIndex}
          slides={imageSlides}
          labels={{ Close: 'Yopish', Previous: 'Oldingi', Next: 'Keyingi' }}
        />
      )}
    </div>
  );
}
