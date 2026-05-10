'use client';

import React, { useEffect, useRef, useState } from 'react';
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
  MapPin,
  Mic,
  Smile,
  ArrowDown,
  Trash2,
  Timer,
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
  const [showAttachActions, setShowAttachActions] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingMs, setRecordingMs] = useState(0);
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

  useEffect(() => {
    if (!isRecording) return;
    const intervalId: ReturnType<typeof setInterval> = setInterval(() => {
      setRecordingMs((prev) => prev + 10);
    }, 10);
    return () => clearInterval(intervalId);
  }, [isRecording]);

  const handleOpenFilePicker = () => {
    setShowAttachActions(false);
    fileInputRef.current?.click();
  };

  const handleAttachLocation = () => {
    setShowAttachActions(false);
    if (!navigator.geolocation) {
      onReplyChange(replyText ? `${replyText}\nJoylashuv: brauzer qo'llab-quvvatlamaydi` : "Joylashuv: brauzer qo'llab-quvvatlamaydi");
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        const mapUrl = `https://www.google.com/maps?q=${latitude},${longitude}`;
        onReplyChange(replyText ? `${replyText}\nJoylashuv: ${mapUrl}` : `Joylashuv: ${mapUrl}`);
      },
      () => {
        onReplyChange(replyText ? `${replyText}\nJoylashuv yuborilmadi` : "Joylashuv yuborilmadi");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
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

  const formatRecordingTime = (ms: number): string => {
    const seconds = Math.floor((ms / 1000) % 60);
    const centiseconds = Math.floor((ms % 1000) / 10);
    return `0:${seconds < 10 ? '0' : ''}${seconds},${centiseconds < 10 ? '0' : ''}${centiseconds}`;
  };

  const startRecording = () => {
    setShowAttachActions(false);
    setShowTemplates(false);
    setRecordingMs(0);
    setIsRecording(true);
  };

  const cancelRecording = () => {
    setIsRecording(false);
    setRecordingMs(0);
  };

  const sendRecordingPlaceholder = () => {
    const seconds = Math.max(1, Math.floor(recordingMs / 1000));
    const text = `[Ovozli xabar: ${seconds}s]`;
    onReplyChange(replyText ? `${replyText}\n${text}` : text);
    setIsRecording(false);
    setRecordingMs(0);
  };

  return (
    <div className="mb-3 px-1 text-[10px]">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {conversation.deal && (
            <div className="flex items-center gap-1.5 rounded-full border border-orange-500/20 bg-orange-500/10 px-3 py-1 font-bold uppercase tracking-widest text-orange-500">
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
              className="flex items-center gap-2 rounded-2xl border border-border bg-neutral-200/40 dark:bg-neutral-800/40 px-3 py-2 text-xs"
            >
              <span className="text-neutral-500 dark:text-neutral-400">
                {getAttachmentIcon(attachment.file)}
              </span>
              <div className="min-w-0">
                <div className="max-w-[180px] truncate font-medium text-neutral-950 dark:text-neutral-50">
                  {attachment.file.name}
                </div>
                <div className="text-[10px] text-neutral-500 dark:text-neutral-400">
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

      <div className="relative">
        {showAttachActions && !isRecording ? (
          <div className="absolute bottom-[calc(100%+12px)] right-12 z-40 w-64 rounded-2xl border border-white/10 bg-neutral-900/95 p-1 shadow-2xl backdrop-blur-xl">
            <button
              type="button"
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-neutral-100 transition-colors hover:bg-white/10"
              onClick={handleOpenFilePicker}
            >
              <ImageIcon size={17} /> Photo or Video
            </button>
            <button
              type="button"
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-neutral-100 transition-colors hover:bg-white/10"
              onClick={handleOpenFilePicker}
            >
              <FileText size={17} /> File
            </button>
            <button
              type="button"
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-neutral-100 transition-colors hover:bg-white/10"
              onClick={() => {
                setShowAttachActions(false);
                onReplyChange(replyText ? `${replyText}\nChecklist` : "Checklist");
              }}
            >
              <FileText size={17} /> Checklist
            </button>
            <button
              type="button"
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-neutral-100 transition-colors hover:bg-white/10"
              onClick={() => {
                setShowAttachActions(false);
                onReplyChange(replyText ? `${replyText}\nSana: ` : "Sana: ");
              }}
            >
              <MapPin size={17} /> Date
            </button>
            <button
              type="button"
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-neutral-100 transition-colors hover:bg-white/10"
              onClick={handleAttachLocation}
            >
              <MapPin size={17} /> Wallet
            </button>
          </div>
        ) : null}

      {!isRecording ? (
      <div className="relative flex items-end gap-2">
        <div className="relative flex flex-1 items-center rounded-[24px] border border-border/70 bg-neutral-50/48 px-2 py-1.5 shadow-sm backdrop-blur transition-all focus-within:border-orange-500/25 focus-within:bg-neutral-50/72 dark:bg-neutral-950/72 focus-within:ring-4 focus-within:ring-primary/8">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-9 w-9 rounded-full text-neutral-500 dark:text-neutral-400 hover:bg-neutral-200/70 dark:hover:bg-neutral-800/80"
          >
            <Smile size={18} />
          </Button>

          <Textarea
            value={replyText}
            onChange={(e) => onReplyChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Message"
            className="min-h-0 flex-1 resize-none border-0 bg-transparent p-2 text-[15px] leading-relaxed shadow-none focus-visible:ring-0"
            rows={1}
            style={{ height: 'auto' }}
          />

          {filteredTemplates.length > 0 && (
            <Card className="absolute bottom-full left-0 z-50 mb-2 w-80 overflow-hidden rounded-2xl border-border/70 bg-popover shadow-lg animate-in fade-in slide-in-from-bottom-2">
              <div className="flex items-center justify-between border-b border-border/70 bg-neutral-200/30 dark:bg-neutral-800/30 px-4 py-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">Shablonlar</span>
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
                          <div className="mb-0.5 text-xs font-bold transition-colors group-hover:text-orange-500">{t.name}</div>
                          <div className="line-clamp-1 text-[10px] text-neutral-500 dark:text-neutral-400">{t.body}</div>
                        </div>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </Card>
          )}

          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn(
              "h-9 w-9 rounded-full text-neutral-500 dark:text-neutral-400 hover:bg-neutral-200/80 dark:hover:bg-neutral-800/80",
              showAttachActions && "text-violet-400"
            )}
            onClick={() => setShowAttachActions((prev) => !prev)}
          >
            <Paperclip size={18} />
          </Button>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-11 w-11 rounded-full border border-border/70 bg-neutral-50/48 text-neutral-500 dark:bg-neutral-950/48 dark:text-neutral-400"
        >
          <ArrowDown size={18} />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-11 w-11 rounded-full border border-border/70 bg-neutral-50/48 text-neutral-500 dark:bg-neutral-950/48 dark:text-neutral-300"
          onClick={startRecording}
        >
          <Mic size={18} />
        </Button>
        <Button
          onClick={onSend}
          disabled={!hasComposerContent || sending}
          className="h-11 w-11 rounded-full p-0 shadow-lg shadow-primary/20 hover:scale-105 active:scale-95 transition-all"
        >
          {sending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
        </Button>
      </div>
      ) : (
        <div className="flex items-center gap-2">
          <div className="flex h-[50px] flex-1 items-center justify-between rounded-[24px] border border-border/70 bg-neutral-50/48 px-4 dark:bg-neutral-950/48">
            <div className="flex items-center gap-3">
              <Smile size={18} className="text-neutral-500" />
              <span className="text-[15px] text-neutral-400">Message</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-[15px] font-medium tabular-nums text-neutral-100">
                {formatRecordingTime(recordingMs)}
              </span>
              <span className="h-2.5 w-2.5 rounded-full bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.6)] animate-pulse" />
            </div>
          </div>
          <Button type="button" variant="ghost" size="icon" className="h-11 w-11 rounded-full border border-border/70 bg-neutral-50/48 text-violet-400 dark:bg-neutral-950/48">
            <Timer size={18} />
          </Button>
          <Button type="button" variant="ghost" size="icon" className="h-11 w-11 rounded-full border border-border/70 bg-neutral-50/48 text-red-500 dark:bg-neutral-950/48" onClick={cancelRecording}>
            <Trash2 size={18} />
          </Button>
          <Button type="button" size="icon" className="h-11 w-11 rounded-full" onClick={sendRecordingPlaceholder}>
            <Send size={18} />
          </Button>
        </div>
      )}
      </div>

      <div className="mt-2 flex items-center gap-1.5">
        <div className="flex flex-col">
          <Popover open={showTemplates} onOpenChange={setShowTemplates}>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className={cn("h-10 w-10 rounded-xl text-neutral-500 dark:text-neutral-400 hover:bg-neutral-200/80 dark:hover:bg-neutral-800/80", showTemplates && "bg-orange-500 text-white hover:bg-orange-500/90")}
              >
                <Zap size={20} />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" side="top" className="w-80 rounded-3xl border-border/70 p-0 shadow-xl">
              <div className="flex items-center justify-between border-b border-border/70 bg-neutral-200/30 dark:bg-neutral-800/30 px-5 py-4">
                <span className="text-[11px] font-black uppercase tracking-[0.2em] text-neutral-500 dark:text-neutral-400">Tezkor javoblar</span>
                <Button variant="ghost" size="icon" className="h-6 w-6 rounded-full" onClick={() => setShowTemplates(false)}>
                  <X size={14} />
                </Button>
              </div>
              <ScrollArea className="max-h-[350px] p-1">
                {templates.length === 0 ? (
                  <div className="px-6 py-10 text-center">
                    <FileText size={32} className="mx-auto mb-3 opacity-10" />
                    <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Shablonlar saqlanmagan</p>
                  </div>
                ) : (
                  templates.map((template) => (
                    <button
                      key={template.id}
                      className="group w-full rounded-2xl border-b border-border/10 px-5 py-4 text-left transition-all last:border-0 hover:bg-neutral-200 dark:bg-neutral-800"
                      onClick={() => handleTemplateSelect(template.body)}
                    >
                      <div className="mb-1 text-sm font-black transition-colors group-hover:text-orange-500">{template.name}</div>
                      <div className="line-clamp-2 text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">{template.body}</div>
                    </button>
                  ))
                )}
              </ScrollArea>
            </PopoverContent>
          </Popover>
        </div>
      </div>
    </div>
  );
}
