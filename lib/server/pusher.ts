import Pusher from "pusher"

import { logger } from "./logger"
import {
  getPrivateUserChannel,
  getPrivateWorkspaceChannel,
  getRealtimeScopeForEvent,
} from "@/lib/shared/realtime-channels"

let pusherInstance: Pusher | null = null
let pusherUnavailableLogged = false
const PUSHER_TRIGGER_RETRY_DELAY_MS = 350
// Pusher bitta trigger chaqiruvida ko'pi bilan 100 ta kanalni qabul qiladi.
const PUSHER_MAX_CHANNELS_PER_TRIGGER = 100
// Public kanal autentifikatsiyasiz — unga faqat identifikator/sanoq maydonlari chiqadi.
const PUBLIC_CHANNEL_SAFE_FIELDS = [
  "conversationId",
  "messageId",
  "messageIds",
  "status",
  "unreadCount",
  "totalUnread",
  "dealId",
  "leadId",
  "contactId",
  "ts",
] as const

type SanitizedPusherError = {
  name?: string
  message?: string
  code?: string
  path?: string
  cause?: {
    name?: string
    message?: string
    code?: string
    path?: string
  }
}

type PusherNestedErrorLike = Error & {
  code?: string
  path?: string
  url?: string
}

type PusherErrorLike = Error & {
  code?: string
  path?: string
  url?: string
  error?: PusherNestedErrorLike
}

function readString(value: string | undefined): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined
}

function sanitizeUrl(value: string | undefined): string | undefined {
  const raw = readString(value)
  if (!raw) return undefined

  try {
    const parsed = new URL(raw)
    parsed.search = ""
    return parsed.toString()
  } catch {
    return raw.split("?")[0] || undefined
  }
}

function sanitizePusherError(error: Error): SanitizedPusherError {
  const pusherError = error as PusherErrorLike
  const nestedError = pusherError.error ?? null
  const sanitized: SanitizedPusherError = {
    name: readString(pusherError.name),
    message: readString(pusherError.message),
    code: readString(pusherError.code),
    path: sanitizeUrl(pusherError.url) ?? sanitizeUrl(pusherError.path),
  }

  if (nestedError) {
    sanitized.cause = {
      name: readString(nestedError.name),
      message: readString(nestedError.message),
      code: readString(nestedError.code),
      path: sanitizeUrl(nestedError.path) ?? sanitizeUrl(nestedError.url),
    }
  }

  return sanitized
}

