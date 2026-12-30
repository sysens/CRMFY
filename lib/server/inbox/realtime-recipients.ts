import { prisma } from "@/lib/server/db"
import {
  collectConversationAudience,
  normalizeInboxRoutingMode,
} from "@/lib/server/services/conversation-access-scope"

/**
 * Inbox realtime eventlarini `inbox:view_all` ruxsati bo'lmagan foydalanuvchilarga
 * ularning private-user kanali orqali yetkazish uchun auditoriyani aniqlaydi.
 * Qoida ro'yxat so'rovi bilan bir xil (conversation-access-scope).
 */

const AUDIENCE_CACHE_TTL_MS = 5_000
const AUDIENCE_CACHE_MAX_ENTRIES = 2_000
const MAX_CONVERSATIONS_PER_EVENT = 50

const INBOX_USER_FANOUT_EVENTS: ReadonlySet<string> = new Set([
  "message.received",
  "message:new",
  "message.created",
  "message.sent",
  "message.read",
  "message.failed",
  "conversation.updated",
  "conversation_updated",
  "new_message",
])

const audienceCache = new Map<string, { userIds: string[]; expiresAt: number }>()

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function shouldFanOutInboxEventToUsers(eventType: string): boolean {
  return INBOX_USER_FANOUT_EVENTS.has(eventType)
}

export function extractRealtimeConversationIds(payload: unknown): string[] {
  if (!isRecord(payload)) return []

  const ids = new Set<string>()
  if (typeof payload.conversationId === "string" && payload.conversationId) {
    ids.add(payload.conversationId)
  }
  if (Array.isArray(payload.items)) {
    for (const item of payload.items) {
      if (isRecord(item) && typeof item.conversationId === "string" && item.conversationId) {
        ids.add(item.conversationId)
      }
    }
  }

  return Array.from(ids).slice(0, MAX_CONVERSATIONS_PER_EVENT)
}

/** Bloklangan mijozning yangi xabarimi? Aniqlab bo'lmasa oddiy xabar deb hisoblanadi. */
export async function isBlockedConversationMessage(
  workspaceId: string,
  eventType: string,
  payload: unknown
): Promise<boolean> {
  if (eventType !== "message.received") return false
  const [conversationId] = extractRealtimeConversationIds(payload)
  if (!conversationId) return false

  try {
    const blocked = await prisma.conversation.findFirst({
      where: { id: conversationId, workspaceId, blockedAt: { not: null } },
      select: { id: true },
    })
    return Boolean(blocked)
  } catch {
    return false
  }
}

function rememberAudience(cacheKey: string, userIds: string[]) {
  if (audienceCache.size >= AUDIENCE_CACHE_MAX_ENTRIES) {
    const oldestKey = audienceCache.keys().next().value
    if (oldestKey) audienceCache.delete(oldestKey)
  }
  audienceCache.set(cacheKey, { userIds, expiresAt: Date.now() + AUDIENCE_CACHE_TTL_MS })
}

export async function resolveConversationAudienceUserIds(
  workspaceId: string,
  conversationIds: readonly string[]
): Promise<string[]> {
  const now = Date.now()
  const audience = new Set<string>()
  const missing: string[] = []

  for (const conversationId of conversationIds) {
    const cached = audienceCache.get(`${workspaceId}:${conversationId}`)
    if (cached && cached.expiresAt > now) {
      cached.userIds.forEach((userId) => audience.add(userId))
    } else {
      missing.push(conversationId)
    }
  }

  if (missing.length > 0) {
    const rows = await prisma.conversation.findMany({
      where: { workspaceId, id: { in: missing } },
      select: {
        id: true,
        assignedUserId: true,
        channelAccount: {
          select: {
            userId: true,
            members: {
              where: { workspaceId },
              select: { userId: true },
            },
          },
        },
        lead: { select: { ownerId: true } },
        contact: { select: { ownerId: true } },
        workspace: { select: { inboxRoutingMode: true } },
      },
    })

    for (const row of rows) {
      const userIds = collectConversationAudience(
        row,
        normalizeInboxRoutingMode(row.workspace?.inboxRoutingMode)
      )
      rememberAudience(`${workspaceId}:${row.id}`, userIds)
      userIds.forEach((userId) => audience.add(userId))
    }
  }

  return Array.from(audience)
}

/** Faqat testlar uchun */
export function __resetConversationAudienceCache() {
  audienceCache.clear()
}
