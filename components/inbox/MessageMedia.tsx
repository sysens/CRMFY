'use client';

import React, { useReducer, useState } from 'react';
import Image from 'next/image';
import { ImageOff, Loader2, Play, RotateCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { siteFileUrl } from '@/lib/client/file-url';
import { layoutAlbum, layoutPhoto, type MediaSize } from './media-layout';
import { formatMediaTime } from './shared';
import { AnimatedSticker, isAnimatedSticker } from './TelegramSticker';

export interface MediaItem {
  id: string;
  kind: 'image' | 'video';
  /** Tovushsiz, o'zi aylanib turadigan video */
  isGif?: boolean;
  mediaType?: string | null;
  /** null – fayl hali yuborilmoqda yoki mavjud emas */
  src: string | null;
  isPending: boolean;
}

const UNKNOWN_SIZE: MediaSize = { width: 400, height: 400 };

// Xabarda rasm o'lchami saqlanmaydi, u fayl yuklangach bilinadi. Suhbat qayta ochilganda pufaklar sakramasligi uchun eslab qolinadi.
const knownSizes = new Map<string, MediaSize>();

function measureImage(image: HTMLImageElement, onMeasured: (size: MediaSize) => void) {
  const report = ({ naturalWidth: width, naturalHeight: height }: HTMLImageElement) =>
    onMeasured(width && height ? { width, height } : UNKNOWN_SIZE);
  if (!image.srcset) return report(image);
  // `srcset`li rasmning o'lchamini brauzer kichraytirib va yaxlitlab beradi: kesh ichidagi o'sha faylning o'zi o'lchanadi
  const file = document.createElement('img');
  file.onload = () => report(file);
  file.src = image.currentSrc;
}

/** Media ustidagi vaqt va davomiylik belgisi */
export function MediaBadge({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        'pointer-events-none absolute z-10 flex h-[18px] items-center gap-1 rounded-xl bg-black/35 px-[5px] text-xs/3 text-white [&_button]:pointer-events-auto [&_svg]:text-white',
        className
      )}
    >
      {children}
    </span>
  );
}

interface TileProps {
  item: MediaItem;
  /** `blur` – quti rasmdan keng: rasm butun ko'rinadi, chetlarini o'zining xiralashgan nusxasi to'ldiradi */
  fit?: 'cover' | 'contain' | 'blur';
  /** Rasmlar jadvalidagi kichik katak: video ustida faqat davomiyligi turadi */
  isThumbnail?: boolean;
  onSize?: (size: MediaSize) => void;
  onOpen: () => void;
}

