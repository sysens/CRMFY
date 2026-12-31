'use client';

import React, { useRef, useState } from 'react';
import { Send, Zap, X, FileText, Loader2, Hash, Paperclip, Image as ImageIcon, MapPin } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList } from '@/components/ui/command';
import {  Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Textarea } from '@/components/ui/textarea';
import type { Conversation, Template } from '@/lib/types/inbox';
import { UPLOAD_FILE_INPUT_ACCEPT } from '@/lib/shared/upload-policy';
import { cn } from '@/lib/utils';
import type { MessageAttachmentDraft } from './ChatArea';
import { isCallOnlyConversation } from './shared';

interface MessageInputProps {
  conversation: Conversation;
  replyText: string;
  onReplyChange: (text: string | ((prev: string) => string)) => void;
  onTemplateSelect: (template: Template) => void | Promise<void>;
  onSend: () => void;
  sending: boolean;
  templates: Template[];
  filteredTemplates: Template[];
  /** Xabar yuborish huquqi; bo'lmasa maydon o'rnida sababi aytiladi */
  canSend?: boolean;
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
  onTemplateSelect,
  onSend,
  sending,
  templates,
  filteredTemplates,
  canSend = true,
  onMarkAsRead,
  attachments,
  onAddAttachments,
  onRemoveAttachment,
}: MessageInputProps) {
  const [showTemplates, setShowTemplates] = useState(false);
  const [showAttachActions, setShowAttachActions] = useState(false);
  const [activeTemplateId, setActiveTemplateId] = useState('');
  // Esc bosilgan matn uchun shablon taklifi yopiq turadi, matn o'zgarsa yana ochiladi
  const [dismissedText, setDismissedText] = useState<string | null>(null);
  const insertingTemplateRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const suggestions = replyText === dismissedText ? [] : filteredTemplates;
  const activeTemplate = suggestions.find((t) => t.id === activeTemplateId) ?? suggestions[0];

  const insertTemplate = async (template: Template) => {
    // Shablon serverda to'ldirilguncha qayta bosilgan Enter uni ikki marta qo'shmasin
    if (insertingTemplateRef.current) return;
    insertingTemplateRef.current = true;
    try {
      await onTemplateSelect(template);
      setActiveTemplateId('');
      textareaRef.current?.focus();
    } finally {
      insertingTemplateRef.current = false;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (activeTemplate) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        const nextIndex = (suggestions.indexOf(activeTemplate) + step + suggestions.length) % suggestions.length;
        setActiveTemplateId(suggestions[nextIndex].id);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setDismissedText(replyText);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      // Taklif ochiq bo'lsa Enter shablonni qo'yadi — "/salom" matni mijozga ketmasligi kerak
      if (activeTemplate) void insertTemplate(activeTemplate);
      else onSend();
    }
  };

  const handleTemplateSelect = (template: Template) => {
    void insertTemplate(template);
    setShowTemplates(false);
  };

  const hasComposerContent = replyText.trim().length > 0 || attachments.length > 0;

  const handleOpenFilePicker = () => {
    setShowAttachActions(false);
    fileInputRef.current?.click();
  };

  const handleAttachLocation = () => {
    setShowAttachActions(false);
    if (!navigator.geolocation) {
      toast.error("Brauzer joylashuvni aniqlashni qo'llab-quvvatlamaydi");
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        const location = `Joylashuv: https://www.google.com/maps?q=${latitude},${longitude}`;
        // Joylashuv aniqlanguncha yozilgan matn ham qolsin
        onReplyChange((prev) => (prev ? `${prev}\n${location}` : location));
      },
      () => {
        toast.error("Joylashuvni aniqlab bo'lmadi. Brauzerda joylashuvga ruxsat bering");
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
    return <FileText size={14} />;
  };

  const dealBadge = conversation.deal && (
    <div className="flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/10 px-3 py-1 font-bold uppercase tracking-widest text-primary">
      <Hash size={12} />
      <span>{conversation.deal.title}</span>
    </div>
  );
  const markAsReadButton = onMarkAsRead && (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-7 rounded-full border border-border/70 bg-neutral-50/95 px-3 text-[10px] font-semibold whitespace-nowrap shadow-none dark:bg-neutral-950/95"
      onClick={onMarkAsRead}
    >
      O&apos;qildi deb belgilansinmi?
    </Button>
  );

  if (!canSend || isCallOnlyConversation(conversation)) {
    return (
      <div className="mb-3 px-1 text-[10px]">
        <div className="mb-3 flex items-center justify-between gap-3 empty:hidden">
          {dealBadge}
          {markAsReadButton}
        </div>
        <p className="rounded-2xl border border-border/70 bg-neutral-50/90 px-4 py-3 text-center text-sm text-neutral-600 dark:bg-neutral-950/90 dark:text-neutral-300">
          {canSend
            ? "Bu suhbatga xabar yuborib bo'lmaydi: unda faqat qo'ng'iroqlar tarixi saqlanadi"
            : "Sizda xabar yuborish huquqi yo'q"}
        </p>
      </div>
    );
  }

  return (
    <div className="mb-3 px-1 text-[10px]">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Popover open={showTemplates} onOpenChange={setShowTemplates}>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className={cn(
                  "h-10 w-10 rounded-xl border border-border/70 bg-neutral-50/90 text-neutral-600 shadow-sm dark:bg-neutral-950/90 dark:text-neutral-300",
                  "hover:bg-neutral-100 dark:hover:bg-neutral-900",
                  showTemplates && "bg-primary text-white hover:bg-primary/90"
                )}
                aria-label="Tezkor javoblar"
                title="Tezkor javoblar"
              >
                <Zap size={20} />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="start"
              side="top"
              onCloseAutoFocus={(event) => {
                // Shablon tanlanganda fokus matn maydonida qoladi, tugmaga qaytmaydi
                if (document.activeElement === textareaRef.current) event.preventDefault();
              }}
              className="w-80 rounded-3xl border-border/70 bg-neutral-50/90 dark:bg-neutral-950/90 p-0 shadow-xl backdrop-blur-xl"
            >
              <div className="flex items-center justify-between border-b border-border/70 bg-neutral-200/30 dark:bg-neutral-800/30 px-5 py-4">
                <span className="text-[11px] font-black uppercase tracking-[0.2em] text-neutral-500 dark:text-neutral-400">Tezkor javoblar</span>
                <Button variant="ghost" size="icon" className="h-6 w-6 rounded-full" onClick={() => setShowTemplates(false)} aria-label="Yopish">
                  <X size={14} />
                </Button>
              </div>
              <ScrollArea className="max-h-87.5 p-1">
                {templates.length === 0 ? (
                  <div className="px-6 py-10 text-center">
                    <FileText size={32} className="mx-auto mb-3 opacity-10" />
                    <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Shablonlar saqlanmagan</p>
                  </div>
                ) : (
                  templates.map((template) => (
                    <button
                      key={template.id}
                      className="group w-full rounded-2xl border-b border-border/10 px-5 py-4 text-left transition-all last:border-0 hover:bg-neutral-200 dark:hover:bg-neutral-800"
                      onClick={() => handleTemplateSelect(template)}
                    >
                      <div className="mb-1 text-sm font-black transition-colors group-hover:text-primary">{template.name}</div>
                      <div className="line-clamp-2 text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">{template.body}</div>
                    </button>
                  ))
                )}
              </ScrollArea>
            </PopoverContent>
          </Popover>
          {dealBadge}
        </div>
        {markAsReadButton}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        accept={UPLOAD_FILE_INPUT_ACCEPT}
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
                <div className="max-w-45 truncate font-medium text-neutral-950 dark:text-neutral-50">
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
                aria-label="Faylni olib tashlash"
              >
                <X size={14} />
              </Button>
            </div>
          ))}
        </div>
      )}

      <div className="relative flex items-end gap-2">
        <div className="relative flex flex-1 items-center rounded-[24px] border border-border/70 bg-neutral-50/48 px-2 py-1.5 shadow-sm backdrop-blur transition-all focus-within:border-primary/25 focus-within:bg-neutral-50/72 dark:bg-neutral-950/72 focus-within:ring-4 focus-within:ring-primary/8">
          <Textarea
            ref={textareaRef}
            value={replyText}
            onChange={(e) => {
              setDismissedText(null);
              setActiveTemplateId('');
              onReplyChange(e.target.value);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Xabar yozing"
            aria-label="Xabar matni"
            className="max-h-[40dvh] min-h-0 flex-1 resize-none overflow-y-auto border-0 bg-transparent p-2 text-[15px] leading-relaxed shadow-none focus-visible:ring-0"
            rows={1}
            style={{ height: 'auto' }}
          />

          {activeTemplate && (
            <Card className="absolute bottom-full left-0 z-50 mb-2 w-80 overflow-hidden rounded-2xl border-border/70 bg-popover shadow-lg animate-in fade-in slide-in-from-bottom-2">
              <div className="flex items-center justify-between border-b border-border/70 bg-neutral-200/30 dark:bg-neutral-800/30 px-4 py-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">Shablonlar</span>
              </div>
              <Command
                className="bg-transparent"
                shouldFilter={false}
                value={activeTemplate.id}
                onValueChange={setActiveTemplateId}
              >
                <CommandList className="max-h-62.5 p-1">
                  <CommandEmpty>Shablon topilmadi</CommandEmpty>
                  <CommandGroup>
                    {suggestions.map((t) => (
                      <CommandItem
                        key={`shortcut-${t.id}`}
                        value={t.id}
                        className="group rounded-xl px-4 py-3"
                        onSelect={() => void insertTemplate(t)}
                      >
                        <div className="min-w-0">
                          <div className="mb-0.5 text-xs font-bold transition-colors group-hover:text-primary">{t.name}</div>
                          <div className="line-clamp-1 text-[10px] text-neutral-500 dark:text-neutral-400">{t.body}</div>
                        </div>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </Card>
          )}

          <Popover open={showAttachActions} onOpenChange={setShowAttachActions}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className={cn(
                  "h-9 w-9 rounded-full text-neutral-500 dark:text-neutral-400 hover:bg-neutral-200/80 dark:hover:bg-neutral-800/80",
                  showAttachActions && "text-violet-400"
                )}
                aria-label="Fayl yoki joylashuv biriktirish"
              >
                <Paperclip size={18} />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              side="top"
              sideOffset={12}
              className="w-64 rounded-2xl border-white/10 bg-neutral-900/95 p-1 shadow-2xl backdrop-blur-xl"
            >
              <button
                type="button"
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-neutral-100 transition-colors hover:bg-white/10"
                onClick={handleOpenFilePicker}
              >
                <ImageIcon size={17} /> Rasm yoki PDF
              </button>
              <button
                type="button"
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-neutral-100 transition-colors hover:bg-white/10"
                onClick={handleAttachLocation}
              >
                <MapPin size={17} /> Joylashuv
              </button>
            </PopoverContent>
          </Popover>
        </div>

        <Button
          onClick={onSend}
          disabled={!hasComposerContent || sending}
          aria-label="Yuborish"
          className="h-11 w-11 rounded-full p-0 shadow-lg shadow-primary/20 hover:scale-105 active:scale-95 transition-all"
        >
          {sending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
        </Button>
      </div>

      {/* <div className="mt-2 flex items-center gap-1.5">
        <div className="flex flex-col">
          
        </div>
      </div> */}
    </div>
  );
}
