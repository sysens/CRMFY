'use client';

import React, { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { SendHorizontal, Zap, X, FileText, Loader2, Hash, Mic, Paperclip, Image as ImageIcon, MapPin, Smile } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Textarea } from '@/components/ui/textarea';
import type { Conversation, Template } from '@/lib/types/inbox';
import { UPLOAD_FILE_INPUT_ACCEPT } from '@/lib/shared/upload-policy';
import { cn } from '@/lib/utils';
import type { MessageAttachmentDraft } from './ChatArea';
import { CHAT_ICON_BUTTON, isCallOnlyConversation } from './shared';
import { VoiceRecorder } from './VoiceRecorder';

const EmojiPanel = dynamic(() => import('./EmojiPanel'), { ssr: false });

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
  /** Faylni darrov yuboradi: ovozli xabar yoki Telegram'da bor stiker va GIF (`url`). Berilmasa, bular taklif qilinmaydi */
  onSendFile?: (file: File, url?: string) => void;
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
  onSendFile,
}: MessageInputProps) {
  const [showEmojis, setShowEmojis] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showAttachActions, setShowAttachActions] = useState(false);
  const [activeTemplateId, setActiveTemplateId] = useState('');
  // Esc bosilgan matn uchun shablon taklifi yopiq turadi, matn o'zgarsa yana ochiladi
  const [dismissedText, setDismissedText] = useState<string | null>(null);
  const insertingTemplateRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Qoralama bilan ochilgan maydonda kursor boshida turadi: emoji matn oxiriga tushishi kerak
  useEffect(() => {
    const textarea = textareaRef.current;
    textarea?.setSelectionRange(textarea.value.length, textarea.value.length);
  }, []);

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
        // Telegram bu matnni xaritadagi nuqta qilib yuboradi (telegram-service/utils/outgoing-media.ts)
        const location = `Joylashuv: https://www.google.com/maps?q=${[latitude, longitude].map((value) => Number(value.toFixed(6)))}`;
        // Joylashuv aniqlanguncha yozilgan matn ham qolsin
        onReplyChange((prev) => (prev ? `${prev}\n${location}` : location));
      },
      () => {
        toast.error("Joylashuvni aniqlab bo'lmadi. Brauzerda joylashuvga ruxsat bering");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  /** Kursor turgan joydagi matnni almashtiradi; qidiruv maydonidagi fokus joyida qoladi */
  const replaceText = (from: number, to: number, inserted: string) => {
    onReplyChange(replyText.slice(0, from) + inserted + replyText.slice(to));
    const caret = from + inserted.length;
    requestAnimationFrame(() => textareaRef.current?.setSelectionRange(caret, caret));
  };

  const handleEmoji = (emoji: string) => {
    const { selectionStart = replyText.length, selectionEnd = replyText.length } = textareaRef.current ?? {};
    replaceText(selectionStart, selectionEnd, emoji);
  };

  const handleEmojiBackspace = () => {
    const { selectionStart = replyText.length, selectionEnd = replyText.length } = textareaRef.current ?? {};
    const lastSymbol = [...new Intl.Segmenter().segment(replyText.slice(0, selectionStart))].at(-1);
    replaceText(selectionStart === selectionEnd ? (lastSymbol?.index ?? 0) : selectionStart, selectionEnd, '');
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

  const contextRow = (
    <div className="pointer-events-auto mb-2 flex items-center gap-2 text-sm empty:hidden">
      {conversation.deal && (
        <span className="flex min-w-0 items-center gap-1 rounded-full bg-(--chat-panel) px-3 py-1.5 font-medium text-(--chat-link) shadow-sm">
          <Hash size={14} className="shrink-0" />
          <span className="truncate">{conversation.deal.title}</span>
        </span>
      )}
      {onMarkAsRead && (
        <button
          type="button"
          className="ml-auto shrink-0 cursor-pointer rounded-full bg-(--chat-panel) px-3 py-1.5 font-medium text-(--chat-link) shadow-sm focus-visible:outline-2 focus-visible:outline-(--chat-accent)"
          onClick={onMarkAsRead}
        >
          O&apos;qildi deb belgilansinmi?
        </button>
      )}
    </div>
  );

  if (!canSend || isCallOnlyConversation(conversation)) {
    return (
      <Dock>
        {contextRow}
        <p className="pointer-events-auto rounded-3xl bg-(--chat-panel) px-5 py-3.5 text-center text-(--chat-secondary) shadow-[0_1px_8px_1px_rgb(0_0_0/0.12)]">
          {canSend
            ? "Bu suhbatga xabar yuborib bo'lmaydi: unda faqat qo'ng'iroqlar tarixi saqlanadi"
            : "Sizda xabar yuborish huquqi yo'q"}
        </p>
      </Dock>
    );
  }

  return (
    <Dock>
      {contextRow}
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

      <div className="pointer-events-auto relative rounded-3xl bg-(--chat-panel) text-(--chat-text) shadow-[0_1px_8px_1px_rgb(0_0_0/0.12)]">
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

        {attachments.length > 0 && (
          <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto p-2 pb-1">
            {attachments.map((attachment) => (
              <div key={attachment.id} className="flex items-center gap-2 rounded-2xl bg-(--chat-field) py-1.5 pr-1 pl-3">
                <span className="text-(--chat-secondary)">{getAttachmentIcon(attachment.file)}</span>
                <div className="min-w-0">
                  <div className="max-w-45 truncate text-sm font-medium">{attachment.file.name}</div>
                  {attachment.file.size > 0 && (
                    <div className="text-xs text-(--chat-secondary)">{formatFileSize(attachment.file.size)}</div>
                  )}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={cn(CHAT_ICON_BUTTON, 'size-7 [&_svg]:size-4')}
                  onClick={() => onRemoveAttachment(attachment.id)}
                  aria-label="Faylni olib tashlash"
                >
                  <X />
                </Button>
              </div>
            ))}
          </div>
        )}

        {isRecording && onSendFile ? (
          <VoiceRecorder onClose={() => setIsRecording(false)} onRecorded={onSendFile} />
        ) : (
        <div className="flex items-end p-1">
          <Popover open={showAttachActions} onOpenChange={setShowAttachActions}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className={cn(CHAT_ICON_BUTTON, showAttachActions && 'text-(--chat-accent)')}
                aria-label="Fayl yoki joylashuv biriktirish"
              >
                <Paperclip />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" side="top" sideOffset={12} className="w-56 rounded-xl p-1">
              {[
                { label: 'Rasm yoki PDF', Icon: ImageIcon, onClick: handleOpenFilePicker },
                { label: 'Joylashuv', Icon: MapPin, onClick: handleAttachLocation },
              ].map(({ label, Icon, onClick }) => (
                <button
                  key={label}
                  type="button"
                  className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium hover:bg-accent hover:text-accent-foreground"
                  onClick={onClick}
                >
                  <Icon size={18} /> {label}
                </button>
              ))}
            </PopoverContent>
          </Popover>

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
            className="max-h-[40dvh] min-h-0 flex-1 resize-none overflow-y-auto border-0 bg-transparent px-1.5 py-[9.5px] text-base/[21px] shadow-none placeholder:text-(--chat-secondary) focus-visible:ring-0 md:text-base/[21px] dark:bg-transparent"
            rows={1}
          />

          <Popover open={showTemplates} onOpenChange={setShowTemplates}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className={cn(CHAT_ICON_BUTTON, showTemplates && 'text-(--chat-accent)')}
                aria-label="Tezkor javoblar"
                title="Tezkor javoblar"
              >
                <Zap />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              side="top"
              sideOffset={12}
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

          <Popover open={showEmojis} onOpenChange={setShowEmojis}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className={cn(CHAT_ICON_BUTTON, showEmojis && 'text-(--chat-accent)')}
                aria-label={onSendFile ? 'Emoji, stiker va GIF' : 'Emoji'}
                title={onSendFile ? 'Emoji, stiker va GIF' : 'Emoji'}
              >
                <Smile />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              side="top"
              sideOffset={12}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                textareaRef.current?.focus();
              }}
              className="inbox-theme w-[min(420px,calc(100vw-1rem))] rounded-2xl border-0 bg-(--chat-panel) p-0 text-(--chat-text) shadow-xl"
            >
              <EmojiPanel
                conversationId={conversation.id}
                onEmoji={handleEmoji}
                onBackspace={handleEmojiBackspace}
                onFile={
                  onSendFile &&
                  (({ url, mediaType }) => {
                    setShowEmojis(false);
                    onSendFile(new File([], mediaType === 'animation' ? 'GIF' : 'Stiker', { type: mediaType }), url);
                  })
                }
              />
            </PopoverContent>
          </Popover>

          {onSendFile && !hasComposerContent && !sending ? (
            <Button
              type="button"
              size="icon"
              onClick={() => setIsRecording(true)}
              aria-label="Ovozli xabar yozish"
              title="Ovozli xabar yozish"
              className="ml-1 size-10 shrink-0 rounded-full bg-(--chat-accent) text-white hover:bg-(--chat-accent)/90 [&_svg]:size-5"
            >
              <Mic />
            </Button>
          ) : (
            <Button
              size="icon"
              onClick={onSend}
              disabled={!hasComposerContent || sending}
              aria-label="Yuborish"
              className="ml-1 size-10 shrink-0 rounded-full bg-(--chat-accent) text-white hover:bg-(--chat-accent)/90 [&_svg]:size-5"
            >
              {sending ? <Loader2 className="animate-spin" /> : <SendHorizontal fill="currentColor" />}
            </Button>
          )}
        </div>
        )}
      </div>
    </Dock>
  );
}

/** Oxirgi xabarlar ostida suzib turadi: atrofidagi bo'sh joy bosishni to'smaydi */
function Dock({ children }: { children: React.ReactNode }) {
  return (
    <div className="pointer-events-none sticky bottom-0 z-10 shrink-0 px-2 pt-1 pb-2 md:px-4 md:pb-4">
      <div className="mx-auto max-w-[696px]">{children}</div>
    </div>
  );
}
