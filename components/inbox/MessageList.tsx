'use client';

import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import type { Conversation, Message } from '@/lib/types/inbox';
import { Button } from '@/components/ui/button';
import { formatUzDate } from '@/lib/shared/uz-date';
import { cn } from '@/lib/utils';
import { MessageBubble } from './MessageBubble';
import { parseMessageDate } from './shared';

const NEAR_BOTTOM_PX = 120;
/** Bir tomonning shu vaqt ichida ketma-ket yozgan xabarlari bitta guruh bo'lib turadi */
const GROUP_GAP_MS = 120_000;
const SERVICE_PILL =
  'rounded-[14px] bg-(--chat-service) px-2.5 py-[4.5px] text-[15px]/[19px] font-medium text-white';

/** "Bugun", "Kecha", "22-dekabr", boshqa yilda "22-dekabr, 2025" — xabar vaqti kabi lokal vaqtda */
function getDayLabel(date: Date): string {
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return 'Bugun';
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Kecha';
  return formatUzDate(date, { month: 'long', year: date.getFullYear() !== now.getFullYear() });
}

function isSameGroup(first: Message, second: Message): boolean {
  const [firstDate, secondDate] = [first, second].map(({ createdAt }) => parseMessageDate(createdAt));
  return (
    first.direction === second.direction &&
    secondDate.getTime() - firstDate.getTime() < GROUP_GAP_MS &&
    firstDate.toDateString() === secondDate.toDateString()
  );
}

interface MessageListProps {
  conversation?: Conversation;
  messages: Message[];
  loading: boolean;
  failed?: boolean;
  onRetry?: () => void;
  hasMoreMessages: boolean;
  loadingOlderMessages: boolean;
  onLoadOlderMessages: () => void;
  onResend?: (messageIds: string[]) => void;
  onEdit?: (messageId: string, text: string) => Promise<boolean>;
}

/** Telegram albomdagi fayllarga bir xil vaqt beradi: tartibini xabar raqami bildiradi (raqamsiz kanallarda o'zgarmaydi) */
const byMessageNumber = (a: Message, b: Message) =>
  Number(a.externalMessageId ?? NaN) - Number(b.externalMessageId ?? NaN) || 0;

