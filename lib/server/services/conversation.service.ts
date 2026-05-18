import type { AuthenticatedContext } from "@/lib/server/api-handler"
import {
  getCachedConversations,
  getCachedUnreadConversationCount,
  invalidateConversationsCache,
} from "@/lib/server/cache/workspace-cache"
import { canAccessEntity, hasPermissionForAuth } from "@/lib/server/permissions"
import { broadcastConversationUpdated, broadcastRealtime } from "@/lib/server/realtime"
import * as repository from "@/lib/server/services/conversation.repository"
import { getTelegramUserStatus } from "@/lib/server/telegram/contact-status"
import { markTelegramChatRead } from "@/lib/server/telegram/messaging/sender"
import { normalizePublicFileUrl } from "@/lib/server/storage"
import { setZernioConversationStatus } from "@/lib/server/zernio-inbox-actions"
import { logger } from "@/lib/server/logger"
import type { Provider } from "@/lib/shared/prisma-enums"
import type { Prisma } from "@prisma/client"

type InboxRoutingMode = "per_user" | "centralized"

interface ConversationWhereOptions {
  workspaceId: string
  contactId?: string
  dealId?: string
  provider?: Provider
  unreadOnly: boolean
  includeArchived: boolean
  restrictToCurrentUser: boolean
  userId?: string
  inboxRoutingMode?: InboxRoutingMode
}

type ConversationAssignmentScope = Prisma.ConversationWhereInput

async function loadWorkspaceInboxMode(workspaceId: string): Promise<InboxRoutingMode> {
  return repository.findWorkspaceInboxRoutingMode(workspaceId)
}

type CachedConversationResult = Awaited<ReturnType<typeof getCachedConversations>>
type CachedConversationRow = CachedConversationResult["conversations"][number]

export type ConversationAction = "archive" | "unarchive" | "block" | "unblock"

export interface ConversationListInput {
  limit: number
  cursor?: string
  contactId?: string
  dealId?: string
  provider?: Provider
  unreadOnly: boolean
  includeArchived: boolean
  includeStatus: boolean
}

export interface ConversationListResult {
  conversations: Array<{
    id: string
    externalChatId: string
    unreadCount: number
    lastMessageAt: Date | null
    archivedAt: string | null
    contact: CachedConversationRow["contact"] | null
    deal: CachedConversationRow["deal"] | null
    channel: CachedConversationRow["channelAccount"]
    lastMessage: CachedConversationRow["messages"][number] | null
    contactStatus?: { isOnline: boolean; lastSeenAt?: string }
  }>
  nextCursor: string | null
  availableProviders: string[]
  totalCount: number
  unreadConversationCount: number
}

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

function buildConversationWhere({
  workspaceId,
  contactId,
  dealId,
  provider,
  unreadOnly,
  includeArchived,
  restrictToCurrentUser,
  userId,
  inboxRoutingMode,
}: ConversationWhereOptions) {
  const baseWhere = {
    workspaceId,
    deletedAt: null,
    blockedAt: null,
    ...(includeArchived ? {} : { archivedAt: null }),
    ...(contactId ? { contactId } : {}),
    ...(dealId ? { dealId } : {}),
    ...(provider ? { channelAccount: { provider } } : {}),
    ...(unreadOnly ? { unreadCount: { gt: 0 } } : {}),
  }

  if (!restrictToCurrentUser || !userId) {
    return baseWhere
  }

  // Centralized rejimda: operator faqat o'ziga biriktirilgan suhbatlarni
  // ko'radi. Akkaunt egasi orqali ko'rinish (channelAccount.userId) ishlatilmaydi,
  // chunki centralized rejimda akkaunt egasi admin bo'ladi.
  const scopes: ConversationAssignmentScope[] =
    inboxRoutingMode === "centralized"
      ? [
          { assignedUserId: userId },
          { lead: { ownerId: userId } },
          { contact: { ownerId: userId } },
        ]
      : [
          { assignedUserId: userId },
          {
            AND: [
              { assignedUserId: null },
              {
                channelAccount: {
                  OR: [
                    { userId },
                    {
                      members: {
                        some: {
                          workspaceId,
                          userId,
                        },
                      },
                    },
                  ],
                },
              },
            ],
          },
        ]

  return {
    ...baseWhere,
    OR: scopes,
  }
}

