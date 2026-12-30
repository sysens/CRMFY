'use client';

import React, { useState, useEffect } from 'react';
import { 
  History, 
  PlusCircle, 
  MessageSquare, 
  ArrowRight, 
  Clock, 
  Loader2,
  CheckCircle2
} from 'lucide-react';
import { getAutomationEventDetails, getAutomationEventText, isAutomationEvent } from '@/components/deals/automation/automationTimeline';
import { formatMentions } from '@/lib/shared/mentions';
import { formatUzDate } from '@/lib/shared/uz-date';
import { Button } from '@/components/ui/button';

const EVENT_LABELS: Record<string, string> = {
  'contact.created': 'Kontakt yaratildi',
  'contact.updated': 'Kontakt tahrirlandi',
  'contact.restored': 'Mijoz yana yozgani uchun savatchadan qaytarildi',
  'contact.note_created': "Kontaktga eslatma qo'shildi",
  'deal.created': 'Bitim yaratildi',
  deal_created: 'Bitim yaratildi',
  'deal.updated': 'Bitim tahrirlandi',
  'deal.stage_changed': "Bitim bosqichi o'zgardi",
  'deal.note_created': "Bitimga eslatma qo'shildi",
  'task.created': 'Vazifa yaratildi',
  'task.completed': 'Vazifa bajarildi',
  'task.reopened': 'Vazifa qayta ochildi',
  'message.received.telegram': 'Telegram xabari keldi',
  'email.opened': 'Mijoz emailni ochdi',
  'email.link_clicked': 'Mijoz emaildagi havolani ochdi',
  'document.viewed': 'Mijoz hujjatni ochdi',
  'document.recipient_signed': 'Mijoz hujjatni imzoladi',
  'document.all_signed': 'Hujjat barcha tomonlar tomonidan imzolandi',
  'payment.link_paid': "Mijoz havola orqali to'lov qildi",
  'payment.invoice_paid': "Mijoz hisobni to'ladi",
  'payment.order_paid': "Mijoz buyurtmani to'ladi",
  'qr_code.used': 'Mijoz QR kodni skanerladi',
  utel_call: "Telefon qo'ng'irog'i",
  deleted: "Savatchaga o'tkazildi",
};

const CONTACT_FIELD_LABELS: Record<string, string> = {
  name: 'Ism',
  phone: 'Telefon',
  email: 'Email',
  ownerId: "Mas'ul",
  leadSourceId: 'Manba',
  serviceTypeId: 'Xizmat turi',
  universityId: 'Universitet',
  facultyId: 'Fakultet',
  programId: 'Dastur',
  archivedAt: 'Arxiv',
  customFields: "Qo'shimcha maydonlar",
  identities: 'Messenger akkauntlari',
};

interface TimelinePayload {
  body?: string
  text?: string
  name?: string
  email?: string
  phone?: string
  toStageName?: string
  fromStageName?: string
  [key: string]: string | number | boolean | null | undefined
}

interface TimelineEvent {
  id: string;
  type: string;
  createdAt: string;
  payloadJson: TimelinePayload;
}

interface TimelineProps {
  entityType: 'contact' | 'deal';
  entityId: string;
}

