'use client';

import React, { useRef, useLayoutEffect } from 'react';
import { Loader2, MessageCircle } from 'lucide-react';
import type { Message } from '@/lib/types/inbox';
import { Button } from '@/components/ui/button';
import { MessageBubble } from './MessageBubble';

interface MessageListProps {
  messages: Message[];
  loading: boolean;
  hasMoreMessages: boolean;
  loadingOlderMessages: boolean;
  onLoadOlderMessages: () => void;
}

export function MessageList({
  messages,
  loading,
  hasMoreMessages,
  loadingOlderMessages,
  onLoadOlderMessages,
}: MessageListProps) {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const previousStateRef = useRef<{ length: number; lastId: string | null }>({
    length: 0,
    lastId: null,
  });

  useLayoutEffect(() => {
    if (loading) return;
    const nextLength = messages.length;
    if (nextLength === 0) {
      previousStateRef.current = { length: 0, lastId: null };
      return;
    }

    const nextLastId = messages[nextLength - 1]?.id ?? null;
    const previous = previousStateRef.current;
    const shouldScrollToBottom = previous.length === 0 || previous.lastId !== nextLastId;

    if (shouldScrollToBottom) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
    }

    previousStateRef.current = {
      length: nextLength,
      lastId: nextLastId,
    };
  }, [loading, messages]);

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
      {groupedMessages.map((msg) => (
        <MessageBubble key={msg.id} message={msg} />
      ))}
      <div ref={messagesEndRef} className="h-4" />
    </div>
  );
}
