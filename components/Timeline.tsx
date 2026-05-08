'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { 
  History, 
  PlusCircle, 
  MessageSquare, 
  ArrowRight, 
  Clock, 
  Loader2,
  CheckCircle2
} from 'lucide-react';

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

  const fetchTimeline = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/${entityType}s/${entityId}/timeline`);
      if (res.ok) {
        const data = await res.json();
        const nextEvents = Array.isArray(data.events)
          ? data.events
          : Array.isArray(data.timeline)
            ? data.timeline
            : [];
        setEvents(nextEvents);
      }
    } catch (err) {
      console.error('Failed to load timeline:', err);
    } finally {
      setLoading(false);
    }
  }, [entityType, entityId]);

  useEffect(() => {
    if (entityId) {
      fetchTimeline();
    }
  }, [entityId, fetchTimeline]);

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const getEventIcon = (type: string) => {
    if (type.includes('note_created')) return <MessageSquare size={14} className="text-orange-500" />;
    if (type.includes('created')) return <PlusCircle size={14} className="text-green-500" />;
    if (type.includes('message.received')) return <MessageSquare size={14} className="text-orange-500" />;
    if (type.includes('stage_changed')) return <ArrowRight size={14} className="text-purple-500" />;
    if (type.includes('task')) return <CheckCircle2 size={14} className="text-amber-500" />;
    return <History size={14} className="text-neutral-500 dark:text-neutral-400" />;
  };

  const getEventText = (event: TimelineEvent) => {
    const { type, payloadJson } = event;
    if (type === 'contact.note_created') return 'Added a note to contact';
    if (type === 'deal.note_created') return 'Added a note to deal';
    if (type === 'deal.created') return 'Deal created';
    if (type === 'contact.created') return 'Contact created';
    if (type === 'deal.stage_changed') {
      return `Moved deal to ${payloadJson.toStageName || 'new stage'}`;
    }
    if (type === 'message.received.telegram') return 'Received a Telegram message';
    
    // Fallback: format type string
    return type.replace(/\./g, ' ').replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
  };

  const getEventDescription = (event: TimelineEvent) => {
    const { type, payloadJson } = event;
    if (type === 'contact.note_created' || type === 'deal.note_created') {
      return payloadJson.body || 'New note added';
    }
    if (type === 'message.received.telegram') {
      return payloadJson.text || 'New Telegram message received';
    }
    if (type === 'deal.stage_changed') {
      return `From ${payloadJson.fromStageName || 'Unknown'} to ${payloadJson.toStageName || 'Unknown'}`;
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
    };

    return Object.entries(payloadJson)
      .filter(([, value]) => value !== null && value !== undefined && String(value).trim().length > 0)
      .map(([key, value]) => ({
        key,
        label: labelMap[key] ?? key,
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
        ) : events.length === 0 ? (
          <div className="text-center py-8 text-neutral-500 dark:text-neutral-400">
            <History size={32} className="mx-auto mb-2 opacity-20" />
            <p className="text-sm">No activity recorded</p>
          </div>
        ) : (
          events.map((event) => {
            const description = getEventDescription(event);
            const payloadEntries = description ? [] : getPayloadEntries(event.payloadJson);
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
                          <span>{entry.value}</span>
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
