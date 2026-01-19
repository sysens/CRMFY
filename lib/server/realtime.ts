import { redis } from "./redis"
import { logger } from "./logger"
import { broadcastToWorkspace as pusherBroadcast } from "./pusher"

export type RealtimeEventType = 
  | 'new_message'
  | 'conversation_updated'
  | 'deal_updated'
  | 'contact_updated'
  | 'notification'
  | 'task_reminder'
  | 'ready'
  | 'automation.error'

export interface RealtimeEvent {
  type: string
  payload?: Record<string, unknown>
  ts?: number
}

const CHANNEL_PREFIX = 'realtime:workspace:'
const RECENT_EVENTS_TTL = 300

export async function broadcastToWorkspace(
  workspaceId: string, 
  event: RealtimeEvent
): Promise<void> {
  const eventWithTs = { ...event, ts: event.ts ?? Date.now() }

  try {
    await pusherBroadcast(workspaceId, event.type, eventWithTs.payload || {}, { immediate: true })

    const channel = `${CHANNEL_PREFIX}${workspaceId}`
    const recentKey = `recent:${channel}`
    await redis.lpush(recentKey, JSON.stringify(eventWithTs))
    await redis.ltrim(recentKey, 0, 99)
    await redis.expire(recentKey, RECENT_EVENTS_TTL)
    
    logger.debug({ event: event.type, workspaceId }, 'Event broadcasted via Pusher')
  } catch (error) {
    logger.error({ err: error, workspaceId, event: event.type }, 'Failed to broadcast event')
  }
}

export async function getRecentEvents(workspaceId: string, limit: number = 10): Promise<RealtimeEvent[]> {
  const channel = `${CHANNEL_PREFIX}${workspaceId}`
  const recentKey = `recent:${channel}`
  
  try {
    const events = await redis.lrange(recentKey, 0, limit - 1)
    return events.map(e => {
      try {
        return typeof e === 'string' ? JSON.parse(e) : e
      } catch {
        return null
      }
    }).filter(Boolean) as RealtimeEvent[]
  } catch (error) {
    logger.error({ err: error }, 'Failed to get recent events')
    return []
  }
}

export async function broadcastNewMessage(
  workspaceId: string,
  conversationId: string,
  messageId: string,
  preview: string
): Promise<void> {
  await broadcastToWorkspace(workspaceId, {
    type: 'new_message',
    payload: { conversationId, messageId, preview: preview.substring(0, 100) },
  })
}

export async function broadcastConversationUpdated(
  workspaceId: string,
  conversationId: string,
  changes: Record<string, unknown>
): Promise<void> {
  await broadcastToWorkspace(workspaceId, {
    type: 'conversation_updated',
    payload: { conversationId, ...changes },
  })
}

export async function broadcastNotification(
  workspaceId: string,
  notification: {
    title: string
    message: string
    type: 'info' | 'success' | 'warning' | 'error'
    entityId?: string
  }
): Promise<void> {
  await broadcastToWorkspace(workspaceId, {
    type: 'notification',
    payload: notification,
  })
}

export async function broadcastDealUpdated(
  workspaceId: string,
  dealId: string,
  changes: Record<string, unknown>
): Promise<void> {
  await broadcastToWorkspace(workspaceId, {
    type: 'deal_updated',
    payload: { dealId, ...changes },
  })
}

export async function broadcastContactUpdated(
  workspaceId: string,
  contactId: string,
  changes: Record<string, unknown>
): Promise<void> {
  await broadcastToWorkspace(workspaceId, {
    type: 'contact_updated',
    payload: { contactId, ...changes },
  })
}

export async function broadcastRealtime(
  workspaceId: string,
  event: RealtimeEvent
): Promise<void> {
  await broadcastToWorkspace(workspaceId, event)
}

export function subscribeWorkspace(_workspaceId: string): void {
}

export function unsubscribeWorkspace(_workspaceId: string): void {
}

/**
 * @deprecated SSE is deprecated. Use Pusher client instead.
 */
export function createSSEStream(_workspaceId: string): { 
  response: Response
  dispose: () => void 
} {
  return {
    response: new Response(JSON.stringify({ error: 'SSE is deprecated. Use Pusher.' }), {
      status: 410,
      headers: { 'Content-Type': 'application/json' }
    }),
    dispose: () => {},
  }
}