async function fetchAvailableProviders(where: ReturnType<typeof buildConversationWhere>): Promise<string[]> {
  return repository.findAvailableConversationProviders(where as Prisma.ConversationWhereInput)
}

async function fetchConversationCounts(where: ReturnType<typeof buildConversationWhere>): Promise<{
  totalCount: number
  unreadConversationCount: number
}> {
  return repository.countConversationTotals(where as Prisma.ConversationWhereInput)
}

async function ensureConversationPermission(
  auth: AuthenticatedContext,
  conversation: {
    assignedUserId: string | null
    channelAccount: { userId: string | null; members?: Array<{ userId: string }> } | null
    lead?: { ownerId: string | null } | null
    contact?: { ownerId: string | null } | null
  },
  permission: "inbox:view_all" | "inbox:edit_all" | "inbox:delete_all" | "inbox:create_all",
): Promise<void> {
  const hasAllPermission = await hasPermissionForAuth(auth, permission)
  if (hasAllPermission) {
    return
  }

  const isAssignedToCurrentUser = conversation.assignedUserId === auth.user.id
  if (isAssignedToCurrentUser) return

  const inboxRoutingMode = await loadWorkspaceInboxMode(auth.workspace.id)

  if (inboxRoutingMode === "centralized") {
    // Centralized rejimda: operator faqat o'ziga biriktirilgan suhbatlarni
    // ko'radi. Channel account egasi orqali kirishi mumkin emas.
    const isLeadOwner = conversation.lead?.ownerId === auth.user.id
    const isContactOwner = conversation.contact?.ownerId === auth.user.id
    if (!isLeadOwner && !isContactOwner) {
      throw new Error("Forbidden")
    }
    return
  }

  // Per-user rejimda (default): channel account egasi unassigned chatlarni ko'radi.
  const isChannelMember =
    conversation.channelAccount?.members?.some((member) => member.userId === auth.user.id) ?? false
  const isOwnUnassigned =
    !conversation.assignedUserId && (conversation.channelAccount?.userId === auth.user.id || isChannelMember)
  if (!isOwnUnassigned) {
    throw new Error("Forbidden")
  }
}

