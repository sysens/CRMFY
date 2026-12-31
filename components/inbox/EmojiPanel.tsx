'use client';

import React, { useRef, useState } from 'react';
import useSWR from 'swr';
import useSWRInfinite from 'swr/infinite';
import { useInView } from 'motion/react';
import {
  Bird,
  Clock,
  CupSoda,
  Delete,
  Flag,
  Lightbulb,
  Loader2,
  Percent,
  Plane,
  Search,
  Smile,
  Sticker as StickerIcon,
  Trophy,
  type LucideIcon,
} from 'lucide-react';
import { useDebounce } from '@/lib/client/hooks';
import { cn } from '@/lib/utils';
import { EMOJI_GROUPS, getRecentEmojis, rememberEmoji, searchEmojis } from './emoji-list';
import { AnimatedSticker, isAnimatedSticker } from './TelegramSticker';

export interface TelegramFile {
  url: string;
  mediaType: string;
}

interface CatalogFile {
  fileId: string;
  mediaType: string;
  emoji?: string;
  thumb?: string;
  width?: number;
  height?: number;
}

interface StickerSet {
  id: string;
  accessHash: string;
  title: string;
  count: number;
}

interface StickersAnswer {
  channelAccountId: string;
  favorites: CatalogFile[];
  recent: CatalogFile[];
  sets: StickerSet[];
}

interface GifsAnswer {
  channelAccountId: string;
  gifs: CatalogFile[];
  nextOffset: string | null;
}

type Tab = 'emoji' | 'stickers' | 'gifs';

const GROUP_ICONS: Record<string, LucideIcon> = {
  smileys: Smile,
  nature: Bird,
  food: CupSoda,
  travel: Plane,
  activity: Trophy,
  objects: Lightbulb,
  symbols: Percent,
  flags: Flag,
};

// Telegram fayl havolalarini vaqti-vaqti bilan yangilaydi: eskisi bilan yuborib bo'lmaydi
const LIST_LIFETIME_MS = 20 * 60 * 1000;
const LIST_OPTIONS = { dedupingInterval: LIST_LIFETIME_MS, revalidateOnFocus: false, revalidateOnReconnect: false };

async function fetchList<T>(url: string): Promise<T> {
  const response = await fetch(url);
  const answer = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(answer.error || "Ro'yxatni yuklab bo'lmadi");
  return answer;
}

const listUrl = (conversationId: string, params: Record<string, string>) =>
  `/api/inbox/conversations/${conversationId}/telegram/media?${new URLSearchParams(params)}`;

const fileUrl = (channelAccountId: string, { fileId }: CatalogFile) => `tg://${channelAccountId}/${fileId}`;

/** Hali yuborilmagan faylning ko'rinishi: kichik rasmi (`thumb`) yoki o'zi (`type`) */
const previewUrl = (url: string, params: Record<string, string>) =>
  `/api/media/telegram?${new URLSearchParams({ url, ...params })}`;

function SearchField({ value, onChange, placeholder, children }: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex h-10 shrink-0 items-center gap-2 rounded-full bg-(--chat-field) px-3 text-(--chat-secondary)">
      <Search size={18} className="shrink-0" />
      <input
        type="search"
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className="min-w-0 flex-1 bg-transparent text-base text-(--chat-text) outline-none placeholder:text-(--chat-secondary)"
      />
      {!value && children}
    </div>
  );
}

function PanelNote({ children }: { children: React.ReactNode }) {
  return <div className="grid h-full place-items-center p-6 text-center text-(--chat-secondary)">{children}</div>;
}

const LOADING = (
  <PanelNote>
    <Loader2 className="animate-spin" role="img" aria-label="Yuklanmoqda" />
  </PanelNote>
);

