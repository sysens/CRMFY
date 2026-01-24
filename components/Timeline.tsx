'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { 
  History, 
  PlusCircle, 
  MessageSquare, 
  UserPlus, 
  ArrowRight, 
  Clock, 
  Loader2,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface TimelinePayload {
  body?: string
  text?: string
  toStageName?: string
  fromStageName?: string
  [key: string]: string | undefined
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
        setEvents(data.events || []);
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
    if (type.includes('note_created')) return <MessageSquare size={14} className="text-blue-500" />;
    if (type.includes('created')) return <PlusCircle size={14} className="text-green-500" />;
    if (type.includes('message.received')) return <MessageSquare size={14} className="text-sky-500" />;
    if (type.includes('stage_changed')) return <ArrowRight size={14} className="text-purple-500" />;
    if (type.includes('task')) return <CheckCircle2 size={14} className="text-amber-500" />;
    return <History size={14} className="text-muted-foreground" />;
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

  return (
    <div className="space-y-4">
      <div className="relative pl-4 space-y-6 before:absolute before:left-6 before:top-2 before:bottom-2 before:w-px before:bg-border">
        {loading && events.length === 0 ? (
          <div className="flex justify-center p-4">
            <Loader2 size={24} className="animate-spin text-muted-foreground" />
          </div>
        ) : events.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            <History size={32} className="mx-auto mb-2 opacity-20" />
            <p className="text-sm">No activity recorded</p>
          </div>
        ) : (
          events.map((event) => {
            const description = getEventDescription(event);
            return (
              <div key={event.id} className="relative pl-8">
                <div className="absolute left-[-1.15rem] top-1 w-6 h-6 rounded-full bg-card border border-border flex items-center justify-center z-10 shadow-sm">
                  {getEventIcon(event.type)}
                </div>
                <div>
                  <div className="flex justify-between items-baseline mb-1">
                    <p className="text-sm font-medium text-foreground">
                      {getEventText(event)}
                    </p>
                    <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                      <Clock size={10} />
                      {formatDate(event.createdAt)}
                    </span>
                  </div>
                  {description ? (
                    <div className="text-xs text-muted-foreground bg-muted rounded p-2 mt-1 border border-border leading-relaxed">
                      {description}
                    </div>
                  ) : event.payloadJson && Object.keys(event.payloadJson).length > 0 && (
                    <div className="text-xs text-muted-foreground bg-muted/50 rounded p-2 mt-1 border border-border/50 italic truncate">
                      {JSON.stringify(event.payloadJson)}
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