export class ConversationService {
  async listConversations(auth: AuthenticatedContext, input: ConversationListInput): Promise<ConversationListResult> {
    const canViewAllConversations = await hasPermissionForAuth(auth, "inbox:view_all")
    const restrictToCurrentUser = !canViewAllConversations
    const inboxRoutingMode = restrictToCurrentUser
      ? await loadWorkspaceInboxMode(auth.workspace.id)
      : undefined
    const conversationWhere = buildConversationWhere({
      workspaceId: auth.workspace.id,
      contactId: input.contactId,
      dealId: input.dealId,
      provider: input.provider,
      unreadOnly: input.unreadOnly,
      includeArchived: input.includeArchived,
      restrictToCurrentUser,
      userId: restrictToCurrentUser ? auth.user.id : undefined,
      inboxRoutingMode,
    })
    const countWhere = buildConversationWhere({
      workspaceId: auth.workspace.id,
      contactId: input.contactId,
      dealId: input.dealId,
      provider: input.provider,
      unreadOnly: false,
      includeArchived: input.includeArchived,
      restrictToCurrentUser,
      userId: restrictToCurrentUser ? auth.user.id : undefined,
      inboxRoutingMode,
    })
    const providerOptionsWhere = buildConversationWhere({
      workspaceId: auth.workspace.id,
      contactId: input.contactId,
      dealId: input.dealId,
      unreadOnly: false,
      includeArchived: input.includeArchived,
      restrictToCurrentUser,
      userId: restrictToCurrentUser ? auth.user.id : undefined,
      inboxRoutingMode,
    })

    const [{ conversations, nextCursor }, availableProviders, counts] = await Promise.all([
      getCachedConversations(
        auth.workspace.id,
        {
          contactId: input.contactId,
          dealId: input.dealId,
          provider: input.provider,
          unreadOnly: input.unreadOnly,
          includeArchived: input.includeArchived,
          userId: restrictToCurrentUser ? auth.user.id : undefined,
          restrictToCurrentUser: restrictToCurrentUser || undefined,
          inboxRoutingMode,
        },
        input.cursor,
        input.limit
      ),
      fetchAvailableProviders(providerOptionsWhere),
      fetchConversationCounts(countWhere),
    ])

    const mappedConversations = await Promise.all(
      conversations.map(async (conversation: CachedConversationRow) => {
        let contactStatus: { isOnline: boolean; lastSeenAt?: string } | null = null
        if (
          input.includeStatus &&
          conversation.channelAccount?.provider === "telegram" &&
          conversation.channelAccount?.id
        ) {
          const lookupIds = buildTelegramStatusLookupCandidates(conversation.externalChatId)
          for (const lookupId of lookupIds) {
            contactStatus = await getTelegramUserStatus(
              auth.workspace.id,
              conversation.channelAccount.id,
              lookupId
            )
            if (contactStatus) {
              break
            }
          }
        }

        return {
          id: conversation.id,
          externalChatId: conversation.externalChatId,
          unreadCount: conversation.unreadCount,
          lastMessageAt: conversation.lastMessageAt,
          archivedAt: conversation.archivedAt?.toISOString() ?? null,
          contact: conversation.contact
            ? {
                ...conversation.contact,
                avatarUrl: normalizePublicFileUrl(conversation.contact.avatarUrl),
              }
            : null,
          deal: conversation.deal,
          channel: conversation.channelAccount,
          lastMessage: conversation.messages[0] ?? null,
          contactStatus: contactStatus ?? undefined,
        }
      })
    )

    return {
      conversations: mappedConversations,
      nextCursor,
      availableProviders,
      totalCount: counts.totalCount,
      unreadConversationCount: counts.unreadConversationCount,
    }
  }

  async getConversation(auth: AuthenticatedContext, id: string) {
    const conversation = await repository.findConversationDetail(auth.workspace.id, id)

    if (!conversation) {
      throw new Error("Conversation not found")
    }

    await ensureConversationPermission(auth, conversation, "inbox:view_all")

    const { channelAccount, ...conversationBase } = conversation
    return {
      ...conversationBase,
      contact: conversationBase.contact
        ? {
            ...conversationBase.contact,
            avatarUrl: normalizePublicFileUrl(conversationBase.contact.avatarUrl),
          }
        : null,
      channel: {
        id: channelAccount.id,
        name: channelAccount.name,
        provider: channelAccount.provider,
      },
    }
  }

  async updateConversationState(auth: AuthenticatedContext, id: string, action: ConversationAction) {
    const conversation = await repository.findConversationPermissionRecord(auth.workspace.id, id)

    if (!conversation) {
      throw new Error("Conversation not found")
    }

    await ensureConversationPermission(auth, conversation, "inbox:edit_all")

    const updateData: Record<"archivedAt" | "blockedAt", Date | null | undefined> = {
      archivedAt: undefined,
      blockedAt: undefined,
    }
    if (action === "archive") updateData.archivedAt = new Date()
    if (action === "unarchive") updateData.archivedAt = null
    if (action === "block") updateData.blockedAt = new Date()
    if (action === "unblock") updateData.blockedAt = null

    const updatedConversation = await repository.updateConversationStateRecord(id, updateData)

    if (
      conversation.channelAccount &&
      (action === "archive" || action === "unarchive")
    ) {
      const zernioStatus = action === "archive" ? "archived" : "active"
      setZernioConversationStatus({
        account: conversation.channelAccount,
        conversationId: conversation.externalChatId,
        status: zernioStatus,
      }).catch((error) => {
        logger.warn(
          { err: error, conversationId: conversation.id },
          "[zernio] failed to mirror conversation status"
        )
      })
    }

    await Promise.all([
      invalidateConversationsCache(auth.workspace.id),
      broadcastRealtime(auth.workspace.id, {
        type: "conversation_updated",
        payload: {
          conversationId: updatedConversation.id,
          unreadCount: updatedConversation.unreadCount,
          archivedAt: updatedConversation.archivedAt?.toISOString() ?? null,
          blockedAt: updatedConversation.blockedAt?.toISOString() ?? null,
        },
      }),
    ])
  }