function normalizePusherError(error: Error | string | null | undefined): Error {
  if (error instanceof Error) return error
  return new Error(error || "Unknown Pusher error")
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function createPusher(): Pusher | null {
  const appId = process.env.PUSHER_APP_ID
  const key = process.env.NEXT_PUBLIC_PUSHER_KEY
  const secret = process.env.PUSHER_SECRET
  const cluster = process.env.NEXT_PUBLIC_PUSHER_CLUSTER

  if (!appId || !key || !secret || !cluster) {
    if (!pusherUnavailableLogged) {
      logger.warn(
        "[pusher] PUSHER_APP_ID/NEXT_PUBLIC_PUSHER_KEY/PUSHER_SECRET/NEXT_PUBLIC_PUSHER_CLUSTER missing; realtime disabled"
      )
      pusherUnavailableLogged = true
    }
    return null
  }

  pusherUnavailableLogged = false
  return new Pusher({
    appId,
    key,
    secret,
    cluster,
    useTLS: true,
    // Broadcasts are awaited inside user requests; without an answer the page falls back to polling.
    timeout: 3_000,
  })
}

export function getPusherServer(): Pusher | null {
  if (!pusherInstance) {
    pusherInstance = createPusher()
  }
  return pusherInstance
}

export function getPusherInstance() {
  return getPusherServer()
}

async function triggerChannels(channels: string[], event: string, data: unknown) {
  const pusher = getPusherServer()
  if (!pusher) return

  if (channels.length === 0) return

  try {
    await pusher.trigger(channels, event, data)
  } catch (error) {
    const firstError = normalizePusherError(error instanceof Error ? error : undefined)
    await wait(PUSHER_TRIGGER_RETRY_DELAY_MS)
    try {
      await pusher.trigger(channels, event, data)
      return
    } catch (retryError) {
      const finalError = normalizePusherError(retryError instanceof Error ? retryError : undefined)
      logger.warn(
        {
          err: sanitizePusherError(finalError),
          firstError: sanitizePusherError(firstError),
          channels,
          event,
          retryDelayMs: PUSHER_TRIGGER_RETRY_DELAY_MS,
        },
        "Realtime provider unavailable after retry; event will rely on polling/cache fallback"
      )
    }
  }
}

function pickPublicChannelFields(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {}
  const source = value as Record<string, unknown>
  const picked: Record<string, unknown> = {}
  for (const field of PUBLIC_CHANNEL_SAFE_FIELDS) {
    const fieldValue = source[field]
    if (typeof fieldValue === "string" || typeof fieldValue === "number" || typeof fieldValue === "boolean") {
      picked[field] = fieldValue
    } else if (Array.isArray(fieldValue) && fieldValue.every((item) => typeof item === "string")) {
      picked[field] = fieldValue
    }
  }
  return picked
}

/**
 * Public (auth'siz) kanal uchun payload: xabar matni, kontakt ma'lumotlari va boshqa
 * PII chiqmasligi uchun faqat id/sanoq maydonlari qoldiriladi.
 */
export function toPublicChannelPayload(data: unknown): Record<string, unknown> {
  const picked = pickPublicChannelFields(data)
  if (typeof data === "object" && data !== null && Array.isArray((data as { items?: unknown }).items)) {
    picked.items = ((data as { items: unknown[] }).items).map((item) => pickPublicChannelFields(item))
  }
  return picked
}

export async function broadcastToWorkspace(
  workspaceId: string,
  event: string,
  data: unknown
) {
  const scope = getRealtimeScopeForEvent(event)
  const privateChannel = getPrivateWorkspaceChannel(workspaceId, scope)

  if (process.env.PUSHER_ENABLE_PUBLIC_WORKSPACE_CHANNEL === "true") {
    await Promise.all([
      triggerChannels([privateChannel], event, data),
      triggerChannels([`workspace-${workspaceId}`], event, toPublicChannelPayload(data)),
    ])
    return
  }

  await triggerChannels([privateChannel], event, data)
}

export async function broadcastToUser(userId: string, event: string, data: unknown) {
  await triggerChannels([getPrivateUserChannel(userId)], event, data)
}

/** Bir nechta foydalanuvchining private kanaliga (100 talik bo'laklarda) yuboradi. */
export async function broadcastToUsers(userIds: readonly string[], event: string, data: unknown) {
  const channels = Array.from(new Set(userIds.filter((userId) => userId.length > 0))).map(
    (userId) => getPrivateUserChannel(userId)
  )
  if (channels.length === 0) return

  const chunks: string[][] = []
  for (let index = 0; index < channels.length; index += PUSHER_MAX_CHANNELS_PER_TRIGGER) {
    chunks.push(channels.slice(index, index + PUSHER_MAX_CHANNELS_PER_TRIGGER))
  }
  await Promise.all(chunks.map((chunk) => triggerChannels(chunk, event, data)))
}

export async function broadcastTypingIndicator(
  workspaceId: string,
  data: {
    userId: string
    conversationId: string
    isTyping: boolean
  }
) {
  await broadcastToWorkspace(workspaceId, "typing", data)
}

export async function sendRealtimeNotification(
  workspaceId: string,
  event: string,
  data: unknown,
  options?: { userId?: string | null }
) {
  if (options?.userId) {
    await broadcastToUser(options.userId, event, data)
    return
  }
  await broadcastToWorkspace(workspaceId, event, data)
}

export async function sendTaskReminder(
  workspaceId: string,
  taskData: {
    title: string
    description?: string
    dueAt: Date
    assignedToId: string
  }
) {
  await sendRealtimeNotification(workspaceId, "TASK_REMINDER", taskData, {
    userId: taskData.assignedToId,
  })
}
