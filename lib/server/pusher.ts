import Pusher from "pusher"
import { redis } from "./redis"
import { logger } from "./logger"

let pusherInstance: Pusher | null = null
let pusherAvailable = true
let lastPusherError: number = 0
const PUSHER_RETRY_DELAY = 30000

interface FailedEvent {
  channel: string
  event: string
  data: unknown
  timestamp: number
  retries: number
}

const FAILED_EVENTS_KEY = "pusher:failed_events"
const MAX_RETRIES = 3

function handlePusherError(err: unknown): void {
  pusherAvailable = false
  lastPusherError = Date.now()
  logger.error({ err }, "Pusher error - entering fallback mode")
}

async function queueFailedEvent(event: FailedEvent): Promise<void> {
  try {
    await redis.lpush(FAILED_EVENTS_KEY, JSON.stringify(event))
    await redis.ltrim(FAILED_EVENTS_KEY, 0, 999)
  } catch (err) {
    logger.error({ err }, "Failed to queue Pusher event")
  }
}

export async function retryFailedEvents(): Promise<{ processed: number; failed: number }> {
  const pusher = getPusher()
  if (!pusher) return { processed: 0, failed: 0 }

  let processed = 0
  let failed = 0

  try {
    const events = await redis.lrange(FAILED_EVENTS_KEY, 0, 49)
    if (events.length === 0) return { processed: 0, failed: 0 }

    await redis.ltrim(FAILED_EVENTS_KEY, events.length, -1)

    for (const eventStr of events) {
      try {
        const event: FailedEvent = JSON.parse(eventStr as string)
        
        if (event.retries >= MAX_RETRIES) {
          failed++
          continue
        }

        await pusher.trigger(event.channel, event.event, event.data)
        processed++
        pusherAvailable = true
      } catch (err) {
        const event: FailedEvent = JSON.parse(eventStr as string)
        event.retries++
        await queueFailedEvent(event)
        failed++
      }
    }
  } catch (err) {
    logger.error({ err }, "Failed to process Pusher retry queue")
  }

  return { processed, failed }
}

export function isPusherAvailable(): boolean {
  return pusherAvailable
}

function getPusher(): Pusher | null {
  if (pusherInstance) return pusherInstance

  const appId = process.env.PUSHER_APP_ID
  const key = process.env.NEXT_PUBLIC_PUSHER_KEY
  const secret = process.env.PUSHER_SECRET
  const cluster = process.env.NEXT_PUBLIC_PUSHER_CLUSTER

  if (!appId || !key || !secret || !cluster) {
    return null
  }

  pusherInstance = new Pusher({
    appId,
    key,
    secret,
    cluster,
    useTLS: true,
  })

  return pusherInstance
}

export function getPusherServer(): Pusher | null {
  return getPusher()
}

interface BatchedEvent {
  channel: string
  event: string
  data: unknown
  timestamp: number
}

interface EventBatcher {
  events: Map<string, BatchedEvent[]>
  timer: NodeJS.Timeout | null
  batchSize: number
  batchDelayMs: number
}

const batcher: EventBatcher = {
  events: new Map(),
  timer: null,
  batchSize: 10,
  batchDelayMs: 50,
}

function getEventKey(channel: string, event: string): string {
  return `${channel}:${event}`
}

async function flushBatch(): Promise<void> {
  const pusher = getPusher()
  if (!pusher || batcher.events.size === 0) return

  const eventsToSend = new Map(batcher.events)
  batcher.events.clear()
  batcher.timer = null

  const batchPromises: Promise<void>[] = []

  for (const [, events] of eventsToSend) {
    if (events.length === 0) continue

      if (events.length === 1) {
        const { channel, event, data } = events[0]
          batchPromises.push(
            pusher.trigger(channel, event, data).then(() => {}).catch((err) => {
              logger.error({ err }, "Pusher single event error")
            })
          )
        } else {
          const channel = events[0].channel
          const event = events[0].event
          const batchedData = {
            batch: true,
            items: events.map((e) => e.data),
            count: events.length,
          }
          batchPromises.push(
            pusher.trigger(channel, event, batchedData).then(() => {}).catch((err) => {
              logger.error({ err }, "Pusher batch event error")
            })
          )
      }
  }

  await Promise.allSettled(batchPromises)
}

function scheduleBatchFlush(): void {
  if (batcher.timer) return

  batcher.timer = setTimeout(() => {
    flushBatch().catch((err) => logger.error({ err }, "Pusher flush batch error"))
  }, batcher.batchDelayMs)
}

