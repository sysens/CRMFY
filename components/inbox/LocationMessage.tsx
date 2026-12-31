'use client';

import React, { useEffect, useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { uz } from 'date-fns/locale';
import { MapPin } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import type { Conversation } from '@/lib/types/inbox';
import { cn } from '@/lib/utils';
import { getMapTiles, type MapPoint, type MessageLocation } from './location';
import { MediaBadge } from './MessageMedia';
import { getAvatarColor, getConversationAvatarUrl, getConversationDisplayName } from './shared';

const MAP_WIDTH = 360;
const MAP_HEIGHT = 200;

function MapPicture({ point, href, pin }: { point: MapPoint; href: string; pin: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Joylashuvni xaritada ochish"
      title="Xaritada ochish"
      className="relative block overflow-hidden bg-[#e8e6e0] outline-none focus-visible:after:absolute focus-visible:after:inset-0 focus-visible:after:border-2 focus-visible:after:border-(--chat-accent)"
      style={{ width: MAP_WIDTH, maxWidth: '100%', height: MAP_HEIGHT }}
    >
      {getMapTiles(point, MAP_WIDTH, MAP_HEIGHT).map(({ url, x, y }) => (
        // eslint-disable-next-line @next/next/no-img-element -- tayyor kichik plitka, o'lchami o'zgarmaydi
        <img
          key={url}
          src={url}
          alt=""
          width={256}
          height={256}
          loading="lazy"
          draggable={false}
          className="absolute max-w-none"
          style={{ left: `calc(50% + ${x}px)`, top: `calc(50% + ${y}px)` }}
        />
      ))}
      {/* Nishonning uchi rasmning o'rtasini ko'rsatadi */}
      <span className="absolute bottom-1/2 left-1/2 -translate-x-1/2 drop-shadow-md">{pin}</span>
      <span className="absolute bottom-0 left-0 bg-white/70 px-1 text-[10px]/3.5 text-black">© OpenStreetMap</span>
    </a>
  );
}

const RED_PIN = <MapPin size={44} strokeWidth={1.5} className="fill-red-600 text-white" />;

function AvatarPin({ conversation }: { conversation: Conversation }) {
  const name = getConversationDisplayName(conversation);
  return (
    <span className="flex flex-col items-center">
      <Avatar className="size-12 border-3 border-white">
        <AvatarImage src={getConversationAvatarUrl(conversation)} alt={name} className="object-cover" referrerPolicy="no-referrer" />
        <AvatarFallback className={getAvatarColor(conversation.id)}>{name.substring(0, 2).toUpperCase()}</AvatarFallback>
      </Avatar>
      <span className="-mt-1 size-2.5 rotate-45 bg-white" />
    </span>
  );
}

const CLOCK_STEP_MS = 15_000;

/** Hozirgi vaqt; `endsAt` o'tgach soat to'xtaydi */
function useNow(endsAt: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  const isRunning = endsAt === null || endsAt > now;
  useEffect(() => {
    if (!isRunning) return;
    const timer = window.setInterval(() => setNow(Date.now()), CLOCK_STEP_MS);
    return () => window.clearInterval(timer);
  }, [isRunning]);
  return now;
}

/** Qolgan vaqt: bir soatgacha daqiqasi, undan ko'pi "7:45" */
function formatTimeLeft(ms: number): string {
  const minutes = Math.ceil(ms / 60_000);
  return minutes <= 60 ? String(minutes) : `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}

function LiveDetails({ live, sentAt, meta }: { live: NonNullable<MessageLocation['live']>; sentAt: number; meta: React.ReactNode }) {
  const { endsAt, movedAt } = live;
  const now = useNow(endsAt);
  const timeLeft = endsAt === null ? Infinity : endsAt - now;
  const isActive = timeLeft > 0;
  const updated = now - movedAt < 60_000 ? 'hozirgina' : formatDistanceToNow(movedAt, { addSuffix: true, locale: uz });

  return (
    <div className="flex items-center gap-3 px-2 pt-1.5 pb-[5px]">
      <div className="min-w-0 flex-1">
        <p className="font-medium">Jonli joylashuv</p>
        <p className="flex items-end gap-2 text-sm/[18px] text-(--bubble-meta)">
          <span className="min-w-0 flex-1 truncate">{isActive ? `${updated} yangilandi` : 'tugagan'}</span>
          <span className="flex shrink-0 items-center gap-1 text-xs/3">{meta}</span>
        </p>
      </div>
      {isActive && endsAt !== null && (
        <span
          role="timer"
          aria-label={`Tugashiga ${formatTimeLeft(timeLeft)}`}
          className="relative grid size-9 shrink-0 place-items-center text-xs font-medium text-(--bubble-accent)"
        >
          <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90" aria-hidden>
            <circle
              cx="18"
              cy="18"
              r="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              pathLength="1"
              strokeDasharray={`${Math.min(1, timeLeft / Math.max(1, endsAt - sentAt))} 1`}
            />
          </svg>
          <span className={cn(timeLeft > 3_600_000 && 'text-[10px]')}>{formatTimeLeft(timeLeft)}</span>
        </span>
      )}
    </div>
  );
}

interface LocationMessageProps {
  location: MessageLocation;
  /** Xabar yuborilgan vaqt, millisekundda */
  sentAt: number;
  /** Jonli joylashuvda nishon o'rnida mijozning rasmi turadi */
  conversation?: Conversation;
  /** Vaqt va holat; matni bor xabarda berilmaydi, u matn yonida turadi */
  meta: React.ReactNode;
}

export function LocationMessage({ location, sentAt, conversation, meta }: LocationMessageProps) {
  const { point, href, live } = location;

  if (!point) {
    return (
      <div className="p-1">
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="flex h-12 min-w-50 items-center justify-center gap-2.5 rounded-xl bg-(--bubble-accent) px-5 font-medium text-[var(--bubble-on-accent,var(--bubble))] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--bubble-accent)"
        >
          <MapPin size={20} />
          Xaritada ko&apos;rish
        </a>
        {meta && <div className="flex items-center justify-end gap-1 px-1 pt-1.5 pb-0.5 text-xs/3 text-(--bubble-meta)">{meta}</div>}
      </div>
    );
  }

  return (
    <>
      <div className={cn('relative overflow-hidden rounded-[inherit] border border-(--bubble)', (live || !meta) && 'rounded-b-none')}>
        <MapPicture point={point} href={href} pin={live && conversation ? <AvatarPin conversation={conversation} /> : RED_PIN} />
        {meta && !live && <MediaBadge className="right-0.5 bottom-0.5">{meta}</MediaBadge>}
      </div>
      {live && <LiveDetails live={live} sentAt={sentAt} meta={meta} />}
    </>
  );
}
