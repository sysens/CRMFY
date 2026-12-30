import type { AuthContext } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"
import { createNotifications } from "@/lib/server/notifications"
import { canAccessEntity, hasResourceActionForAuth } from "@/lib/server/permissions"
import { canAccessLead } from "@/lib/server/services/lead-access"

type MentionEntityType = "deal" | "lead" | "application" | "contact"

interface CreateMentionNotificationsInput {
  /** Eslatma muallifi */
  auth: AuthContext
  body: string
  /** Bitta eslatma tahrirlanganda eski matni: unda allaqachon belgilanganlarga qayta xabar bormaydi */
  previousBody?: string | null
  entity: { id: string; ownerId?: string | null; status?: string | null }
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
  contact: (id) => `/contacts/${id}`,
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
  if (entityType === "contact") return "kontakt"
  return "ariza"
}

/** Yozuvni ochadigan GET route'lar bilan bir xil qoida: aks holda havola 403 bo'lib ochilardi */
async function canOpenEntity(
  recipient: AuthContext,
  { entity, entityType }: Pick<CreateMentionNotificationsInput, "entity" | "entityType">
): Promise<boolean> {
  if (!(await hasResourceActionForAuth(recipient, `${entityType}s`, "view"))) return false
  if (entityType === "application") return true
  if (entityType === "lead") return canAccessLead(recipient, entity, "leads:view_all")
  return canAccessEntity(recipient, entity, `${entityType}s:view_all`)
}

export async function createMentionNotifications(input: CreateMentionNotificationsInput): Promise<void> {
  const previousTokens = extractMentionTokens(input.previousBody ?? "")
  const tokens = extractMentionTokens(input.body).filter(
    (token) => !previousTokens.some((previous) => previous.userId === token.userId && previous.email === token.email)
  )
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
        select: {
          workspaceId: true,
          userId: true,
          role: true,
          branchId: true,
          departmentId: true,
          customRoleId: true,
        },
        take: 1,
      },
    },
  })

  const author = input.auth.user
  const notifications = await Promise.all(
    users
      .filter((user) => user.id !== author.id)
      .map(async (user) => {
        const recipient: AuthContext = {
          ...input.auth,
          user: { ...author, id: user.id, isAdmin: false },
          membership: user.memberships[0] ?? null,
        }
        return {
          workspaceId: input.workspaceId,
          userId: user.id,
          type: "mention",
          title: "Sizni eslatmada belgilashdi",
          body: `${author.name || "Xodim"} sizni "${input.entityTitle}" ${entityLabel(input.entityType)} eslatmasida belgiladi.`,
          link: (await canOpenEntity(recipient, input)) ? LINK_BY_ENTITY[input.entityType](input.entity.id) : null,
          dedupeKey: `mention:${input.entityType}:${input.entity.id}:${user.id}:${Date.now()}`,
        }
      })
  )

  await createNotifications(notifications)
}
