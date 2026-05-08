import { prisma } from "@/lib/server/db"
import { broadcastRealtime } from "@/lib/server/realtime"

type MentionEntityType = "deal" | "lead" | "application"

interface CreateMentionNotificationsInput {
  authorId: string
  authorName: string | null
  authorRole: string
  body: string
  entityId: string
  entityTitle: string
  entityType: MentionEntityType
  workspaceId: string
}

interface MentionToken {
  email: string | null
  userId: string | null
}

const LINK_BY_ENTITY: Record<MentionEntityType, (id: string) => string> = {
  application: (id) => `/applications?id=${id}`,
  deal: (id) => `/deals?id=${id}`,
  lead: (id) => `/leads?id=${id}`,
}

function extractMentionTokens(body: string): MentionToken[] {
  const tokens: MentionToken[] = []
  const richMentionPattern = /@\[([^\]]+)\]\(([^)]+)\)/g
  const emailPattern = /@([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g

  for (const match of body.matchAll(richMentionPattern)) {
    const userId = match[2]?.trim()
    if (userId) tokens.push({ email: null, userId })
  }

  for (const match of body.matchAll(emailPattern)) {
    const email = match[1]?.trim().toLowerCase()
    if (email) tokens.push({ email, userId: null })
  }

  return tokens
}

function uniqueValues(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)))
}

function entityLabel(entityType: MentionEntityType): string {
  if (entityType === "deal") return "bitim"
  if (entityType === "lead") return "lid"
  return "ariza"
}

export async function createMentionNotifications(input: CreateMentionNotificationsInput): Promise<void> {
  const tokens = extractMentionTokens(input.body)
  if (tokens.length === 0) return

  const userIds = uniqueValues(tokens.map((token) => token.userId ?? ""))
  const emails = uniqueValues(tokens.map((token) => token.email ?? ""))

  const users = await prisma.user.findMany({
    where: {
      OR: [
        ...(userIds.length ? [{ id: { in: userIds } }] : []),
        ...(emails.length ? [{ email: { in: emails } }] : []),
      ],
      memberships: { some: { workspaceId: input.workspaceId } },
    },
    select: {
      id: true,
      memberships: {
        where: { workspaceId: input.workspaceId },
        select: { role: true },
        take: 1,
      },
    },
  })

  const notifications = users
    .filter((user) => user.id !== input.authorId)
    .map((user) => {
      const recipientRole = user.memberships[0]?.role ?? ""
      const canOpenEntity = recipientRole === input.authorRole || input.authorRole === "admin" || recipientRole === "admin"
      return {
        workspaceId: input.workspaceId,
        userId: user.id,
        type: "mention",
        title: "Sizni eslatmada belgilashdi",
        body: `${input.authorName || "Xodim"} sizni "${input.entityTitle}" ${entityLabel(input.entityType)} eslatmasida belgiladi.`,
        link: canOpenEntity ? LINK_BY_ENTITY[input.entityType](input.entityId) : null,
        dedupeKey: `mention:${input.entityType}:${input.entityId}:${user.id}:${Date.now()}`,
      }
    })

  if (notifications.length === 0) return

  await prisma.notification.createMany({ data: notifications, skipDuplicates: true })
  await Promise.all(
    notifications.map((notification) =>
      broadcastRealtime(input.workspaceId, {
        type: "notification",
        payload: {
          body: notification.body,
          link: notification.link,
          title: notification.title,
          type: "info",
          userId: notification.userId,
        },
      })
    )
  )
}
