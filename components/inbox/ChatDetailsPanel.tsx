'use client';

import React from 'react';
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
import { Separator } from '@/components/ui/separator';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import type { Conversation } from '@/lib/types/inbox';
import { getMediaUrl } from './shared';

interface ChatDetailsPanelProps {
  conversation: Conversation;
  onClose: () => void;
  onLinkClick: () => void;
  onCreateLead: () => void;
  onDelete: () => void;
  onArchive: () => void;
  onBlock: () => void;
}

export function ChatDetailsPanel({
  conversation,
  onClose,
  onLinkClick,
  onCreateLead,
  onDelete,
  onArchive,
  onBlock,
}: ChatDetailsPanelProps) {
  const displayName = conversation.contact?.name || conversation.externalChatId;

  return (
    <div className="w-[340px] border-l bg-background flex flex-col animate-in slide-in-from-right duration-500 flex-shrink-0">
      <div className="h-[64px] flex items-center justify-between px-6 border-b flex-shrink-0">
        <span className="text-sm font-black uppercase tracking-widest">Ma'lumotlar</span>
        <Button variant="ghost" size="icon" className="h-9 w-9 rounded-full" onClick={onClose}>
          <X size={20} />
        </Button>
      </div>
      <div className="flex-1 overflow-y-auto p-6 space-y-8 custom-scrollbar">
        <div className="flex flex-col items-center text-center space-y-4">
          <div className="relative">
            <Avatar className="h-24 w-24 border-2 border-primary/10 p-1 shadow-2xl ring-4 ring-background">
              <AvatarImage src={getMediaUrl(conversation.contact?.avatarUrl || conversation.contact?.photoUrl)} className="rounded-full" />
              <AvatarFallback className="text-2xl font-black">{displayName.substring(0, 2).toUpperCase()}</AvatarFallback>
            </Avatar>
            <div className="absolute -bottom-1 -right-1 bg-green-500 w-6 h-6 rounded-full border-4 border-background shadow-lg" />
          </div>
          <div>
            <h3 className="font-black text-xl tracking-tight">{displayName}</h3>
            <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-[0.2em] mt-1">Chat ID: {conversation.externalChatId}</p>
          </div>
          <div className="flex gap-2 w-full pt-2">
            <Button variant="outline" size="sm" className="flex-1 h-10 rounded-xl font-bold border-muted-foreground/20 hover:bg-primary/5 hover:text-primary hover:border-primary/20 transition-all" onClick={onLinkClick}>
              <Link2 size={16} className="mr-2" />
              Bog'lash
            </Button>
            <Button variant="outline" size="sm" className="flex-1 h-10 rounded-xl font-bold border-muted-foreground/20 hover:bg-primary/5 hover:text-primary hover:border-primary/20 transition-all">
              <User size={16} className="mr-2" />
              Profil
            </Button>
          </div>
        </div>

        <Separator className="opacity-50" />

        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground">Bitim konteksti</h4>
            {!conversation.deal && (
              <Button variant="ghost" size="sm" className="h-7 px-3 text-[10px] font-black uppercase tracking-widest bg-primary/5 text-primary hover:bg-primary/10 rounded-full" onClick={onCreateLead}>
                Yangi lid
              </Button>
            )}
          </div>
          {conversation.deal ? (
            <div className="p-5 bg-primary/5 border border-primary/10 rounded-2xl shadow-sm group hover:border-primary/30 transition-all">
              <div className="flex flex-col gap-2">
                <div className="font-black text-[15px] tracking-tight group-hover:text-primary transition-colors">{conversation.deal.title}</div>
                <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Kod: {conversation.deal.id.split('-')[0]}</div>
                <div className="flex items-center gap-2 mt-2">
                  <Badge className="rounded-lg px-2 py-0.5 text-[10px] font-black uppercase tracking-widest bg-primary shadow-lg shadow-primary/20">Faol bitim</Badge>
                  <Button variant="ghost" size="sm" className="h-7 w-7 rounded-lg p-0">
                    <ChevronRight size={16} />
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-6 border-2 border-dashed border-muted rounded-2xl flex flex-col items-center justify-center text-center space-y-2 opacity-60">
              <Hash size={24} className="text-muted-foreground/30" />
              <p className="text-xs font-bold text-muted-foreground tracking-tight">Bitim biriktirilmagan.</p>
            </div>
          )}
        </div>

        <Separator className="opacity-50" />

        <div className="space-y-4">
          <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground">Tezkor amallar</h4>
          <div className="grid grid-cols-1 gap-2">
            <Button variant="ghost" className="justify-start h-11 rounded-xl font-bold text-xs hover:bg-muted/80 transition-all px-4" onClick={onDelete}>
              <Trash size={16} className="mr-3 text-destructive" />
              Chatni o'chirish
            </Button>
              <Button variant="ghost" className="justify-start h-11 rounded-xl font-bold text-xs hover:bg-muted/80 transition-all px-4" onClick={onArchive}>
              <Archive size={16} className="mr-3 text-muted-foreground" />
              {conversation.archivedAt ? "Chatni arxivdan chiqarish" : "Chatni arxivlash"}
            </Button>
            <Button variant="ghost" className="justify-start h-11 rounded-xl font-bold text-xs hover:bg-destructive/10 text-destructive transition-all px-4" onClick={onBlock}>
              <X size={16} className="mr-3" />
              Kontaktni bloklash
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
