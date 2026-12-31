'use client';

import React from 'react';
import Link from 'next/link';
import {
  Trash,
  Archive,
  X,
  Link2,
  User,
  ChevronRight,
  Hash,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import type { Conversation, ConversationContactStatus } from '@/lib/types/inbox';
import { describeContactStatus, getConversationAvatarUrl, getConversationDisplayName } from './shared';

interface ChatDetailsPanelProps {
  conversation: Conversation;
  onClose: () => void;
  /** Quyidagi amallar ruxsati yo'q xodimga berilmaydi va tugmasi ko'rinmaydi */
  onLinkClick?: () => void;
  onCreateLead?: () => void;
  onDelete?: () => void;
  onArchive?: () => void;
  onBlock?: () => void;
  /** Real-time status override (Pusher dan) */
  contactStatusOverride?: ConversationContactStatus;
}

export function ChatDetailsPanel({
  conversation,
  onClose,
  onLinkClick,
  onCreateLead,
  onDelete,
  onArchive,
  onBlock,
  contactStatusOverride,
}: ChatDetailsPanelProps) {
  const displayName = getConversationDisplayName(conversation);
  const { isOnline } = describeContactStatus(contactStatusOverride ?? conversation.contactStatus);

  return (
    // Tor ekranda chat yonida joy yo'q, panel uning ustida ochiladi
    <aside className="absolute inset-y-0 right-0 z-20 flex h-full w-full max-w-[360px] shrink-0 animate-in slide-in-from-right duration-500 flex-col border-l border-border/70 bg-neutral-50 dark:bg-neutral-900 backdrop-blur-xl lg:static lg:w-[360px] lg:bg-neutral-50/60 lg:dark:bg-neutral-900/60">
      <div className="flex h-[72px] items-center justify-between border-b border-border/60 px-6">
        <div className="space-y-0.5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-500 dark:text-neutral-400">Suhbat haqida</p>
          <span className="text-base font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">Ma&apos;lumotlar</span>
        </div>
        <Button variant="ghost" size="icon" className="h-9 w-9 rounded-full" onClick={onClose} aria-label="Yopish">
          <X size={20} />
        </Button>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        {/* wrap-anywhere: uzun ism yoki ID ScrollArea'ni kengaytirib, tugmalarni ekrandan chiqarib yubormasin */}
        <div className="wrap-anywhere space-y-6 p-6">
          <Card className="gap-0 rounded-2xl border-border/70 bg-neutral-50/45 dark:bg-neutral-950/45 shadow-sm backdrop-blur">
            <CardContent className="space-y-4 pt-6">
              <div className="flex flex-col items-center space-y-4 text-center">
                <div className="relative">
                  <Avatar className="h-24 w-24 border border-border/60 ring-4 ring-background shadow-xl">
                    <AvatarImage
                      src={getConversationAvatarUrl(conversation)}
                      alt={displayName}
                      className="rounded-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                    <AvatarFallback className="text-2xl font-semibold">{displayName.substring(0, 2).toUpperCase()}</AvatarFallback>
                  </Avatar>
                  {isOnline && (
                    <div
                      role="img"
                      aria-label="Onlayn"
                      title="Onlayn"
                      className="absolute -bottom-1 -right-1 h-6 w-6 rounded-full border-4 border-background bg-emerald-500 shadow-sm"
                    />
                  )}
                </div>
                <div className="space-y-2">
                  <h3 className="text-xl font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">{displayName}</h3>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-neutral-500 dark:text-neutral-400">
                    Chat ID: {conversation.externalChatId}
                  </p>
                </div>
                <div className="flex w-full gap-2 pt-1">
                  {onLinkClick && (
                    <Button variant="outline" size="sm" className="h-10 flex-1 rounded-xl gap-2" onClick={onLinkClick}>
                      <Link2 size={16} />
                      Bog&apos;lash
                    </Button>
                  )}
                  {conversation.contact?.id && (
                    <Button asChild variant="outline" size="sm" className="h-10 flex-1 rounded-xl gap-2">
                      <Link href={`/contacts/${encodeURIComponent(conversation.contact.id)}`}>
                        <User size={16} />
                        Profil
                      </Link>
                    </Button>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="gap-0 rounded-2xl border-border/70 bg-neutral-50/45 dark:bg-neutral-950/45 shadow-sm backdrop-blur">
            <CardHeader className="border-b border-border/60">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-base">Bitim konteksti</CardTitle>
                  <CardDescription>Chat qaysi CRM obyektiga bog&apos;langanini ko&apos;rsatadi.</CardDescription>
                </div>
                {!conversation.deal && onCreateLead && (
                  <Button variant="secondary" size="sm" className="rounded-full px-3 text-[11px]" onClick={onCreateLead}>
                    Yaratish
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="pt-6">
              {conversation.deal ? (
                <div className="group rounded-2xl border border-primary/15 bg-primary/5 p-5 transition-colors hover:border-primary/30">
                  <div className="flex flex-col gap-2">
                    <div className="text-[15px] font-semibold tracking-tight transition-colors group-hover:text-primary">
                      {conversation.deal.title}
                    </div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                      Kod: {conversation.deal.id.split('-')[0]}
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <Badge className="rounded-lg px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.16em]">
                        Bitim
                      </Badge>
                      <Button asChild variant="ghost" size="sm" className="h-7 w-7 rounded-lg p-0">
                        <Link href={`/deals?id=${encodeURIComponent(conversation.deal.id)}`} aria-label="Bitimni ochish">
                          <ChevronRight size={16} />
                        </Link>
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center space-y-2 rounded-2xl border border-dashed border-border bg-neutral-200/20 dark:bg-neutral-800/20 p-6 text-center text-neutral-500 dark:text-neutral-400">
                  <Hash size={24} className="text-neutral-500/40 dark:text-neutral-400/40" />
                  <p className="text-xs font-medium">Bitim biriktirilmagan.</p>
                  {conversation.lead && (
                    <Link
                      href={`/leads?id=${encodeURIComponent(conversation.lead.id)}`}
                      className="text-xs font-semibold text-primary underline-offset-4 hover:underline"
                    >
                      Lid: {conversation.lead.title || displayName}
                    </Link>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {(onDelete || onArchive || onBlock) && (
            <Card className="gap-0 rounded-2xl border-border/70 bg-neutral-50/45 dark:bg-neutral-950/45 shadow-sm backdrop-blur">
              <CardHeader className="border-b border-border/60">
                <CardTitle className="text-base">Tezkor amallar</CardTitle>
                <CardDescription>Chat holati shu yerdan boshqariladi.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 pt-6">
                {onDelete && (
                  <>
                    <Button variant="ghost" className="h-11 w-full justify-start rounded-xl px-4 text-sm font-medium" onClick={onDelete}>
                      <Trash size={16} className="mr-3 text-destructive" />
                      Chatni o&apos;chirish
                    </Button>
                    <Separator />
                  </>
                )}
                {onArchive && (
                  <Button variant="ghost" className="h-11 w-full justify-start rounded-xl px-4 text-sm font-medium" onClick={onArchive}>
                    <Archive size={16} className="mr-3 text-neutral-500 dark:text-neutral-400" />
                    {conversation.archivedAt ? 'Chatni arxivdan chiqarish' : 'Chatni arxivlash'}
                  </Button>
                )}
                {onBlock && (
                  <Button variant="ghost" className="h-11 w-full justify-start rounded-xl px-4 text-sm font-medium text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={onBlock}>
                    <X size={16} className="mr-3" />
                    {conversation.blockedAt ? 'Kontaktni blokdan chiqarish' : 'Kontaktni bloklash'}
                  </Button>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </ScrollArea>
    </aside>
  );
}