export function MessageList({
  conversation,
  messages,
  loading,
  failed,
  onRetry,
  hasMoreMessages,
  loadingOlderMessages,
  onLoadOlderMessages,
  onResend,
  onEdit,
}: MessageListProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const isAtBottomRef = useRef(true);
  const isListShown = !loading && messages.length > 0;
  const previousStateRef = useRef<{ firstId: string | null; lastId: string | null; scrollHeight: number }>({
    firstId: null,
    lastId: null,
    scrollHeight: 0,
  });

  useLayoutEffect(() => {
    const scroller = listRef.current?.closest('[data-message-scroll]');
    const previous = previousStateRef.current;
    const firstMessage = loading ? undefined : messages[0];
    const lastMessage = loading ? undefined : messages[messages.length - 1];

    if (lastMessage && lastMessage.id !== previous.lastId) {
      const isSameChat = messages.some((message) => message.id === previous.lastId);
      // Yuqorida eski xabarlarni o'qiyotgan xodimni mijozning yangi xabari pastga tortib ketmasin.
      if (scroller && (!isSameChat || lastMessage.direction === 'out' || isAtBottomRef.current)) {
        isAtBottomRef.current = true;
        scroller.scrollTop = scroller.scrollHeight;
      }
    } else if (scroller && firstMessage && firstMessage.id !== previous.firstId) {
      // Eski xabarlar tepaga qo'shildi: xodim o'qib turgan xabar joyida qolsin
      scroller.scrollTop += scroller.scrollHeight - previous.scrollHeight;
    }

    previousStateRef.current = {
      firstId: firstMessage?.id ?? null,
      lastId: lastMessage?.id ?? null,
      scrollHeight: scroller?.scrollHeight ?? 0,
    };
    // loadingOlderMessages: balandlik tugma bosilgan paytda qayta o'lchanadi
  }, [loading, loadingOlderMessages, messages]);

  // Rasm yuklanganda yoki yozish maydoni kattalashganda oxirgi xabar ko'rinib tursin
  useEffect(() => {
    const scroller = listRef.current?.closest('[data-message-scroll]');
    if (!scroller) return;
    let height = scroller.scrollHeight;
    const handleScroll = () => {
      // Suhbat torayganda ro'yxatni brauzerning o'zi suradi: bu xodimning aylantirishi emas
      if (scroller.scrollHeight !== height) {
        height = scroller.scrollHeight;
        return;
      }
      isAtBottomRef.current = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < NEAR_BOTTOM_PX;
    };
    const observer = new ResizeObserver(() => {
      // Ochilgan tahrirlash oynasini sarlavha ostiga surib yubormasin
      const isEditing = listRef.current?.querySelector('textarea');
      if (isAtBottomRef.current && !isEditing) scroller.scrollTop = scroller.scrollHeight;
    });
    for (const element of [scroller, ...scroller.children]) observer.observe(element);
    scroller.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      observer.disconnect();
      scroller.removeEventListener('scroll', handleScroll);
    };
  }, [isListShown]);

  const groupedMessages = React.useMemo(() => {
    const result: (Message & { items?: Message[] })[] = [];
    const groupMap = new Map<string, (Message & { items?: Message[] })>();

    messages.forEach((msg) => {
      if (msg.mediaGroupId) {
        const existing = groupMap.get(msg.mediaGroupId);
        if (existing) {
          existing.items!.push(msg);
        } else {
          const newMsg = { ...msg, items: [msg] };
          groupMap.set(msg.mediaGroupId, newMsg);
          result.push(newMsg);
        }
      } else {
        result.push(msg);
      }
    });
    for (const { items } of groupMap.values()) items!.sort(byMessageNumber);

    return result;
  }, [messages]);

  if (loading) {
    return (
      <div role="status" aria-label="Xabarlar yuklanmoqda" className="m-auto grid size-14 place-items-center rounded-full bg-(--chat-service) text-white">
        <Loader2 className="animate-spin" size={28} />
      </div>
    );
  }

  if (messages.length === 0 && failed) {
    return (
      <div role="alert" className="m-auto flex flex-col items-center gap-3 rounded-2xl bg-(--chat-panel) p-6 text-(--chat-text)">
        <span>Xabarlarni yuklab bo&apos;lmadi</span>
        <Button variant="outline" size="sm" onClick={onRetry}>
          Qayta urinish
        </Button>
      </div>
    );
  }

  if (messages.length === 0) {
    return (
      <span className={cn(SERVICE_PILL, 'm-auto')}>Hali xabar yo&apos;q</span>
    );
  }

  return (
    <div ref={listRef} className="mt-auto pt-3">
      {hasMoreMessages ? (
        <button
          type="button"
          onClick={onLoadOlderMessages}
          disabled={loadingOlderMessages}
          className={cn(SERVICE_PILL, 'mx-auto mb-2 flex cursor-pointer items-center gap-2 focus-visible:outline-2 focus-visible:outline-white disabled:cursor-default')}
        >
          {loadingOlderMessages ? <Loader2 className="size-4 animate-spin" /> : null}
          Eski xabarlarni yuklash
        </button>
      ) : null}
      {groupedMessages.map((msg, index) => {
        const date = parseMessageDate(msg.createdAt);
        const previous = groupedMessages[index - 1];
        const next = groupedMessages[index + 1];
        const startsDay =
          !previous || parseMessageDate(previous.createdAt).toDateString() !== date.toDateString();
        return (
          <React.Fragment key={msg.id}>
            {startsDay ? (
              <div className="my-2 flex justify-center">
                <span className={SERVICE_PILL}>{getDayLabel(date)}</span>
              </div>
            ) : null}
            <MessageBubble
              message={msg}
              conversation={conversation}
              startsGroup={!previous || !isSameGroup(previous, msg)}
              endsGroup={!next || !isSameGroup(msg, next)}
              onResend={onResend}
              onEdit={onEdit}
            />
          </React.Fragment>
        );
      })}
    </div>
  );
}
