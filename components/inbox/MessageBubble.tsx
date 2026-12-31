'use client';

import React, { useState, useRef } from 'react';
import dynamic from 'next/dynamic';
import { ArrowDownLeft, ArrowUpRight, Check, CheckCheck, Clock, Copy, Download, FileText, Link2, Loader2, Pause, Pencil, Phone, Play, RotateCw, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Conversation, Message, MessageCallType } from '@/lib/types/inbox';
import { siteFileUrl } from '@/lib/client/file-url';
import { Button } from '@/components/ui/button';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu';
import { Textarea } from '@/components/ui/textarea';
import { FormattedMessageText } from './FormattedMessageText';
import { parseLocation } from './location';
import { LocationMessage } from './LocationMessage';
import { MediaBadge, MessageMedia, Sticker, type MediaItem } from './MessageMedia';
import { copyText, formatMediaTime, getLocalTimeString, getMediaUrl, parseMessageDate } from './shared';
import { isAnimatedSticker } from './TelegramSticker';

const MediaLightbox = dynamic(() => import('./MediaLightbox'), { ssr: false });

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
    <div className="w-80 min-w-full max-w-full space-y-2 p-2">
      <Textarea
        autoFocus
        value={value}
        maxLength={4096}
        disabled={saving}
        aria-label="Xabarni tahrirlash"
        className="max-h-60 min-h-0 scroll-my-24 border-current/40 bg-transparent text-base text-inherit dark:bg-transparent"
        onFocus={({ currentTarget }) => {
          currentTarget.setSelectionRange(value.length, value.length);
          currentTarget.scrollIntoView({ block: 'nearest' });
        }}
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
          className="rounded-full text-inherit hover:bg-black/10 hover:text-inherit dark:hover:bg-white/15"
          onClick={onClose}
        >
          Bekor qilish
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!nextText || saving}
          className="rounded-full bg-(--chat-out-accent) text-(--chat-out) hover:bg-(--chat-out-accent)/90"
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

/** Qo'ng'iroq xabari: matn, vaqt, davomiylik, telefon ikonkasi */
function CallMessage({
  text,
  time,
  callType,
  durationSeconds,
}: {
  text: string;
  time: string;
  callType: MessageCallType;
  durationSeconds?: number | null;
}) {
  const isMissedOrDeclined = callType === 'missed' || callType === 'declined' || callType === 'canceled';
  // Eski yozuvlarda javobsiz qo'ng'iroqning jiringlash vaqti davomiylik bo'lib saqlangan.
  const duration = !isMissedOrDeclined && durationSeconds ? formatCallDuration(durationSeconds) : '';
  const DirectionIcon = callType === 'outgoing' ? ArrowUpRight : ArrowDownLeft;
  return (
    <div className="flex min-w-56 items-center gap-4 px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{text}</p>
        <div className="flex items-center gap-1 text-sm/[18px] text-(--bubble-meta)">
          <DirectionIcon size={15} className={cn('shrink-0', isMissedOrDeclined && 'text-red-500')} />
          <span>{duration ? `${time}, ${duration}` : time}</span>
        </div>
      </div>
      <Phone size={22} className={cn('shrink-0', isMissedOrDeclined ? 'text-red-500' : 'text-(--bubble-accent)')} />
    </div>
  );
}

