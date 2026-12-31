'use client';

import React, { useState } from 'react';
import dynamic from 'next/dynamic';
import useSWRInfinite from 'swr/infinite';
import { Loader2 } from 'lucide-react';
import { NOT_PHOTO_OR_VIDEO } from '@/lib/shared/chat-media';
import type { Message, MessagesResponse } from '@/lib/types/inbox';
import { MediaTile, type MediaItem } from './MessageMedia';
import { getMediaUrl } from './shared';

const MediaLightbox = dynamic(() => import('./MediaLightbox'), { ssr: false });

async function fetchMedia(url: string): Promise<MessagesResponse> {
  const res = await fetch(url, { credentials: 'include', cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to fetch media');
  return res.json();
}

function toMediaItem({ id, mediaUrl, mediaType }: Message): MediaItem[] {
  const src = getMediaUrl(mediaUrl);
  if (!src || !mediaType || NOT_PHOTO_OR_VIDEO.includes(mediaType) || !/^(image|video)/.test(mediaType)) return [];
  return [{ id, src, mediaType, kind: mediaType.startsWith('video') ? 'video' : 'image', isPending: false }];
}

interface SharedMediaProps {
  conversationId: string;
  /** Ochiq chatdagi xabarlar: yangi kelgan rasm jadvalda darhol ko'rinadi */
  messages: Message[];
}

/** Suhbatdagi barcha rasm va videolar, yangisidan eskisiga */
export function SharedMedia({ conversationId, messages }: SharedMediaProps) {
  const [openedId, setOpenedId] = useState<string | null>(null);
  const { data, error, size, setSize, isValidating, mutate } = useSWRInfinite<MessagesResponse>(
    (_index: number, previous: MessagesResponse | null) => {
      if (previous && !previous.nextCursor) return null;
      const cursor = previous ? `&cursor=${encodeURIComponent(previous.nextCursor!)}` : '';
      return `/api/inbox/conversations/${conversationId}/messages?media&limit=30${cursor}`;
    },
    fetchMedia,
    { revalidateOnFocus: false }
  );

  // Server sahifani eskisidan yangisiga qaytaradi
  const newestFirst = [messages, ...(data ?? []).map((page) => page.messages)].flatMap((page) => page.toReversed());
  const items = [...new Map(newestFirst.flatMap(toMediaItem).map((item) => [item.id, item])).values()];
  const hasMore = Boolean(data?.at(-1)?.nextCursor);
  const isLoadingMore = isValidating && size > (data?.length ?? 0);

  if (items.length === 0 && !error) return null;

  return (
    <section aria-label="Rasm va videolar" className="grow overflow-hidden rounded-t-3xl bg-(--chat-panel)">
      <div className="grid grid-cols-3 gap-px">
        {items.map((item) => (
          <div key={item.id} className="aspect-square">
            <MediaTile key={item.src} item={item} isThumbnail onOpen={() => setOpenedId(item.id)} />
          </div>
        ))}
      </div>
      {(hasMore || error) && (
        <button
          type="button"
          disabled={isLoadingMore}
          onClick={() => void (error ? mutate() : setSize(size + 1))}
          className="flex h-12 w-full cursor-pointer items-center justify-center gap-2 text-sm font-medium text-(--chat-link) hover:bg-(--chat-secondary)/8 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--chat-accent) disabled:cursor-default"
        >
          {isLoadingMore && <Loader2 className="size-4 animate-spin" />}
          {error ? 'Rasmlar yuklanmadi. Qayta urinish' : "Yana ko'rsatish"}
        </button>
      )}
      {openedId && (
        <MediaLightbox
          items={items}
          index={items.findIndex(({ id }) => id === openedId)}
          onClose={() => setOpenedId(null)}
        />
      )}
    </section>
  );
}
