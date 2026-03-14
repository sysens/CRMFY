import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { getCachedConversations } from "@/lib/server/cache/workspace-cache"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth, hasResourceActionForAuth } from "@/lib/server/permissions"
import { getTelegramUserStatus } from "@/lib/server/telegram/contact-status"
import { normalizePublicFileUrl } from "@/lib/server/storage"

function buildTelegramStatusLookupCandidates(externalChatId: string): string[] {
  const trimmed = externalChatId.trim()
  const candidates = new Set<string>()
  if (trimmed) candidates.add(trimmed)

  const unsigned = trimmed.startsWith("-") ? trimmed.slice(1) : trimmed
  if (unsigned) candidates.add(unsigned)

  const digitsOnly = unsigned.replace(/\D/g, "")
  if (digitsOnly) {
    candidates.add(digitsOnly)
    if (digitsOnly.startsWith("100") && digitsOnly.length > 3) {
      candidates.add(digitsOnly.slice(3))
    }
  }

  if (unsigned.startsWith("100") && unsigned.length > 3) {
    candidates.add(unsigned.slice(3))
  }

  return Array.from(candidates)
}

interface ConversationWhereOptions {
  workspaceId: string
  contactId?: string
  dealId?: string
  unreadOnly: boolean
  includeArchived: boolean
  restrictToCurrentUser: boolean
  userId?: string
}

type ConversationAssignmentScope =
  | { assignedUserId: string }
  | {
      AND: [
        { assignedUserId: null },
        { channelAccount: { userId: string } },
      ]
    }

type CachedConversationResult = Awaited<ReturnType<typeof getCachedConversations>>
type CachedConversationRow = CachedConversationResult["conversations"][number]

function buildConversationWhere({
  workspaceId,
  contactId,
  dealId,
  unreadOnly,
  includeArchived,
  restrictToCurrentUser,
  userId,
}: ConversationWhereOptions) {
  const baseWhere = {
    workspaceId,
    deletedAt: null,
    blockedAt: null,
    ...(includeArchived ? {} : { archivedAt: null }),
    ...(contactId ? { contactId } : {}),
    ...(dealId ? { dealId } : {}),
    ...(unreadOnly ? { unreadCount: { gt: 0 } } : {}),
  }

  return restrictToCurrentUser && userId
    ? {
        ...baseWhere,
        OR: [
          { assignedUserId: userId },
          {
            AND: [
              { assignedUserId: null },
              { channelAccount: { userId } },
            ],
          },
        ] as ConversationAssignmentScope[],
      }
    : baseWhere
}

async function fetchAvailableProviders(where: ReturnType<typeof buildConversationWhere>): Promise<string[]> {
  const providerRows = await prisma.conversation.findMany({
    where,
    distinct: ['channelAccountId'],
    select: {
      channelAccount: {
        select: {
          provider: true,
        },
      },
    },
  })

  const providers = new Set<string>()
  for (const row of providerRows) {
    const provider = row.channelAccount?.provider?.trim().toLowerCase()
    if (provider) {
      providers.add(provider)
    }
  }

  return Array.from(providers).sort((left, right) => left.localeCompare(right))
}

async function fetchConversationCounts(where: ReturnType<typeof buildConversationWhere>): Promise<{
  totalCount: number
  unreadConversationCount: number
}> {
  const [totalCount, unreadConversationCount] = await Promise.all([
    prisma.conversation.count({ where }),
    prisma.conversation.count({
      where: {
        ...where,
        unreadCount: { gt: 0 },
      },
    }),
  ])

  return { totalCount, unreadConversationCount }
}

export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!auth.membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!(await hasResourceActionForAuth(auth, "inbox", "view"))) {
    return NextResponse.json({ error: "Missing permission: inbox:view" }, { status: 403 })
  }

  const url = new URL(req.url)
  const limitRaw = Number(url.searchParams.get("limit") ?? "50")
  const limit =
    Number.isFinite(limitRaw) && limitRaw > 0
      ? Math.min(Math.trunc(limitRaw), 100)
      : 50
  const cursor = url.searchParams.get("cursor") ?? undefined
  const contactId = url.searchParams.get("contactId") ?? undefined
  const dealId = url.searchParams.get("dealId") ?? undefined
  const unreadOnly = url.searchParams.get("unreadOnly") === "true"
  const includeArchived = url.searchParams.get("includeArchived") === "true"
  const includeStatus = url.searchParams.get("includeStatus") !== "false"
  const workspaceId = auth.workspace.id

  const canViewAllConversations = await hasPermissionForAuth(auth, "inbox:view_all")
  const restrictToCurrentUser = !canViewAllConversations
  const conversationWhere = buildConversationWhere({
    workspaceId,
    contactId,
    dealId,
    unreadOnly,
    includeArchived,
    restrictToCurrentUser,
    userId: restrictToCurrentUser ? auth.user.id : undefined,
  })

  const [{ conversations, nextCursor }, availableProviders, counts] = await Promise.all([
    getCachedConversations(
      workspaceId,
      {
        contactId,
        dealId,
        unreadOnly,
        includeArchived,
        userId: restrictToCurrentUser ? auth.user.id : undefined,
        restrictToCurrentUser: restrictToCurrentUser || undefined,
      },
      cursor,
      limit
    ),
    fetchAvailableProviders(conversationWhere),
    fetchConversationCounts(conversationWhere),
  ])

  const withStatus = await Promise.all(
    conversations.map(async (c: CachedConversationRow) => {
      let contactStatus: { isOnline: boolean; lastSeenAt?: string } | null = null
      if (includeStatus && c.channelAccount?.provider === "telegram" && c.channelAccount?.id) {
        const lookupIds = buildTelegramStatusLookupCandidates(c.externalChatId)
        for (const lookupId of lookupIds) {
          contactStatus = await getTelegramUserStatus(
            workspaceId,
            c.channelAccount.id,
            lookupId
          )
          if (contactStatus) break
        }
      }
      return {
        id: c.id,
        externalChatId: c.externalChatId,
        unreadCount: c.unreadCount,
        lastMessageAt: c.lastMessageAt,
        archivedAt: c.archivedAt?.toISOString() ?? null,
        contact: c.contact
          ? {
              ...c.contact,
              avatarUrl: normalizePublicFileUrl(c.contact.avatarUrl),
            }
          : null,
        deal: c.deal,
        channel: c.channelAccount,
        lastMessage: c.messages[0] ?? null,
        contactStatus: contactStatus ?? undefined,
      }
    })
  )

  return NextResponse.json({
    conversations: withStatus,
    nextCursor,
    availableProviders,
    totalCount: counts.totalCount,
    unreadConversationCount: counts.unreadConversationCount,
  })
}
