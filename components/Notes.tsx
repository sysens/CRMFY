'use client';

import React, { useState, useEffect, useId, useRef } from 'react';
import { Send, User, Clock, Loader2, MessageSquare } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MemberPicker } from '@/components/ui/MemberPicker';
import { Textarea } from './ui/textarea';
import { toast } from 'sonner';
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf';
import { addMention, encodeMentions, formatMentions, type MentionedMember } from '@/lib/shared/mentions';
import { formatUzDate } from '@/lib/shared/uz-date';

/** Serverdagi chegara: app/api/{contacts,deals,leads}/[id]/notes */
const MAX_NOTE_LENGTH = 10000;

interface Note {
  id: string;
  body: string;
  createdAt: string;
  author: {
    id: string;
    name: string | null;
    email: string;
  };
}

interface NotesProps {
  entityType: 'contact' | 'deal' | 'lead';
  entityId: string;
  /** Yozuvni tahrirlash huquqi: server eslatmani faqat shu huquq bilan qabul qiladi */
  canAdd?: boolean;
  onAdded?: () => void;
}

export function Notes({ entityType, entityId, canAdd = true, onAdded }: NotesProps) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [body, setBody] = useState('');
  const [mentionMember, setMentionMember] = useState<{ id: string; name: string | null } | null>(null);
  const mentionedRef = useRef<MentionedMember[]>([]);
  const mentionId = useId();
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const [attempt, setAttempt] = useState(0);

  const requestKey = `${entityType}/${entityId}#${attempt}`;
  const [prevRequestKey, setPrevRequestKey] = useState(requestKey);
  if (requestKey !== prevRequestKey) {
    setPrevRequestKey(requestKey);
    setLoading(true);
    setLoadFailed(false);
  }

  useEffect(() => {
    const fetchNotes = async () => {
      try {
        const res = await fetch(`/api/${entityType}s/${entityId}/notes`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        setNotes(data.notes || []);
      } catch (err) {
        console.error('Failed to load notes:', err);
        setLoadFailed(true);
      } finally {
        setLoading(false);
      }
    };

    if (entityId) {
      void fetchNotes();
    }
  }, [entityType, entityId, attempt]);

  const handleAddNote = async () => {
    if (!body.trim() || sending) return;
    const encodedBody = encodeMentions(body.trim(), mentionedRef.current);
    if (encodedBody.length > MAX_NOTE_LENGTH) {
      toast.error(`Eslatma ${MAX_NOTE_LENGTH} belgidan oshmasligi kerak`);
      return;
    }
    setSending(true);
    try {
      const res = await fetchWithCsrf(`/api/${entityType}s/${entityId}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: encodedBody }),
      });
      if (res.ok) {
        const data = await res.json();
        setNotes(prev => [data.note, ...prev]);
        setBody('');
        mentionedRef.current = [];
        onAdded?.();
      } else {
        toast.error(res.status === 403 ? "Sizda eslatma qo'shish huquqi yo'q" : 'Eslatma saqlanmadi');
      }
    } catch (err) {
      console.error('Failed to add note:', err);
      toast.error('Eslatma saqlanmadi');
    } finally {
      setSending(false);
    }
  };

  const handleMentionMember = (member: { id: string; name: string | null } | null) => {
    setMentionMember(null);
    if (!member) return;

    const label = member.name?.trim() || 'Xodim';
    mentionedRef.current = addMention(mentionedRef.current, body, { id: member.id, name: label });
    setBody((current) => {
      const separator = current.length > 0 && !current.endsWith(' ') ? ' ' : '';
      return `${current}${separator}@${label} `;
    });
  };

  const formatDate = (dateStr: string) => formatUzDate(dateStr, { time: true });

  return (
    <div className="space-y-4">
      {canAdd && (
      <>
      <div className="space-y-2">
          <label htmlFor={mentionId} className="sr-only">Xodimni belgilash</label>
          <MemberPicker
            id={mentionId}
            value={mentionMember}
            onChange={handleMentionMember}
            placeholder="@ xodimni belgilang"
            purpose="mentions"
            className="max-w-xs"
          />
      </div>
      <div className="relative">
          <Textarea
            aria-label="Eslatma matni"
            placeholder="Eslatma yozing..."
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="min-h-25 bg-neutral-50 dark:bg-neutral-900 border-border focus:ring-primary pr-12"
          />
          <Button 
            size="icon" 
            className="absolute bottom-2 right-2 h-8 w-8 shadow-sm"
            onClick={handleAddNote}
            disabled={!body.trim() || sending}
            aria-label="Eslatmani saqlash"
          >
            {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
          </Button>
        </div>
      </>
      )}

        <div className="space-y-3 max-h-100 overflow-y-auto pr-2">
          {loading && notes.length === 0 ? (
            <div className="flex justify-center p-4">
              <Loader2 size={24} className="animate-spin text-neutral-500 dark:text-neutral-400" />
            </div>
          ) : loadFailed && notes.length === 0 ? (
            <div role="alert" className="py-8 text-center text-neutral-500 dark:text-neutral-400">
              <p className="text-sm">Eslatmalarni yuklab bo&apos;lmadi</p>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => setAttempt((count) => count + 1)}>
                Qayta urinish
              </Button>
            </div>
          ) : notes.length === 0 ? (
            <div className="text-center py-8 text-neutral-500 dark:text-neutral-400">
              <MessageSquare size={32} className="mx-auto mb-2 opacity-20" />
              <p className="text-sm">Hali eslatmalar yo&apos;q</p>
            </div>
          ) : (
            notes.map((note) => (
              <div key={note.id} className="bg-neutral-200 dark:bg-neutral-800 border border-border rounded-lg p-3 shadow-sm">
                <div className="flex justify-between items-start mb-2">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-full bg-secondary flex items-center justify-center text-secondary-foreground">
                      <User size={12} />
                    </div>
                    <span className="text-xs font-semibold text-neutral-950 dark:text-neutral-50">
                      {note.author.name || note.author.email}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 text-[10px] text-neutral-500 dark:text-neutral-400">
                    <Clock size={10} />
                    <span>{formatDate(note.createdAt)}</span>
                  </div>
                </div>
                <p className="text-sm text-neutral-950 dark:text-neutral-50 whitespace-pre-wrap leading-relaxed">
                  {formatMentions(note.body)}
                </p>
              </div>
            ))
          )}
      </div>
    </div>
  );
}