/** Dumaloq video xabar */
function VideoNotePlayer({ src }: { src: string }) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const progress = duration > 0 ? Math.min(currentTime / duration, 1) : 0;

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) void el.play();
    else el.pause();
  };

  return (
    <div className="relative size-70 max-w-full">
      <video
        ref={videoRef}
        src={src}
        className="size-full rounded-full bg-neutral-950 object-cover"
        playsInline
        controls={false}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onLoadedMetadata={(e) => {
          if (!Number.isNaN(e.currentTarget.duration)) setDuration(e.currentTarget.duration);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
      />
      <svg className="pointer-events-none absolute inset-0 -rotate-90" viewBox="0 0 100 100" aria-hidden>
        <circle
          cx="50"
          cy="50"
          r="48"
          pathLength="1"
          stroke="#fff"
          strokeOpacity="0.8"
          strokeWidth="1.2"
          strokeLinecap="round"
          fill="none"
          strokeDasharray="1"
          strokeDashoffset={1 - progress}
          className={cn(progress === 0 && 'invisible')}
        />
      </svg>
      <button
        type="button"
        onClick={togglePlay}
        aria-label={isPlaying ? 'Pauza' : "Ko'rish"}
        className={cn(
          'absolute inset-0 grid cursor-pointer place-items-center rounded-full text-white transition-opacity focus-visible:outline-2 focus-visible:outline-(--chat-accent)',
          isPlaying && 'opacity-0 hover:opacity-100 focus-visible:opacity-100'
        )}
      >
        <span className="grid size-[54px] place-items-center rounded-full bg-black/35">
          {isPlaying ? <Pause fill="currentColor" /> : <Play fill="currentColor" className="ml-0.5" />}
        </span>
      </button>
      <MediaBadge className="bottom-1 left-1">{formatMediaTime(isPlaying ? currentTime : duration)}</MediaBadge>
    </div>
  );
}

const WAVEFORM = [8, 12, 16, 12, 10, 18, 23, 16, 14, 20, 12, 16, 22, 18, 14, 10, 16, 23, 18, 14, 12, 10, 8, 12, 16, 14, 10, 6];

/** Ovozli xabar: dumaloq tugma, to'lqin va davomiylik */
function VoiceMessage({ src }: { src: string }) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) void audio.play().catch(() => setIsPlaying(false));
    else audio.pause();
  };

  return (
    <div className="flex items-center gap-2.5 p-2">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => setCurrentTime(0)}
        onLoadedMetadata={(e) => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
      />
      <button
        type="button"
        onClick={togglePlay}
        aria-label={isPlaying ? 'Pauza' : 'Tinglash'}
        className="grid size-12 shrink-0 cursor-pointer place-items-center rounded-full bg-(--bubble-accent) text-[var(--bubble-on-accent,var(--bubble))] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--bubble-accent)"
      >
        {isPlaying ? <Pause fill="currentColor" /> : <Play fill="currentColor" className="ml-0.5" />}
      </button>
      <div className="min-w-0">
        <div className="flex h-6 items-end gap-0.5 overflow-hidden" aria-hidden>
          {[...WAVEFORM, ...WAVEFORM.slice(0, 16)].map((height, index, bars) => (
            <span
              key={index}
              style={{ height }}
              className={cn(
                'w-0.5 shrink-0 rounded-full bg-(--bubble-accent)',
                index / bars.length >= (duration ? currentTime / duration : 0) && 'opacity-40'
              )}
            />
          ))}
        </div>
        <span className="text-sm/[18px] tabular-nums text-(--bubble-meta)">
          {formatMediaTime(currentTime > 0 ? currentTime : duration)}
        </span>
      </div>
    </div>
  );
}

/** Fayl qatori; manzili yo'q bo'lsa, yuborilayotgan yoki yo'qolgan fayl */
function FileMessage({ name, href, isPending }: { name: string; href?: string; isPending: boolean }) {
  return (
    <div className="flex min-w-60 items-center gap-2.5 p-2">
      <div className="grid size-12 shrink-0 place-items-center rounded-full bg-(--bubble-accent) text-[var(--bubble-on-accent,var(--bubble))]">
        {isPending ? <Loader2 className="animate-spin" /> : <FileText />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium" title={name}>{name}</p>
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm/[18px] text-(--bubble-link) hover:underline"
          >
            Faylni yuklab olish
          </a>
        ) : (
          <span className="text-sm/[18px] text-(--bubble-meta)">{isPending ? 'Yuborilmoqda…' : 'Fayl mavjud emas'}</span>
        )}
      </div>
    </div>
  );
}

interface MessageBubbleProps {
  message: Message & { items?: Message[] };
  /** Ketma-ket xabarlar guruhi: tashqi burchaklar faqat birinchi va oxirgi pufakda to'liq dumaloq */
  startsGroup?: boolean;
  endsGroup?: boolean;
  conversation?: Conversation;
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

  const isSticker = mediaType === "image/webp" || mediaType === "sticker" || isAnimatedSticker(mediaType);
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
    mediaType === "animation" ||
    mediaType === "video" ||
    mediaType.startsWith("video/") ||
    mediaType === "application/mp4" ||
    mediaType === "application/x-mpegurl" ||
    ((mediaType.length === 0 || isGenericFileType) && looksLikeVideoByExt);
  const isFile = hasMediaUrl && !isImage && !isAudio && !isVideo && !isSticker;

  return { isImage, isAudio, isVideo, isVideoNote, isSticker, isFile };
}

