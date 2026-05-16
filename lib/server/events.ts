import { TimelineEntityType } from "@/lib/shared/prisma-enums";
import type { InputJsonValue } from "@prisma/client/runtime/library";
import { prisma } from './db';
import { redis } from './redis';
import { logger } from './logger';
import { createQueue } from "./queue";

export const EVENTS = {
  NOTIFICATION: 'notification',
  NEW_LEAD: 'new_lead',
  TASK_REMINDER: 'task_reminder',
  NEW_MESSAGE: 'new_message',
  CONVERSATION_UPDATED: 'conversation_updated',
  DEAL_UPDATED: 'deal_updated',
  CONTACT_UPDATED: 'contact_updated',
};

export const APP_EVENTS_QUEUE = 'app-events';

export interface TimelineEventInput {
  workspaceId: string;
  entityType: TimelineEntityType;
  entityId: string;
  type: string;
  payload?: Record<string, unknown>;
}

export interface AppEvent {
  name: string;
  workspaceId: string;
  entityType: TimelineEntityType;
  entityId: string;
  payload?: Record<string, unknown>;
  timestamp?: number;
}

type QueuedAppEvent = AppEvent & {
  skipTimelineRecord?: boolean;
  [key: string]: unknown;
};

const EVENT_CHANNEL_PREFIX = 'events:workspace:';
const EVENT_TTL = 60;
const appEventsQueue = createQueue<QueuedAppEvent>(APP_EVENTS_QUEUE);
const QUEUED_APP_EVENT_NAMES = new Set([
  "deal.created",
  "deal.stage_changed",
  "deal.field_changed",
  "deal.owner_changed",
  "lead.created",
  "application.status_changed",
  "visa.status_changed",
  "deadline.approaching",
  "message.received",
  "call.inbound",
  "call.outbound",
  "call.missed",
  "feedback_form.submitted",
  "chat.accepted",
  "chat.accept_timeout",
  "email.opened",
  "email.link_clicked",
  "email.inbound",
  "email.outbound_sent",
  "task.status_changed",
  "document.sender_signed",
  "document.recipient_signed",
  "document.all_signed",
  "document.viewed",
  "document.created",
  "payment.invoice_paid",
  "payment.order_paid",
  "payment.link_paid",
  "delivery.status_changed",
  "delivery.order_delivered",
  "qr_code.used",
  "resource.reserved",
  "crm_form.submitted",
  "customer_meeting.recorded",
  "customer.returning",
]);

function shouldQueueAppEvent(event: AppEvent): boolean {
  return QUEUED_APP_EVENT_NAMES.has(event.name);
}

type EventEmitFailureMode = "log" | "throw";
type EventEmitTaskResult = number | string | object | null | void;

async function emitEventInternal(event: AppEvent, failureMode: EventEmitFailureMode): Promise<void> {
  const channel = `${EVENT_CHANNEL_PREFIX}${event.workspaceId}`;
  const eventData = {
    ...event,
    timestamp: event.timestamp ?? Date.now(),
  };

  try {
    const recentKey = `recent:${channel}`;
    const serialized = JSON.stringify(eventData);

    // Redis publish + recent buffer + (agar kerak) queue add — barchasini parallel
    // ishlatamiz. Ilgari 4 ta sequential round-trip latency'ni keskin oshirar edi.
    const tasks: Array<Promise<EventEmitTaskResult>> = [
      redis.publish(channel, serialized),
      redis.lpush(recentKey, serialized),
      redis.ltrim(recentKey, 0, 99),
      redis.expire(recentKey, EVENT_TTL),
    ];
    let queueTaskIndex: number | null = null;

    if (shouldQueueAppEvent(event)) {
      queueTaskIndex = tasks.length;
      tasks.push(
        appEventsQueue.add(event.name, {
          ...eventData,
          skipTimelineRecord: true,
        })
      );
    }

    const results = await Promise.allSettled(tasks);
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    const queueFailed =
      queueTaskIndex !== null && results[queueTaskIndex]?.status === "rejected";
    if (failed.length > 0) {
      logger.error(
        {
          event: event.name,
          workspaceId: event.workspaceId,
          failedCount: failed.length,
          reasons: failed.map((f) => (f.reason instanceof Error ? f.reason.message : String(f.reason))),
        },
        'Event emit partial failure'
      );
      if (failureMode === "throw" && queueFailed) {
        throw new Error(`Event emit failed: ${event.name}`)
      }
    } else {
      logger.debug({ event: event.name, workspaceId: event.workspaceId }, 'Event emitted via Redis');
    }
  } catch (error) {
    logger.error({ err: error, event: event.name }, 'Failed to emit event via Redis');
    if (failureMode === "throw") {
      throw error
    }
  }
}