  async deleteConversation(auth: AuthenticatedContext, id: string) {
    const conversation = await repository.findConversationPermissionRecord(auth.workspace.id, id)

    if (!conversation) {
      throw new Error("Conversation not found")
    }
    await ensureConversationPermission(auth, conversation, "inbox:delete_all")

    await repository.deleteConversationCascade(auth.workspace.id, id)

    await Promise.all([
      invalidateConversationsCache(auth.workspace.id),
      broadcastRealtime(auth.workspace.id, {
        type: "conversation_updated",
        payload: {
          conversationId: id,
          deletedAt: new Date().toISOString(),
        },
      }),
    ])
  }

  async linkConversation(auth: AuthenticatedContext, id: string, contactId?: string, dealId?: string) {
    const conversation = await repository.findConversationPermissionRecord(auth.workspace.id, id)

    if (!conversation) {
      throw new Error("Conversation not found")
    }

    await ensureConversationPermission(auth, conversation, "inbox:edit_all")

    if (contactId) {
      const contact = await repository.findContactAccessRecord(auth.workspace.id, contactId)
      if (!contact) {
        throw new Error("Contact not found")
      }
      if (!(await canAccessEntity(auth, contact, "contacts:edit_all"))) {
        throw new Error("Forbidden: No access to contact")
      }
    }

    if (dealId) {
      const deal = await repository.findDealAccessRecord(auth.workspace.id, dealId)
      if (!deal) {
        throw new Error("Deal not found")
      }
      if (!(await canAccessEntity(auth, deal, "deals:edit_all"))) {
        throw new Error("Forbidden: No access to deal")
      }
    }

    return repository.updateConversationLinks(id, { contactId, dealId })
  }

  async markRead(auth: AuthenticatedContext, id: string, lastMessageAt?: string | null) {
    const conversation = await repository.findConversationPermissionRecord(auth.workspace.id, id)

    if (!conversation) {
      throw new Error("Conversation not found")
    }

    await ensureConversationPermission(auth, conversation, "inbox:edit_all")

    const requestedCutoff = lastMessageAt ? new Date(lastMessageAt) : conversation.lastMessageAt

    const updated = await repository.updateConversationUnreadState(conversation.id, requestedCutoff)

    const latestConversation = await repository.findConversationUnreadSnapshot(conversation.id)

    if (updated.count > 0) {
      await Promise.all([
        broadcastConversationUpdated(auth.workspace.id, conversation.id, {
          unreadCount: 0,
        }),
        invalidateConversationsCache(auth.workspace.id),
      ])

      if (conversation.channelAccount?.provider === "telegram") {
        await markTelegramChatRead(
          conversation.channelAccount.id,
          conversation.externalChatId,
          auth.workspace.id
        )
      }
    }

    return {
      provider: conversation.channelAccount?.provider ?? null,
      readApplied: updated.count > 0,
      unreadCount: latestConversation?.unreadCount ?? 0,
    }
  }

  async getUnreadCount(auth: AuthenticatedContext) {
    const canViewAllConversations = await hasPermissionForAuth(auth, "inbox:view_all")
    const inboxRoutingMode = canViewAllConversations
      ? undefined
      : await loadWorkspaceInboxMode(auth.workspace.id)
    return getCachedUnreadConversationCount({
      workspaceId: auth.workspace.id,
      userId: auth.user.id,
      canViewAll: canViewAllConversations,
      inboxRoutingMode,
    })
  }
}

export const conversationService = new ConversationService()