/** Original file name, when the storage key carries one (our uploads and Telegram documents). */
function getFileName(mediaUrl?: string | null): string | null {
  const name = mediaUrl?.match(/\/(?:uploads\/[^/]+\/[^/]+\/|telegram\/document_\d+_)([^/?#]+)/)?.[1];
  try {
    return name ? decodeURIComponent(name) : null;
  } catch {
    return null;
  }
}

function getResolvedMediaUrl(mediaUrl: string | null | undefined): string | null {
  const resolved = getMediaUrl(mediaUrl);
  return typeof resolved === 'string' && resolved.length > 0 ? resolved : null;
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

type PartKind = 'image' | 'video' | 'sticker' | 'note' | 'audio' | 'file';

/** Xabar faylining ko'rinishi; faylsiz xabarda null */
function getPartKind(msg: Message, resolvedUrl: string | null): PartKind | null {
  if (!resolvedUrl && !shouldShowMediaPlaceholder(msg, resolvedUrl)) return null;
  const { isImage, isAudio, isVideoNote, isVideo, isSticker } = inferMediaKind(msg);
  if (isSticker) return 'sticker';
  if (isImage) return 'image';
  if (isVideoNote) return 'note';
  if (isVideo) return 'video';
  return isAudio ? 'audio' : 'file';
}

/** Faylga nomi saqlanmagan bo'lsa, yuklab olishda shu nom beriladi */
const PART_NAMES: Record<PartKind, string> = {
  image: 'Rasm',
  video: 'Video',
  sticker: 'Stiker',
  note: 'Video xabar',
  audio: 'Ovozli xabar',
  file: 'Fayl',
};

const MENU = 'min-w-52 rounded-2xl border-border/70 p-2 shadow-xl';
const MENU_ITEM = 'gap-3 rounded-xl px-3 py-2 text-sm font-medium';

function BubbleTail({ isOutgoing }: { isOutgoing: boolean }) {
  return (
    <svg
      width="11"
      height="20"
      viewBox="0 0 11 20"
      aria-hidden
      className={cn('absolute -bottom-px -z-10 fill-(--bubble)', isOutgoing ? '-right-2' : '-left-2 -scale-x-100')}
    >
      <path d="M0 0h3c.3 7 2.7 13.2 7.3 17.2.8.7.3 1.8-.7 1.8H0z" />
    </svg>
  );
}

export function MessageBubble({ message, startsGroup = true, endsGroup = true, conversation, onResend, onEdit }: MessageBubbleProps) {
  const isOutgoing = message.direction === 'out';
  const time = getLocalTimeString(message.createdAt);
  const [openedMediaId, setOpenedMediaId] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  /** O'ng tugma bosilgan joydagi havola va belgilangan matn */
  const [menuTarget, setMenuTarget] = useState<{ link?: string; selection?: string }>({});

  const messages = message.items?.length ? message.items : [message];
  // `temp-` xabar serverda yo'q, uni qayta navbatga qo'yib bo'lmaydi.
  const failedItems = messages.filter((item) => item.status === 'failed');
  const failedIds = failedItems.filter((item) => !item.id.startsWith('temp-')).map((item) => item.id);
  const failureReason = failedItems.find((item) => item.failureReason)?.failureReason;

  const isCallMessage = Boolean(message.callType);
  const location = message.items?.length ? null : parseLocation(message);
  const text = location
    ? location.text
    : messages.map(getMessageText).filter(Boolean).join('\n');
  const editable = onEdit && !location ? findEditableMessage(message) : null;

  const parts = messages.flatMap((item) => {
    const url = getResolvedMediaUrl(item.mediaUrl);
    const kind = location ? null : getPartKind(item, url);
    return kind ? [{ item, url, kind, isPending: isPendingMediaUrl(item.mediaUrl) }] : [];
  });
  // Stiker va dumaloq video pufaksiz turadi; albom yoki izoh ichida stiker oddiy rasm
  const bare =
    parts.length === 1 && !text && !isCallMessage && (parts[0].kind === 'sticker' || (parts[0].kind === 'note' && parts[0].url))
      ? parts[0]
      : null;
  const files = parts.filter(({ kind }) => kind === 'audio' || kind === 'file');
  const media: MediaItem[] = parts
    .filter(({ kind }) => kind !== 'audio' && kind !== 'file')
    .map(({ item, url, kind, isPending }) => ({
      id: item.id,
      src: url,
      kind: kind === 'video' || kind === 'note' ? 'video' : 'image',
      isGif: item.mediaType === 'animation',
      mediaType: item.mediaType,
      isPending,
    }));
  const openableMedia = media.filter(({ src }) => src);

  const isJustMedia = !bare && media.length > 0 && files.length === 0 && !text;
  const isEmpty = !isCallMessage && !text && !location && parts.length === 0;

  const statusIcon = isOutgoing && (
    <>
      {message.status === 'pending' && <Clock size={13} role="img" aria-label="Yuborilmoqda" />}
      {message.status === 'sent' && <Check size={16} />}
      {message.status === 'read' && (
        <span title="O'qildi"><CheckCheck size={16} /></span>
      )}
      {(message.status === 'failed' || failedIds.length > 0) && (
        <span role="img" aria-label="Yuborilmadi" title="Yuborilmadi">
          <X size={14} className="text-red-600 dark:text-white" />
        </span>
      )}
    </>
  );
  const meta = (
    <>
      <span>{time}</span>
      {statusIcon}
      {isOutgoing && onResend && failedIds.length > 0 && (
        <button
          type="button"
          onClick={() => onResend(failedIds)}
          className="cursor-pointer rounded-sm underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-current"
        >
          Qayta yuborish
        </button>
      )}
    </>
  );
  // Ovozli xabar va faylning pastki o'ng burchagi bo'sh, vaqt uchun alohida qator kerak emas
  const isMetaInCorner = files.length > 0 && !text && !isCallMessage && failedItems.length === 0;
  const hasTextBlock = !isEditing && !isCallMessage && !(location && !text) && !isJustMedia && !isMetaInCorner && !bare;

  const handleContextMenu = ({ currentTarget, target }: React.MouseEvent) => {
    const selected = window.getSelection();
    const isInside = selected?.anchorNode && currentTarget.contains(selected.anchorNode);
    setMenuTarget({
      link: (target as Element).closest<HTMLAnchorElement>('a[href]:not([download])')?.href,
      selection: (isInside && selected?.toString().trim()) || undefined,
    });
  };
  const copyable = menuTarget.selection ?? (location ? message.text : text);
  const [download] = parts.length === 1 ? parts.filter(({ url }) => url) : [];
  const canResend = isOutgoing && onResend && failedIds.length > 0;
  const hasMenu = Boolean(copyable || menuTarget.link || download || editable || canResend);

  return (
    <div className={cn('group/bubble flex flex-col', isOutgoing ? 'items-end' : 'items-start', endsGroup ? 'mb-1.5' : 'mb-0.5')}>
      <ContextMenu>
        <ContextMenuTrigger asChild disabled={isEditing}>
          <div
            onContextMenu={handleContextMenu}
            className={cn(
              'relative isolate flex max-w-[min(480px,calc(100%-2.75rem))] flex-col text-base/[21px]',
              isOutgoing
                ? '[--bubble-accent:var(--chat-out-accent)] [--bubble-link:var(--chat-out-link)] [--bubble-meta:color-mix(in_oklab,var(--chat-out-accent)_85%,var(--chat-out))] [--bubble:var(--chat-out)] text-(--chat-out-text)'
                : '[--bubble-accent:var(--chat-accent)] [--bubble-link:var(--chat-link)] [--bubble-meta:var(--chat-secondary)] [--bubble:var(--chat-in)] text-(--chat-text) dark:[--bubble-on-accent:#fff]',
              !bare && 'rounded-[15px] bg-(--bubble) shadow-[0_1px_2px_rgb(16_35_47/0.15)]',
              !bare && (isOutgoing ? 'rounded-r-[5px]' : 'rounded-l-[5px]'),
              !bare && startsGroup && (isOutgoing ? 'rounded-tr-[15px]' : 'rounded-tl-[15px]'),
              !bare && endsGroup && (isOutgoing ? 'rounded-br-none' : 'rounded-bl-none')
            )}
          >
            {!bare && endsGroup && <BubbleTail isOutgoing={isOutgoing} />}

            {bare && (
              <div className="relative">
                {bare.kind === 'note' ? (
                  <VideoNotePlayer src={siteFileUrl(bare.url!)} />
                ) : (
                  <Sticker item={media[0]} onOpen={() => setOpenedMediaId(bare.item.id)} />
                )}
                <MediaBadge className="bottom-1 right-1">{meta}</MediaBadge>
              </div>
            )}

            {isCallMessage && (
              <CallMessage
                text={message.text}
                time={time}
                callType={message.callType!}
                durationSeconds={message.callDurationSeconds}
              />
            )}

            {!bare && media.length > 0 && (
              <div className={cn('rounded-[inherit]', (!isJustMedia || failureReason) && 'rounded-b-none')}>
                <MessageMedia items={media} hasCaption={!isJustMedia} onOpen={(item) => setOpenedMediaId(item.id)}>
                  {isJustMedia && <MediaBadge className="bottom-0.5 right-0.5">{meta}</MediaBadge>}
                </MessageMedia>
              </div>
            )}

            {files.map(({ item, url, kind, isPending }) =>
              kind === 'audio' && url ? (
                <VoiceMessage key={item.id} src={siteFileUrl(url)} />
              ) : (
                <FileMessage
                  key={item.id}
                  name={(kind === 'file' && getFileName(item.mediaUrl)) || PART_NAMES[kind]}
                  href={siteFileUrl(url)}
                  isPending={isPending}
                />
              )
            )}
            {isMetaInCorner && (
              <span className="absolute right-2 bottom-[7px] flex items-center gap-1 text-xs/3 text-(--bubble-meta)">{meta}</span>
            )}

            {location && (
              <LocationMessage
                location={location}
                sentAt={parseMessageDate(message.createdAt).getTime()}
                conversation={isOutgoing ? undefined : conversation}
                meta={text ? null : meta}
              />
            )}

            {isEditing && onEdit && editable && (
              <EditMessageForm
                text={editable.text}
                onSave={(nextText) => onEdit(editable.id, nextText)}
                onClose={() => setIsEditing(false)}
              />
            )}

            {hasTextBlock && (
              // Izoh rasmdan kengaymaydi. Vaqt oxirgi qatorda joy bo'lsa shu qatorda, bo'lmasa keyingi qatorda turadi
              <div className={cn('flow-root px-2 pt-1 pb-[5px] wrap-anywhere', (media.length > 0 || location) && 'w-0 min-w-full')}>
                {text && <FormattedMessageText text={text} linkClassName="text-(--bubble-link)" />}
                {isEmpty && <span className="text-sm italic text-(--bubble-meta)">Media xabar keldi</span>}
                <span className="float-right mt-[9px] ml-2 flex h-3 items-center gap-1 text-xs/3 whitespace-nowrap text-(--bubble-meta) select-none">
                  {meta}
                </span>
              </div>
            )}

            {isOutgoing && failureReason && (
              <p
                className={cn(
                  'px-2 pb-1.5 text-sm/[18px]',
                  media.length > 0 && 'w-0 min-w-full pt-1',
                  bare && 'mt-1 rounded-xl bg-black/50 text-white'
                )}
              >
                Yuborilmadi: {failureReason}
              </p>
            )}

            {editable && !isEditing && (
              <button
                type="button"
                aria-label="Tahrirlash"
                title="Tahrirlash"
                onClick={() => setIsEditing(true)}
                className="absolute right-full bottom-0 mr-2 grid size-8 cursor-pointer place-items-center rounded-full bg-(--chat-service) text-white opacity-0 transition-opacity group-hover/bubble:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
              >
                <Pencil size={15} />
              </button>
            )}
          </div>
        </ContextMenuTrigger>
        {hasMenu && (
          // Fokus tahrirlash maydonida qolishi kerak
          <ContextMenuContent className={MENU} onCloseAutoFocus={(event) => event.preventDefault()}>
            {menuTarget.link && (
              <ContextMenuItem className={MENU_ITEM} onSelect={() => void copyText(menuTarget.link!)}>
                <Link2 />
                Havoladan nusxa olish
              </ContextMenuItem>
            )}
            {copyable && (
              <ContextMenuItem className={MENU_ITEM} onSelect={() => void copyText(copyable)}>
                <Copy />
                {menuTarget.selection ? 'Belgilangan matndan nusxa olish' : 'Nusxa olish'}
              </ContextMenuItem>
            )}
            {editable && (
              <ContextMenuItem className={MENU_ITEM} onSelect={() => setIsEditing(true)}>
                <Pencil />
                Tahrirlash
              </ContextMenuItem>
            )}
            {download && (
              <ContextMenuItem className={MENU_ITEM} asChild>
                <a href={siteFileUrl(download.url!)} download={getFileName(download.item.mediaUrl) ?? PART_NAMES[download.kind]}>
                  <Download />
                  Yuklab olish
                </a>
              </ContextMenuItem>
            )}
            {canResend && (
              <ContextMenuItem className={MENU_ITEM} onSelect={() => onResend(failedIds)}>
                <RotateCw />
                Qayta yuborish
              </ContextMenuItem>
            )}
          </ContextMenuContent>
        )}
      </ContextMenu>

      {openedMediaId && (
        <MediaLightbox
          items={openableMedia}
          index={openableMedia.findIndex(({ id }) => id === openedMediaId)}
          onClose={() => setOpenedMediaId(null)}
        />
      )}
    </div>
  );
}