export async function emitEvent(event: AppEvent): Promise<void> {
  await emitEventInternal(event, "log")
}

export async function emitEventOrThrow(event: AppEvent): Promise<void> {
  await emitEventInternal(event, "throw")
}

export async function getRecentEvents(workspaceId: string, limit: number = 10): Promise<AppEvent[]> {
  const channel = `${EVENT_CHANNEL_PREFIX}${workspaceId}`;
  const recentKey = `recent:${channel}`;
  
  try {
    const events = await redis.lrange(recentKey, 0, limit - 1);
    return events.map(e => {
      try {
        return typeof e === 'string' ? JSON.parse(e) : e;
      } catch {
        return null;
      }
    }).filter(Boolean) as AppEvent[];
  } catch (error) {
    logger.error({ err: error }, 'Failed to get recent events');
    return [];
  }
}

export function getEventChannel(workspaceId: string): string {
  return `${EVENT_CHANNEL_PREFIX}${workspaceId}`;
}

export async function recordTimelineEvent(input: TimelineEventInput) {
  try {
    const event = await prisma.timelineEvent.create({
      data: {
        workspaceId: input.workspaceId,
        entityType: input.entityType,
        entityId: input.entityId,
        type: input.type,
        payloadJson: (input.payload || {}) as InputJsonValue,
      },
    });

    await emitEvent({
      name: 'timeline_event',
      workspaceId: input.workspaceId,
      entityType: input.entityType,
      entityId: input.entityId,
      payload: { timelineEventId: event.id, type: input.type },
    });

    return event;
  } catch (error) {
    logger.error({ err: error }, 'Failed to record timeline event');
    return null;
  }
}

export async function emitNotification(
  workspaceId: string,
  notification: {
    title: string;
    message: string;
    type: 'info' | 'success' | 'warning' | 'error';
    entityType?: TimelineEntityType;
    entityId?: string;
  }
): Promise<void> {
  await emitEvent({
    name: EVENTS.NOTIFICATION,
    workspaceId,
    entityType: notification.entityType ?? TimelineEntityType.contact,
    entityId: notification.entityId ?? 'system',
    payload: {
      title: notification.title,
      message: notification.message,
      type: notification.type,
    },
  });
}

export async function emitNewMessage(
  workspaceId: string,
  conversationId: string,
  messageId: string,
  preview: string
): Promise<void> {
  await emitEvent({
    name: EVENTS.NEW_MESSAGE,
    workspaceId,
    entityType: TimelineEntityType.conversation,
    entityId: conversationId,
    payload: { messageId, preview: preview.substring(0, 100) },
  });
}

export async function emitConversationUpdated(
  workspaceId: string,
  conversationId: string,
  changes: Record<string, unknown>
): Promise<void> {
  await emitEvent({
    name: EVENTS.CONVERSATION_UPDATED,
    workspaceId,
    entityType: TimelineEntityType.conversation,
    entityId: conversationId,
    payload: changes,
  });
}

export const eventEmitter = {
  emit: emitEvent,
  on: (_event: string, _callback: (data: unknown) => void) => {
  },
  off: (_event: string, _callback: (data: unknown) => void) => {
  },
};
