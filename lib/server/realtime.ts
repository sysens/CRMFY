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

interface RealtimeTraceMeta {
  traceId: string
  workspaceId: string
  eventType: string
  emittedAt: number
  sourceTs?: number
}

interface RealtimePayloadWithTrace extends Record<string, unknown> {
  __rt: RealtimeTraceMeta
}

const CHANNEL_PREFIX = 'realtime:workspace:'
const RECENT_EVENTS_TTL = 300
const SLOW_PUSHER_BROADCAST_MS = 500
const SLOW_REALTIME_TOTAL_MS = 900

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function extractSourceTs(payload?: Record<string, unknown>): number | undefined {
  if (!payload) return undefined

  const directSourceTs = payload.sourceTs
  if (typeof directSourceTs === "number" && Number.isFinite(directSourceTs)) {
    return directSourceTs
  }

  const existingTrace = payload.__rt
  if (isRecord(existingTrace)) {
    const traceSourceTs = existingTrace.sourceTs
    if (typeof traceSourceTs === "number" && Number.isFinite(traceSourceTs)) {
      return traceSourceTs
    }
  }

  return undefined
}

function createTraceMeta(
  workspaceId: string,
  eventType: string,
  sourceTs?: number
): RealtimeTraceMeta {
  const emittedAt = Date.now()
  const traceSuffix = Math.random().toString(36).slice(2, 10)

  return {
    traceId: `rt-${emittedAt}-${traceSuffix}`,
    workspaceId,
    eventType,
    emittedAt,
    sourceTs,
  }
}

function withTracePayload(
  workspaceId: string,
  event: RealtimeEvent
): RealtimePayloadWithTrace {
  const basePayload = event.payload ?? {}
  const traceMeta = createTraceMeta(
    workspaceId,
    event.type,
    extractSourceTs(basePayload)
  )

  return {
    ...basePayload,
    __rt: traceMeta,
  }
}

export async function broadcastToWorkspace(
  workspaceId: string, 
  event: RealtimeEvent
): Promise<void> {
  const startedAt = Date.now()
  const eventWithTs = { ...event, ts: event.ts ?? startedAt }
  const payloadWithTrace = withTracePayload(workspaceId, eventWithTs)

  try {
    const pusherStartedAt = Date.now()
    await pusherBroadcast(workspaceId, event.type, payloadWithTrace)
    const pusherLatencyMs = Date.now() - pusherStartedAt

    const channel = `${CHANNEL_PREFIX}${workspaceId}`
    const recentKey = `recent:${channel}`
    await redis.lpush(recentKey, JSON.stringify({ ...eventWithTs, payload: payloadWithTrace }))
    await redis.ltrim(recentKey, 0, 99)
    await redis.expire(recentKey, RECENT_EVENTS_TTL)

    const totalLatencyMs = Date.now() - startedAt
    const sourceToEmitMs =
      typeof payloadWithTrace.__rt.sourceTs === "number"
        ? payloadWithTrace.__rt.emittedAt - payloadWithTrace.__rt.sourceTs
        : undefined

    const logData = {
      event: event.type,
      workspaceId,
      traceId: payloadWithTrace.__rt.traceId,
      pusherLatencyMs,
      totalLatencyMs,
      sourceToEmitMs,
    }

    if (pusherLatencyMs >= SLOW_PUSHER_BROADCAST_MS || totalLatencyMs >= SLOW_REALTIME_TOTAL_MS) {
      logger.warn(logData, "Realtime broadcast slow")
    } else {
      logger.debug(logData, "Event broadcasted via Pusher")
    }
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