export function MediaTile({ item, fit = 'cover', isThumbnail, onSize, onOpen }: TileProps) {
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [duration, setDuration] = useState(0);
  const isAnimated = isAnimatedSticker(item.mediaType);
  const roundIcon = 'grid size-[54px] max-h-[80%] place-items-center rounded-full bg-black/35 text-white';

  if (!item.src) {
    return (
      <div className="grid size-full place-items-center bg-black/15 dark:bg-white/10">
        <span className={roundIcon}>
          {item.isPending ? (
            <Loader2 className="animate-spin" role="img" aria-label="Yuborilmoqda" />
          ) : (
            <ImageOff role="img" aria-label="Fayl mavjud emas" />
          )}
        </span>
      </div>
    );
  }

  if (hasFailed) {
    return (
      <button
        type="button"
        aria-label="Mediani qayta yuklash"
        title="Mediani qayta yuklash"
        className="grid size-full cursor-pointer place-items-center bg-black/15 dark:bg-white/10"
        onClick={() => {
          setHasFailed(false);
          setAttempt((value) => value + 1);
        }}
      >
        <span className={roundIcon}>
          <RotateCw />
        </span>
      </button>
    );
  }

  const src = attempt ? `${item.src}${item.src.includes('?') ? '&' : '?'}retry=${attempt}` : item.src;
  if (isAnimated) {
    return <AnimatedSticker src={siteFileUrl(src)} mediaType={item.mediaType!} onError={() => setHasFailed(true)} />;
  }

  const handleLoaded = (size: MediaSize) => {
    setIsLoaded(true);
    onSize?.(size);
  };
  const handleError = () => {
    setHasFailed(true);
    onSize?.(UNKNOWN_SIZE);
  };
  const fitClass = fit === 'cover' ? 'object-cover' : 'object-contain';
  const imageProps = {
    src,
    fill: true,
    // Katak kvadrat: yotiq rasm balandligi bo'yicha kattalashadi, 120px'lik nusxasi xira ko'rinadi
    sizes: isThumbnail ? '240px' : '420px',
    unoptimized: /^(\/api\/media\/|data:|blob:)/.test(src),
  };

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={item.kind === 'video' ? 'Videoni ochish' : 'Rasmni ochish'}
      className={cn(
        'relative block size-full cursor-pointer overflow-hidden outline-none focus-visible:after:absolute focus-visible:after:inset-0 focus-visible:after:border-2 focus-visible:after:border-(--chat-accent)',
        !isLoaded && 'animate-pulse bg-black/15 dark:bg-white/10'
      )}
    >
      {item.kind === 'video' ? (
        <>
          <video
            // Safari birinchi kadrni faqat vaqt ko'rsatilganda chizadi
            src={`${siteFileUrl(src)}#t=0.001`}
            preload="metadata"
            autoPlay={item.isGif}
            loop={item.isGif}
            muted
            playsInline
            className={cn('size-full', fitClass)}
            onLoadedMetadata={({ currentTarget: video }) => {
              setDuration(video.duration);
              handleLoaded(video.videoWidth ? { width: video.videoWidth, height: video.videoHeight } : UNKNOWN_SIZE);
            }}
            onError={handleError}
          />
          {item.isGif && <MediaBadge className="left-0.5 top-0.5">GIF</MediaBadge>}
          {!item.isGif && !isThumbnail && (
            <span className={cn(roundIcon, 'absolute inset-0 m-auto')}>
              <Play fill="currentColor" className="ml-0.5" />
            </span>
          )}
          {duration > 0 && !item.isGif && <MediaBadge className="left-0.5 top-0.5">{formatMediaTime(duration)}</MediaBadge>}
        </>
      ) : (
        <>
          {fit === 'blur' && <Image {...imageProps} alt="" aria-hidden className="scale-150 object-cover blur-lg" />}
          <Image
            {...imageProps}
            alt="Media"
            loading="lazy"
            className={cn(fitClass, 'transition-opacity duration-200', !isLoaded && 'opacity-0')}
            onLoad={({ currentTarget }) => measureImage(currentTarget, handleLoaded)}
            onError={handleError}
          />
        </>
      )}
    </button>
  );
}

/** Pufaksiz stiker */
export function Sticker({ item, onOpen }: { item: MediaItem; onOpen: () => void }) {
  return (
    <div className="size-50 max-w-full overflow-hidden rounded-xl">
      <MediaTile key={item.src} item={item} fit="contain" onOpen={onOpen} />
    </div>
  );
}

interface MessageMediaProps {
  items: MediaItem[];
  hasCaption: boolean;
  onOpen: (item: MediaItem) => void;
  /** Izohsiz mediada vaqt rasm ustida turadi */
  children?: React.ReactNode;
}

/** Bitta rasm yoki video, yoki ulardan albom. O'lchamlari Telegram'dagidek. */
export function MessageMedia({ items, hasCaption, onOpen, children }: MessageMediaProps) {
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  const isMeasured = items.every(({ id, src, isPending }) => knownSizes.has(id) || (!src && !isPending));
  // Albom har bir rasmdan keyin emas, hammasi o'lchangach bir marta joylashadi
  const sizes = items.map(({ id }) => (isMeasured && knownSizes.get(id)) || UNKNOWN_SIZE);
  const photo = items.length === 1 ? layoutPhoto(sizes[0], hasCaption) : null;
  const { width, height, tiles } = photo ?? layoutAlbum(sizes);
  const percent = (part: number, whole: number) => `${(part / whole) * 100}%`;

  const handleSize = (id: string, size: MediaSize) => {
    const known = knownSizes.get(id);
    if (known && known !== UNKNOWN_SIZE) return;
    knownSizes.set(id, size);
    refresh();
  };

  return (
    <div
      className="relative max-w-full overflow-hidden rounded-[inherit] after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:border after:border-(--bubble)"
      style={{ width, aspectRatio: `${width} / ${height}` }}
    >
      {items.map((item, index) => (
        <div
          key={`${item.id}:${item.src}`}
          className="absolute"
          style={{
            left: percent(tiles[index].x, width),
            top: percent(tiles[index].y, height),
            width: percent(tiles[index].width, width),
            height: percent(tiles[index].height, height),
          }}
        >
          <MediaTile
            item={item}
            fit={photo?.isFit === false ? 'blur' : 'cover'}
            onSize={(size) => handleSize(item.id, size)}
            onOpen={() => onOpen(item)}
          />
        </div>
      ))}
      {children}
    </div>
  );
}