export function Timeline({ entityType, entityId }: TimelineProps) {
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [loading, setLoading] = useState(true);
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
    const fetchTimeline = async () => {
      try {
        const res = await fetch(`/api/${entityType}s/${entityId}/timeline`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const nextEvents = Array.isArray(data.events)
          ? data.events
          : Array.isArray(data.timeline)
            ? data.timeline
            : [];
        setEvents(nextEvents);
      } catch (err) {
        console.error('Failed to load timeline:', err);
        setLoadFailed(true);
      } finally {
        setLoading(false);
      }
    };

    if (entityId) {
      void fetchTimeline();
    }
  }, [entityType, entityId, attempt]);

  const formatDate = (dateStr: string) => formatUzDate(dateStr, { time: true });

  const getEventIcon = (type: string) => {
    if (type.includes('note_created')) return <MessageSquare size={14} className="text-orange-500" />;
    if (type.includes('created')) return <PlusCircle size={14} className="text-green-500" />;
    if (type.includes('message.received')) return <MessageSquare size={14} className="text-orange-500" />;
    if (type.includes('stage_changed')) return <ArrowRight size={14} className="text-purple-500" />;
    if (type.includes('task')) return <CheckCircle2 size={14} className="text-amber-500" />;
    return <History size={14} className="text-neutral-500 dark:text-neutral-400" />;
  };

  const getEventText = (event: TimelineEvent) => {
    const { type } = event;
    if (EVENT_LABELS[type]) return EVENT_LABELS[type];
    if (isAutomationEvent(type)) return getAutomationEventText(type);

    // Fallback: format type string
    return type.replace(/\./g, ' ').replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
  };

  const getEventDescription = (event: TimelineEvent) => {
    const { type, payloadJson } = event;
    if (type === 'contact.note_created' || type === 'deal.note_created') {
      return payloadJson.body ? formatMentions(payloadJson.body) : null;
    }
    if (type === 'contact.updated') {
      const labels = String(payloadJson.fields ?? '').split(',').map((field) => CONTACT_FIELD_LABELS[field]).filter(Boolean);
      return labels.length > 0 ? `O'zgargan maydonlar: ${labels.join(', ')}` : "Qo'shimcha maydonlar saqlandi";
    }
    if (type === 'message.received.telegram') {
      return payloadJson.text || null;
    }
    if (payloadJson.fromStageName && payloadJson.toStageName) {
      return `${payloadJson.fromStageName} → ${payloadJson.toStageName}`;
    }
    if (type === 'utel_call') {
      const direction = payloadJson.direction === 'outgoing' ? 'Chiquvchi' : 'Kiruvchi';
      return ['answered', 'ended'].includes(String(payloadJson.status)) ? direction : `${direction}, javob berilmagan`;
    }
    return null;
  };

  const getPayloadEntries = (payloadJson: TimelinePayload) => {
    const labelMap: Record<string, string> = {
      name: 'Ism',
      email: 'Email',
      phone: 'Telefon',
      fromStageName: 'Oldingi bosqich',
      toStageName: 'Yangi bosqich',
      body: 'Matn',
      text: 'Matn',
      title: 'Nomi',
      taskTitle: 'Vazifa',
      targetUrl: 'Havola',
    };

    // Qolgan kalitlar (stageId, taskId, via...) texnik ma'lumot
    return Object.entries(payloadJson)
      .filter(([key, value]) => key in labelMap && value !== null && value !== undefined && String(value).trim().length > 0)
      .map(([key, value]) => ({
        key,
        label: labelMap[key],
        value: String(value),
      }));
  };

  return (
    <div className="min-w-0 space-y-4">
      <div className="relative min-w-0 space-y-6 pl-4 before:absolute before:bottom-2 before:left-6 before:top-2 before:w-px before:bg-border">
        {loading && events.length === 0 ? (
          <div className="flex justify-center p-4">
            <Loader2 size={24} className="animate-spin text-neutral-500 dark:text-neutral-400" />
          </div>
        ) : loadFailed && events.length === 0 ? (
          <div role="alert" className="py-8 text-center text-neutral-500 dark:text-neutral-400">
            <p className="text-sm">Tarixni yuklab bo&apos;lmadi</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => setAttempt((count) => count + 1)}>
              Qayta urinish
            </Button>
          </div>
        ) : events.length === 0 ? (
          <div className="text-center py-8 text-neutral-500 dark:text-neutral-400">
            <History size={32} className="mx-auto mb-2 opacity-20" />
            <p className="text-sm">Tarix hali bo&apos;sh</p>
          </div>
        ) : (
          events.map((event) => {
            const description = getEventDescription(event);
            const payloadEntries = description
              ? []
              : isAutomationEvent(event.type)
                ? getAutomationEventDetails(event.payloadJson)
                : getPayloadEntries(event.payloadJson);
            return (
              <div key={event.id} className="relative min-w-0 pl-8">
                <div className="absolute left-[-1.15rem] top-1 w-6 h-6 rounded-full bg-neutral-50 dark:bg-neutral-900 border border-border flex items-center justify-center z-10 shadow-sm">
                  {getEventIcon(event.type)}
                </div>
                <div className="min-w-0">
                  <div className="mb-1 flex min-w-0 flex-wrap items-baseline justify-between gap-2">
                    <p className="min-w-0 flex-1 break-words text-sm font-medium text-neutral-950 dark:text-neutral-50">
                      {getEventText(event)}
                    </p>
                    <span className="shrink-0 text-[10px] text-neutral-500 dark:text-neutral-400 flex items-center gap-1">
                      <Clock size={10} />
                      {formatDate(event.createdAt)}
                    </span>
                  </div>
                  {description ? (
                    <div className="mt-1 break-words rounded border border-border bg-neutral-200 dark:bg-neutral-800 p-2 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
                      {description}
                    </div>
                  ) : payloadEntries.length > 0 && (
                    <div className="mt-1 space-y-1 rounded border border-border/50 bg-neutral-200/50 dark:bg-neutral-800/50 p-3 text-xs text-neutral-500 dark:text-neutral-400">
                      {payloadEntries.map((entry) => (
                        <div key={`${event.id}-${entry.key}`} className="min-w-0 break-words">
                          <span className="font-medium text-neutral-950 dark:text-neutral-50/90">{entry.label}:</span>{' '}
                          {entry.key === 'publicUrl' && /^(https?:\/)?\//.test(entry.value) ? (
                            <a
                              href={entry.value}
                              target="_blank"
                              rel="noreferrer"
                              className="break-all text-primary underline underline-offset-2"
                            >
                              {entry.value}
                            </a>
                          ) : (
                            <span>{entry.value}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