function EmojiGrid({ emojis }: { emojis: { emoji: string; name?: string }[] }) {
  return (
    <div className="grid grid-cols-8">
      {emojis.map(({ emoji, name }) => (
        <button
          key={emoji}
          type="button"
          data-emoji={emoji}
          title={name}
          aria-label={name ?? emoji}
          className="grid aspect-square cursor-pointer place-items-center rounded-lg text-[28px]/none hover:bg-(--chat-secondary)/15 focus-visible:outline-2 focus-visible:outline-(--chat-accent)"
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}

function EmojiTab({ onEmoji }: { onEmoji: (emoji: string) => void }) {
  const [search, setSearch] = useState('');
  // Ochiq turgan oynada tugmalar joyidan siljimasin: yangi tartib keyingi ochilishda ko'rinadi
  const [recent] = useState(getRecentEmojis);
  const listRef = useRef<HTMLDivElement>(null);
  const found = search.trim() ? searchEmojis(search) : null;

  const handleClick = (event: React.MouseEvent) => {
    const emoji = (event.target as HTMLElement).closest<HTMLElement>('[data-emoji]')?.dataset.emoji;
    if (!emoji) return;
    rememberEmoji(emoji);
    onEmoji(emoji);
  };

  const sections = [{ id: 'recent', title: "Ko'p ishlatilgan", emojis: recent.map((emoji) => ({ emoji })) }, ...EMOJI_GROUPS];

  return (
    <>
      <SearchField value={search} onChange={setSearch} placeholder="Emoji qidirish">
        <div className="flex gap-0.5 max-sm:hidden">
          {[{ id: 'recent', title: "Ko'p ishlatilgan" }, ...EMOJI_GROUPS].map(({ id, title }) => {
            const Icon = GROUP_ICONS[id] ?? Clock;
            return (
              <button
                key={id}
                type="button"
                title={title}
                aria-label={title}
                className="grid size-6 cursor-pointer place-items-center rounded-full hover:text-(--chat-accent) focus-visible:outline-2 focus-visible:outline-(--chat-accent)"
                onClick={() => listRef.current?.querySelector(`[data-group="${id}"]`)?.scrollIntoView({ block: 'start' })}
              >
                <Icon size={18} />
              </button>
            );
          })}
        </div>
      </SearchField>
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto" onClick={handleClick}>
        {found ? (
          found.length > 0 ? <EmojiGrid emojis={found} /> : <PanelNote>Bunday emoji topilmadi</PanelNote>
        ) : (
          sections.map(({ id, title, emojis }) => (
            <section
              key={id}
              data-group={id}
              className="[content-visibility:auto]"
              style={{ containIntrinsicSize: `auto ${Math.ceil(emojis.length / 8) * 48 + 32}px` }}
            >
              <h3 className="px-1.5 py-1.5 text-sm font-medium text-(--chat-secondary)">{title}</h3>
              <EmojiGrid emojis={emojis} />
            </section>
          ))
        )}
      </div>
    </>
  );
}

function StickerButton({ url, file, onPick }: { url: string; file: CatalogFile; onPick: (file: TelegramFile) => void }) {
  const [isPlaying, setIsPlaying] = useState(false);
  const still = file.thumb || !isAnimatedSticker(file.mediaType);

  return (
    <button
      type="button"
      aria-label={`Stiker ${file.emoji ?? ''}`.trim()}
      onClick={() => onPick({ url, mediaType: file.mediaType })}
      onPointerEnter={() => setIsPlaying(isAnimatedSticker(file.mediaType))}
      onPointerLeave={() => setIsPlaying(false)}
      className="grid aspect-square cursor-pointer place-items-center rounded-lg p-1.5 hover:bg-(--chat-secondary)/15 focus-visible:outline-2 focus-visible:outline-(--chat-accent)"
    >
      {isPlaying ? (
        <AnimatedSticker src={previewUrl(url, { type: file.mediaType })} mediaType={file.mediaType} />
      ) : still ? (
        // eslint-disable-next-line @next/next/no-img-element -- mayda fayl, o'lchamini kichraytirib bo'lmaydi
        <img
          src={previewUrl(url, file.thumb ? { thumb: file.thumb } : { type: file.mediaType })}
          alt=""
          loading="lazy"
          className="size-full object-contain"
        />
      ) : (
        <span className="text-3xl">{file.emoji}</span>
      )}
    </button>
  );
}

function StickerGrid({ channelAccountId, files, onPick }: {
  channelAccountId: string;
  files: CatalogFile[];
  onPick: (file: TelegramFile) => void;
}) {
  return (
    <div className="grid grid-cols-5">
      {files.map((file) => (
        <StickerButton key={file.fileId} url={fileUrl(channelAccountId, file)} file={file} onPick={onPick} />
      ))}
    </div>
  );
}

/** To'plam ekranga yaqinlashganda yuklanadi: akkauntda ular o'nlab bo'lishi mumkin */
function StickerSetSection({ conversationId, channelAccountId, set, onPick }: {
  conversationId: string;
  channelAccountId: string;
  set: StickerSet;
  onPick: (file: TelegramFile) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const isNear = useInView(ref, { once: true, margin: '200px 0px' });
  const { data } = useSWR<{ stickers: CatalogFile[] }>(
    isNear ? listUrl(conversationId, { list: 'stickers', setId: set.id, accessHash: set.accessHash }) : null,
    fetchList,
    LIST_OPTIONS
  );

  return (
    <section ref={ref} data-set={set.id}>
      <h3 className="truncate px-1.5 py-1.5 text-sm font-medium text-(--chat-secondary)">{set.title}</h3>
      {data ? (
        <StickerGrid channelAccountId={channelAccountId} files={data.stickers} onPick={onPick} />
      ) : (
        <div className="grid grid-cols-5" aria-hidden>
          {Array.from({ length: set.count }, (_, index) => (
            <span key={index} className="m-2 aspect-square animate-pulse rounded-lg bg-(--chat-secondary)/15" />
          ))}
        </div>
      )}
    </section>
  );
}

function StickersTab({ conversationId, onPick }: { conversationId: string; onPick: (file: TelegramFile) => void }) {
  const [search, setSearch] = useState('');
  const { data, error } = useSWR<StickersAnswer, Error>(listUrl(conversationId, { list: 'stickers' }), fetchList, LIST_OPTIONS);

  if (error) return <PanelNote>{error.message}</PanelNote>;
  if (!data) return LOADING;

  const query = search.trim().toLowerCase();
  const sets = data.sets.filter(({ title }) => title.toLowerCase().includes(query));
  const own = query
    ? []
    : [
        { title: 'Sevimlilar', files: data.favorites },
        { title: "So'nggi ishlatilganlar", files: data.recent },
      ].filter(({ files }) => files.length > 0);

  return (
    <>
      <SearchField value={search} onChange={setSearch} placeholder="Stiker to'plamini qidirish" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        {own.map(({ title, files }) => (
          <section key={title}>
            <h3 className="px-1.5 py-1.5 text-sm font-medium text-(--chat-secondary)">{title}</h3>
            <StickerGrid channelAccountId={data.channelAccountId} files={files} onPick={onPick} />
          </section>
        ))}
        {sets.map((set) => (
          <StickerSetSection
            key={set.id}
            conversationId={conversationId}
            channelAccountId={data.channelAccountId}
            set={set}
            onPick={onPick}
          />
        ))}
        {own.length === 0 && sets.length === 0 && (
          <PanelNote>{query ? "Bunday to'plam topilmadi" : "Bu Telegram akkauntida stiker to'plami yo'q"}</PanelNote>
        )}
      </div>
    </>
  );
}

function GifButton({ url, file, onPick }: { url: string; file: CatalogFile; onPick: (file: TelegramFile) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const isVisible = useInView(ref);
  const [isPlaying, setIsPlaying] = useState(false);

  return (
    <button
      ref={ref}
      type="button"
      aria-label="GIF yuborish"
      onClick={() => onPick({ url, mediaType: file.mediaType })}
      className="relative aspect-square cursor-pointer overflow-hidden bg-(--chat-secondary)/15 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--chat-accent)"
    >
      {file.thumb && (
        // eslint-disable-next-line @next/next/no-img-element -- mayda fayl, o'lchamini kichraytirib bo'lmaydi
        <img
          src={previewUrl(url, { thumb: file.thumb })}
          alt=""
          loading="lazy"
          className={cn('absolute inset-0 size-full object-cover', !isPlaying && 'blur-[2px]')}
        />
      )}
      {isVisible && (
        <video
          src={previewUrl(url, { type: file.mediaType })}
          autoPlay
          loop
          muted
          playsInline
          onPlaying={() => setIsPlaying(true)}
          className="absolute inset-0 size-full object-cover"
        />
      )}
    </button>
  );
}

function GifsTab({ conversationId, onPick }: { conversationId: string; onPick: (file: TelegramFile) => void }) {
  const [search, setSearch] = useState('');
  const query = useDebounce(search.trim(), 400);
  const { data, error, size, setSize, isValidating } = useSWRInfinite<GifsAnswer, Error>(
    (index, previous) =>
      previous && !previous.nextOffset
        ? null
        : listUrl(conversationId, { list: 'gifs', q: query, offset: index > 0 ? (previous?.nextOffset ?? '') : '' }),
    fetchList,
    { ...LIST_OPTIONS, revalidateFirstPage: false }
  );
  const gifs = new Map(
    data?.flatMap((page) => page.gifs.map((file) => [file.fileId, { file, url: fileUrl(page.channelAccountId, file) }] as const))
  );

  // Ro'yxat oxiriga yaqinlashganda keyingi qismi so'raladi
  const handleScroll = ({ currentTarget: list }: React.UIEvent) => {
    const isNearEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 400;
    if (isNearEnd && !isValidating && data?.at(-1)?.nextOffset) void setSize(size + 1);
  };

  return (
    <>
      <SearchField value={search} onChange={setSearch} placeholder="GIF qidirish" />
      <div className="min-h-0 flex-1 overflow-y-auto" onScroll={handleScroll}>
        {gifs.size > 0 ? (
          <div className="grid grid-cols-3 gap-0.5">
            {[...gifs.values()].map(({ file, url }) => (
              <GifButton key={file.fileId} url={url} file={file} onPick={onPick} />
            ))}
          </div>
        ) : error ? (
          <PanelNote>{error.message}</PanelNote>
        ) : data ? (
          <PanelNote>Hech narsa topilmadi</PanelNote>
        ) : (
          LOADING
        )}
      </div>
    </>
  );
}

interface EmojiPanelProps {
  conversationId: string;
  onEmoji: (emoji: string) => void;
  onBackspace: () => void;
  /** Berilmasa, faqat emoji: boshqa kanallarda stiker va GIF yuborib bo'lmaydi */
  onFile?: (file: TelegramFile) => void;
}

/** Emoji, stiker va GIF tanlash oynasi: ko'rinishi Telegram'dagidek */
export default function EmojiPanel({ conversationId, onEmoji, onBackspace, onFile }: EmojiPanelProps) {
  const [tab, setTab] = useState<Tab>('emoji');
  const tabs = [
    { id: 'emoji', label: 'Emoji', icon: <Smile size={22} /> },
    { id: 'stickers', label: 'Stikerlar', icon: <StickerIcon size={22} /> },
    { id: 'gifs', label: "GIF'lar", icon: <span className="text-sm font-bold">GIF</span> },
  ].slice(0, onFile ? 3 : 1) as { id: Tab; label: string; icon: React.ReactNode }[];

  return (
    <div className="flex h-[min(420px,60dvh)] flex-col gap-1.5 p-2">
      {tab === 'emoji' && <EmojiTab onEmoji={onEmoji} />}
      {onFile && tab === 'stickers' && <StickersTab conversationId={conversationId} onPick={onFile} />}
      {onFile && tab === 'gifs' && <GifsTab conversationId={conversationId} onPick={onFile} />}

      <div className="relative flex shrink-0 justify-center gap-2 pt-0.5" role="tablist" aria-label="Tanlash oynasi">
        {tabs.map(({ id, label, icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-label={label}
            title={label}
            onClick={() => setTab(id)}
            className={cn(
              'grid h-8 w-11 cursor-pointer place-items-center rounded-full text-(--chat-secondary) hover:bg-(--chat-secondary)/15 focus-visible:outline-2 focus-visible:outline-(--chat-accent)',
              tab === id && 'bg-(--chat-secondary)/20 text-(--chat-text)'
            )}
          >
            {icon}
          </button>
        ))}
        {tab === 'emoji' && (
          <button
            type="button"
            aria-label="Oxirgi belgini o'chirish"
            title="Oxirgi belgini o'chirish"
            onClick={onBackspace}
            className="absolute right-0 grid size-8 cursor-pointer place-items-center rounded-full text-(--chat-secondary) hover:bg-(--chat-secondary)/15 focus-visible:outline-2 focus-visible:outline-(--chat-accent)"
          >
            <Delete size={20} />
          </button>
        )}
      </div>
    </div>
  );
}
