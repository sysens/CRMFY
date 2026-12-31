'use client';

import React, { useRef, useLayoutEffect } from 'react';
import { Loader2, MessageCircle } from 'lucide-react';
import type { Message } from '@/lib/types/inbox';
import { Button } from '@/components/ui/button';
import { formatUzDate } from '@/lib/shared/uz-date';
import { MessageBubble, parseMessageDate } from './MessageBubble';

const NEAR_BOTTOM_PX = 120;

/** "Bugun", "Kecha", "22-dekabr", boshqa yilda "22-dekabr, 2025" — xabar vaqti kabi lokal vaqtda */
function getDayLabel(date: Date): string {
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return 'Bugun';
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Kecha';
  return formatUzDate(date, { month: 'long', year: date.getFullYear() !== now.getFullYear() });
}

interface MessageListProps {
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

export function MessageList({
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
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const previousStateRef = useRef<{ firstId: string | null; lastId: string | null; scrollHeight: number }>({
    firstId: null,
    lastId: null,
    scrollHeight: 0,
  });

  useLayoutEffect(() => {
    const scroller = messagesEndRef.current?.closest('[data-message-scroll]');
    const previous = previousStateRef.current;
    const firstMessage = loading ? undefined : messages[0];
    const lastMessage = loading ? undefined : messages[messages.length - 1];

    if (lastMessage && lastMessage.id !== previous.lastId) {
      const isSameChat = messages.some((message) => message.id === previous.lastId);
      const wasNearBottom =
        !scroller ||
        previous.scrollHeight - scroller.scrollTop - scroller.clientHeight < NEAR_BOTTOM_PX;
      // Yuqorida eski xabarlarni o'qiyotgan xodimni mijozning yangi xabari pastga tortib ketmasin.
      if (!isSameChat || lastMessage.direction === 'out' || wasNearBottom) {
        messagesEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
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

    return result;
  }, [messages]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Loader2 className="animate-spin text-neutral-500/20 dark:text-neutral-400/20" size={40} />
      </div>
    );
  }

  if (messages.length === 0 && failed) {
    return (
      <div role="alert" className="flex h-full flex-col items-center justify-center gap-3 text-sm text-neutral-500 dark:text-neutral-400">
        <span>Xabarlarni yuklab bo&apos;lmadi</span>
        <Button variant="outline" size="sm" onClick={onRetry}>
          Qayta urinish
        </Button>
      </div>
    );
  }

  if (messages.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-neutral-500 dark:text-neutral-400 opacity-30">
        <div className="w-24 h-24 bg-neutral-200 dark:bg-neutral-800 rounded-full flex items-center justify-center mb-4">
          <MessageCircle size={48} />
        </div>
        <span className="text-xl font-black tracking-tight">Yangi suhbat</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col py-4">
      {hasMoreMessages ? (
        <div className="mb-4 flex justify-center">
          <Button
            variant="outline"
            size="sm"
            onClick={onLoadOlderMessages}
            disabled={loadingOlderMessages}
            className="h-8 rounded-md px-3 text-xs"
          >
            {loadingOlderMessages ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Eski xabarlarni yuklash
          </Button>
        </div>
      ) : null}
      {groupedMessages.map((msg, index) => {
        const date = parseMessageDate(msg.createdAt);
        const previous = groupedMessages[index - 1];
        const startsDay =
          !previous || parseMessageDate(previous.createdAt).toDateString() !== date.toDateString();
        return (
          <React.Fragment key={msg.id}>
            {startsDay ? (
              <div className="my-2 flex justify-center">
                <span className="rounded-full bg-neutral-50/90 px-3 py-1 text-xs font-medium text-neutral-600 shadow-sm dark:bg-neutral-950/90 dark:text-neutral-300">
                  {getDayLabel(date)}
                </span>
              </div>
            ) : null}
            <MessageBubble message={msg} onResend={onResend} onEdit={onEdit} />
          </React.Fragment>
        );
      })}
      <div ref={messagesEndRef} className="h-4" />
    </div>
  );
}
