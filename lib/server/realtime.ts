import { redis } from "./redis"
import { logger } from "./logger"
import { invalidateConversationsCache } from "./cache/workspace-cache"
import { broadcastToWorkspace as pusherBroadcast, broadcastToUsers as pusherBroadcastToUsers } from "./pusher"
import {
  extractRealtimeConversationIds,
  isBlockedConversationMessage,
  resolveConversationAudienceUserIds,
  shouldFanOutInboxEventToUsers,
} from "./inbox/realtime-recipients"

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

/**
 * Load-test paytida Pusher/Redis fan-out'ni o'chirib, sof DB ingestion tezligini
 * o'lchash uchun escape hatch. Faqat `LOAD_TEST_SKIP_REALTIME=true` bo'lganda yoqiladi.
 * Production'da hech qachon yoqilmasligi kerak — UI realtime yangilanmaydi.
 */
function shouldSkipRealtimeForLoadTest(): boolean {
  return process.env.LOAD_TEST_SKIP_REALTIME === "true"
}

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

/**
 * Inbox eventlari faqat workspace kanaliga borardi — u kanalga esa faqat
 * `inbox:view_all` egalari obuna bo'la oladi. Natijada operatorlar (biriktirilgan,
 * kanal egasi/a'zosi, centralized rejimda lid/kontakt egasi) realtime olmasdi.
 * Endi eventni suhbat auditoriyasining private-user kanallariga ham yuboramiz.
 * Bir xil `__rt.traceId` bilan yuboriladi — mijoz ikki kanaldan kelgan nusxani
 * dedupe qiladi.
 */
async function fanOutInboxEventToUsers(
  workspaceId: string,
  eventType: string,
  payloadWithTrace: RealtimePayloadWithTrace
): Promise<void> {
  if (!shouldFanOutInboxEventToUsers(eventType)) return

  const conversationIds = extractRealtimeConversationIds(payloadWithTrace)
  if (conversationIds.length === 0) return

  const userIds = await resolveConversationAudienceUserIds(workspaceId, conversationIds)
  if (userIds.length === 0) return

  await pusherBroadcastToUsers(userIds, eventType, payloadWithTrace)
}

export async function broadcastToWorkspace(
  workspaceId: string,
  event: RealtimeEvent
): Promise<void> {
  if (shouldSkipRealtimeForLoadTest()) {
    logger.debug({ event: event.type, workspaceId }, "Realtime broadcast skipped (LOAD_TEST_SKIP_REALTIME)")
    return
  }

  const startedAt = Date.now()
  const eventWithTs = { ...event, ts: event.ts ?? startedAt }
  const payloadWithTrace = withTracePayload(workspaceId, eventWithTs)

  try {
    if (await isBlockedConversationMessage(workspaceId, event.type, event.payload)) payloadWithTrace.muted = true

    // Eventni olgan mijoz ro'yxatni darhol qayta so'raydi: eski kesh undan oldin o'chirilgan bo'lishi shart.
    if (shouldFanOutInboxEventToUsers(event.type)) await invalidateConversationsCache(workspaceId)

    const channel = `${CHANNEL_PREFIX}${workspaceId}`
    const recentKey = `recent:${channel}`
    const serialized = JSON.stringify({ ...eventWithTs, payload: payloadWithTrace })

    // Pusher fan-out va Redis recent-events buffer'ini parallel ishlatamiz.
    // Ilgari sequential bo'lib ~3 ta network round-trip qo'shar edi; endi bitta
    // eng sekin bog'liqlikga bog'liq.
    const pusherStartedAt = Date.now()
    const [pusherResult, , , , userFanOutResult] = await Promise.allSettled([
      pusherBroadcast(workspaceId, event.type, payloadWithTrace),
      redis.lpush(recentKey, serialized),
      redis.ltrim(recentKey, 0, 99),
      redis.expire(recentKey, RECENT_EVENTS_TTL),
      fanOutInboxEventToUsers(workspaceId, event.type, payloadWithTrace),
    ])
    const pusherLatencyMs = Date.now() - pusherStartedAt

    if (pusherResult.status === "rejected") {
      logger.error(
        { err: pusherResult.reason, workspaceId, event: event.type },
        "Pusher broadcast failed"
      )
    }
    if (userFanOutResult?.status === "rejected") {
      logger.warn(
        { err: userFanOutResult.reason, workspaceId, event: event.type },
        "Inbox user-channel fan-out failed"
      )
    }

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