export async function triggerEvent(
  channel: string,
  event: string,
  data: unknown,
  options?: { immediate?: boolean; batchKey?: string }
): Promise<void> {
  const pusher = getPusher()
  if (!pusher) return

  if (!pusherAvailable && Date.now() - lastPusherError < PUSHER_RETRY_DELAY) {
    await queueFailedEvent({ channel, event, data, timestamp: Date.now(), retries: 0 })
    return
  }

  if (options?.immediate) {
    try {
      await pusher.trigger(channel, event, data)
      pusherAvailable = true
    } catch (err) {
      handlePusherError(err)
      await queueFailedEvent({ channel, event, data, timestamp: Date.now(), retries: 0 })
    }
    return
  }

  const key = options?.batchKey || getEventKey(channel, event)
  const existing = batcher.events.get(key) || []
  
  existing.push({
    channel,
    event,
    data,
    timestamp: Date.now(),
  })

  if (existing.length >= batcher.batchSize) {
    const eventsToFlush = existing.splice(0, batcher.batchSize)
    batcher.events.set(key, existing)
    
    const batchedData = {
      batch: true,
      items: eventsToFlush.map((e) => e.data),
      count: eventsToFlush.length,
    }
    await pusher.trigger(channel, event, batchedData).catch((err) => {
        logger.error({ err }, "Pusher batch overflow error")
      })
    return
  }

  batcher.events.set(key, existing)
  scheduleBatchFlush()
}

export async function triggerMultipleEvents(
  events: Array<{ channel: string; event: string; data: unknown }>
): Promise<void> {
  const pusher = getPusher()
  if (!pusher || events.length === 0) return

  if (events.length <= 10) {
    const batch = events.map(({ channel, event, data }) => ({
      channel,
      name: event,
      data,
    }))
    await pusher.triggerBatch(batch).catch((err) => {
        logger.error({ err }, "Pusher batch error")
      })
    return
  }

  const chunks: typeof events[] = []
  for (let i = 0; i < events.length; i += 10) {
    chunks.push(events.slice(i, i + 10))
  }

  await Promise.allSettled(
    chunks.map((chunk) => {
      const batch = chunk.map(({ channel, event, data }) => ({
        channel,
        name: event,
        data,
      }))
      return pusher.triggerBatch(batch)
    })
  )
}

export async function broadcastToWorkspace(
  workspaceId: string,
  event: string,
  data: unknown,
  options?: { immediate?: boolean }
): Promise<void> {
  const channel = `private-workspace-${workspaceId}`
  await triggerEvent(channel, event, data, options)
}

export async function broadcastToUser(
  userId: string,
  event: string,
  data: unknown,
  options?: { immediate?: boolean }
): Promise<void> {
  const channel = `private-user-${userId}`
  await triggerEvent(channel, event, data, options)
}

export async function broadcastDealUpdate(
  workspaceId: string,
  dealId: string,
  action: "created" | "updated" | "deleted" | "moved",
  data: unknown
): Promise<void> {
  await broadcastToWorkspace(
    workspaceId,
    "deal:change",
    { dealId, action, data, timestamp: Date.now() },
    { immediate: action === "moved" }
  )
}

export async function broadcastContactUpdate(
  workspaceId: string,
  contactId: string,
  action: "created" | "updated" | "deleted",
  data: unknown
): Promise<void> {
  await broadcastToWorkspace(
    workspaceId,
    "contact:change",
    { contactId, action, data, timestamp: Date.now() }
  )
}

export async function broadcastMessage(
  workspaceId: string,
  conversationId: string,
  message: unknown
): Promise<void> {
  await triggerEvent(
    `private-workspace-${workspaceId}`,
    "message:new",
    { conversationId, message, timestamp: Date.now() },
    { immediate: true }
  )
}

export async function broadcastNotification(
  userId: string,
  notification: {
    type: string
    title: string
    body?: string
    data?: unknown
  }
): Promise<void> {
  await broadcastToUser(userId, "notification", {
    ...notification,
    timestamp: Date.now(),
  }, { immediate: true })
}

export function getPusherInstance(): Pusher | null {
  return getPusher()
}

export async function flushAllEvents(): Promise<void> {
  if (batcher.timer) {
    clearTimeout(batcher.timer)
    batcher.timer = null
  }
  await flushBatch()
}
