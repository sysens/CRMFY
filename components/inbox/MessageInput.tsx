'use client';

import React, { useRef, useState } from 'react';
import {
  Send,
  Zap,
  X,
  FileText,
  Loader2,
  Hash,
  Paperclip,
  Image as ImageIcon,
  Video,
  Music4,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Textarea } from '@/components/ui/textarea';
import type { Conversation, Template } from '@/lib/types/inbox';
import { PlatformIcon } from './shared';
import { cn } from '@/lib/utils';
import type { MessageAttachmentDraft } from './ChatArea';

interface MessageInputProps {
  conversation: Conversation;
  replyText: string;
  onReplyChange: (text: string) => void;
  onSend: () => void;
  sending: boolean;
  templates: Template[];
  filteredTemplates: Template[];
  /** CRM'dan "o'qildi" deb belgilash tugmasi */
  onMarkAsRead?: () => void;
  attachments: MessageAttachmentDraft[];
  onAddAttachments: (files: FileList | null) => void;
  onRemoveAttachment: (attachmentId: string) => void;
}

export function MessageInput({
  conversation,
  replyText,
  onReplyChange,
  onSend,
  sending,
  templates,
  filteredTemplates,
  onMarkAsRead,
  attachments,
  onAddAttachments,
  onRemoveAttachment,
}: MessageInputProps) {
  const [showTemplates, setShowTemplates] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      onSend();
    }
  };

  const handleTemplateSelect = (body: string) => {
    onReplyChange(replyText ? `${replyText}\n${body}` : body);
    setShowTemplates(false);
  };

  const hasComposerContent = replyText.trim().length > 0 || attachments.length > 0;

  const handleOpenFilePicker = () => {
    fileInputRef.current?.click();
  };

  const formatFileSize = (size: number) => {
    if (size >= 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
    if (size >= 1024) return `${Math.round(size / 1024)} KB`;
    return `${size} B`;
  };

  const getAttachmentIcon = (file: File) => {
    if (file.type.startsWith('image/')) return <ImageIcon size={14} />;
    if (file.type.startsWith('video/')) return <Video size={14} />;
    if (file.type.startsWith('audio/')) return <Music4 size={14} />;
    return <FileText size={14} />;
  };

  return (
    <div className="p-4 px-6 bg-background/80 backdrop-blur-md border-t shrink-0 relative">
      <div className="flex items-center justify-between gap-3 mb-3 text-[10px] px-1">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 bg-primary/5 text-primary px-3 py-1 rounded-full font-bold uppercase tracking-widest border border-primary/10">
            <PlatformIcon provider={conversation.channel?.provider || 'default'} className="w-3.5 h-3.5" />
            <span>{conversation.channel?.provider || 'Xabar'}</span>
          </div>
          {conversation.deal && (
            <div className="flex items-center gap-1.5 bg-blue-500/10 text-blue-600 px-3 py-1 rounded-full font-bold uppercase tracking-widest border border-blue-500/20">
              <Hash size={12} />
              <span>{conversation.deal.title}</span>
            </div>
          )}
        </div>

        {onMarkAsRead && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 rounded-full text-[10px] font-semibold whitespace-nowrap"
            onClick={onMarkAsRead}
          >
            O&apos;qildi deb belgilansinmi?
          </Button>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        accept="image/*,video/mp4,video/quicktime,video/webm,audio/ogg,audio/mpeg,audio/mp4,audio/wav,.pdf,.doc,.docx,.xls,.xlsx,.txt"
        onChange={(event) => {
          onAddAttachments(event.target.files);
          event.currentTarget.value = '';
        }}
      />

      {attachments.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-2">
          {attachments.map((attachment) => (
            <div
              key={attachment.id}
              className="flex items-center gap-2 rounded-2xl border border-border bg-muted/40 px-3 py-2 text-xs"
            >
              <span className="text-muted-foreground">
                {getAttachmentIcon(attachment.file)}
              </span>
              <div className="min-w-0">
                <div className="max-w-[180px] truncate font-medium text-foreground">
                  {attachment.file.name}
                </div>
                <div className="text-[10px] text-muted-foreground">
                  {formatFileSize(attachment.file.size)}
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7 rounded-full"
                onClick={() => onRemoveAttachment(attachment.id)}
              >
                <X size={14} />
              </Button>
            </div>
          ))}
        </div>
      )}

      <div className="relative flex items-end gap-3 bg-muted/40 rounded-2xl border border-transparent focus-within:border-primary/20 focus-within:bg-background focus-within:ring-4 focus-within:ring-primary/5 transition-all shadow-sm">
        <div className="flex flex-col">
          <Popover open={showTemplates} onOpenChange={setShowTemplates}>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className={cn("h-10 w-10 rounded-xl text-muted-foreground hover:bg-muted/80", showTemplates && "bg-primary text-primary-foreground hover:bg-primary/90")}
              >
                <Zap size={20} />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" side="top" className="w-80 rounded-3xl border-border/70 p-0 shadow-xl">
              <div className="flex items-center justify-between border-b border-border/70 bg-muted/30 px-5 py-4">
                <span className="text-[11px] font-black uppercase tracking-[0.2em] text-muted-foreground">Tezkor javoblar</span>
                <Button variant="ghost" size="icon" className="h-6 w-6 rounded-full" onClick={() => setShowTemplates(false)}>
                  <X size={14} />
                </Button>
              </div>
              <ScrollArea className="max-h-[350px] p-1">
                {templates.length === 0 ? (
                  <div className="px-6 py-10 text-center">
                    <FileText size={32} className="mx-auto mb-3 opacity-10" />
                    <p className="text-xs font-medium text-muted-foreground">Shablonlar saqlanmagan</p>
                  </div>
                ) : (
                  templates.map((template) => (
                    <button
                      key={template.id}
                      className="group w-full rounded-2xl border-b border-border/10 px-5 py-4 text-left transition-all last:border-0 hover:bg-accent"
                      onClick={() => handleTemplateSelect(template.body)}
                    >
                      <div className="mb-1 text-sm font-black transition-colors group-hover:text-primary">{template.name}</div>
                      <div className="line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">{template.body}</div>
                    </button>
                  ))
                )}
              </ScrollArea>
            </PopoverContent>
          </Popover>
        </div>

        <Textarea
          value={replyText}
          onChange={(e) => onReplyChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Xabar yozish..."
          className="min-h-0 flex-1 resize-none border-0 bg-transparent p-2 text-[15px] leading-relaxed shadow-none focus-visible:ring-0"
          rows={1}
          style={{ height: 'auto' }}
        />

        {filteredTemplates.length > 0 && (
          <Card className="absolute bottom-full left-0 z-50 mb-2 w-80 overflow-hidden rounded-2xl border-border/70 bg-popover shadow-lg animate-in fade-in slide-in-from-bottom-2">
            <div className="flex items-center justify-between border-b border-border/70 bg-muted/30 px-4 py-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Shablonlar</span>
            </div>
            <Command className="bg-transparent">
              <CommandList className="max-h-[250px] p-1">
                <CommandEmpty>Shablon topilmadi</CommandEmpty>
                <CommandGroup>
                  {filteredTemplates.map((t) => (
                    <CommandItem
                      key={`shortcut-${t.id}`}
                      value={`${t.name} ${t.body}`}
                      className="group rounded-xl px-4 py-3"
                      onSelect={() => {
                        onReplyChange(t.body);
                      }}
                    >
                      <div className="min-w-0">
                        <div className="mb-0.5 text-xs font-bold transition-colors group-hover:text-primary">{t.name}</div>
                        <div className="line-clamp-1 text-[10px] text-muted-foreground">{t.body}</div>
                      </div>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
            </Command>
          </Card>
        )}

        <div className="flex items-center gap-1.5 pr-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-10 w-10 rounded-xl text-muted-foreground hover:bg-muted/80"
            onClick={handleOpenFilePicker}
          >
            <Paperclip size={20} />
          </Button>
          <Button 
            onClick={onSend} 
            disabled={!hasComposerContent || sending}
            className="h-10 w-10 rounded-xl p-0 shadow-lg shadow-primary/20 hover:scale-105 active:scale-95 transition-all"
          >
            {sending ? <Loader2 size={20} className="animate-spin" /> : <Send size={20} />}
          </Button>
        </div>
      </div>
    </div>
  );
}
