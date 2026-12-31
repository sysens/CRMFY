import type { AuthenticatedContext } from "@/lib/server/api-handler"
import {
  getCachedConversationListMeta,
  getCachedConversations,
  getCachedUnreadConversationCount,
  invalidateConversationsCache,
} from "@/lib/server/cache/workspace-cache"
import { canAccessEntity, hasPermissionForAuth } from "@/lib/server/permissions"
import { broadcastConversationUpdated, broadcastRealtime } from "@/lib/server/realtime"
import {
  assertConversationAccess,
  type ConversationScopePermission,
} from "@/lib/server/services/conversation-access"
import { buildConversationScopeWhere } from "@/lib/server/services/conversation-access-scope"
import { buildConversationSearchWhere } from "@/lib/server/inbox/search-query"
import * as repository from "@/lib/server/services/conversation.repository"
import { getTelegramUserStatus } from "@/lib/server/telegram/contact-status"
import { markTelegramChatRead } from "@/lib/server/telegram/messaging/sender"
import { normalizePublicFileUrl } from "@/lib/server/storage"
import { setZernioConversationStatus } from "@/lib/server/zernio-inbox-actions"
import { logger } from "@/lib/server/logger"
import type { ConversationContactStatus } from "@/lib/types/inbox"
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
  blockedOnly?: boolean
  q?: string
  restrictToCurrentUser: boolean
  userId?: string
  inboxRoutingMode?: InboxRoutingMode
}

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
  blockedOnly?: boolean
  q?: string
  includeStatus: boolean
}

export interface ConversationListResult {
  conversations: Array<{
    id: string
    externalChatId: string
    unreadCount: number
    lastMessageAt: Date | null
    archivedAt: string | null
    blockedAt: string | null
    contact: CachedConversationRow["contact"] | null
    lead: CachedConversationRow["lead"] | null
    deal: CachedConversationRow["deal"] | null
    channel: CachedConversationRow["channelAccount"]
    lastMessage: CachedConversationRow["messages"][number] | null
    contactStatus?: ConversationContactStatus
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
  blockedOnly,
  q,
  restrictToCurrentUser,
  userId,
  inboxRoutingMode,
}: ConversationWhereOptions) {
  const baseWhere = {
    workspaceId,
    deletedAt: null,
    blockedAt: blockedOnly ? { not: null } : null,
    ...(blockedOnly ? {} : { archivedAt: includeArchived ? { not: null } : null }),
    ...(contactId ? { contactId } : {}),
    ...(dealId ? { dealId } : {}),
    ...(provider ? { channelAccount: { provider } } : {}),
    ...(unreadOnly ? { unreadCount: { gt: 0 } } : {}),
    ...(q ? { AND: [buildConversationSearchWhere(q)] } : {}),
  }

  if (!restrictToCurrentUser || !userId) {
    return baseWhere
  }

  // Yagona kirish qoidasi (conversation-access-scope): detail/send/typing/qidiruv
  // tekshiruvlari bilan aynan bir xil.
  return {
    ...baseWhere,
    ...buildConversationScopeWhere({
      workspaceId,
      userId,
      inboxRoutingMode: inboxRoutingMode ?? "per_user",
    }),
  }
}

function toIsoStringOrNull(value: Date | string | null | undefined): string | null {
  if (!value) return null
  if (value instanceof Date) return value.toISOString()
  // Redis keshidan kelgan qatorlarda sanalar JSON string ko'rinishida bo'ladi.
  return value
}

/** Savatdagi lid yoki bitim chatda bog'langan deb ko'rsatilmaydi; tiklansa bog'lanish o'zi qaytadi */
function activeLink<T extends { deletedAt: Date | null }>(link: T | null): T | null {
  return link && !link.deletedAt ? link : null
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
  permission: ConversationScopePermission,
): Promise<void> {
  await assertConversationAccess(auth, conversation, permission)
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
      blockedOnly: input.blockedOnly,
      q: input.q,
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
      blockedOnly: input.blockedOnly,
      q: input.q,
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
      blockedOnly: input.blockedOnly,
      restrictToCurrentUser,
      userId: restrictToCurrentUser ? auth.user.id : undefined,
      inboxRoutingMode,
    })

    // Meta kesh kaliti foydalanuvchi scope'ini to'liq o'z ichiga oladi.
    const metaScope = {
      restricted: restrictToCurrentUser,
      userId: restrictToCurrentUser ? auth.user.id : null,
      inboxRoutingMode: inboxRoutingMode ?? null,
      contactId: input.contactId ?? null,
      dealId: input.dealId ?? null,
      includeArchived: input.includeArchived,
      blockedOnly: Boolean(input.blockedOnly),
    }

    const [{ conversations, nextCursor }, availableProviders, counts] = await Promise.all([
      getCachedConversations(
        auth.workspace.id,
        {
          contactId: input.contactId,
          dealId: input.dealId,
          provider: input.provider,
          unreadOnly: input.unreadOnly,
          includeArchived: input.includeArchived,
          blockedOnly: input.blockedOnly,
          q: input.q,
          userId: restrictToCurrentUser ? auth.user.id : undefined,
          restrictToCurrentUser: restrictToCurrentUser || undefined,
          inboxRoutingMode,
        },
        input.cursor,
        input.limit
      ),
      getCachedConversationListMeta(
        auth.workspace.id,
        { kind: "providers", ...metaScope },
        () => fetchAvailableProviders(providerOptionsWhere)
      ),
      getCachedConversationListMeta(
        auth.workspace.id,
        { kind: "counts", ...metaScope, provider: input.provider ?? null, q: input.q ?? null },
        () => fetchConversationCounts(countWhere)
      ),
    ])

    const mappedConversations = await Promise.all(
      conversations.map(async (conversation: CachedConversationRow) => {
        let contactStatus: ConversationContactStatus | null = null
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
          archivedAt: toIsoStringOrNull(conversation.archivedAt),
          blockedAt: toIsoStringOrNull(conversation.blockedAt),
          contact: conversation.contact
            ? {
                ...conversation.contact,
                avatarUrl: normalizePublicFileUrl(conversation.contact.avatarUrl),
              }
            : null,
          lead: activeLink(conversation.lead),
          deal: activeLink(conversation.deal),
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
      lead: activeLink(conversationBase.lead),
      deal: activeLink(conversationBase.deal),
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

    const updated = await repository.updateConversationLinks(auth.workspace.id, conversation, { contactId, dealId })
    await invalidateConversationsCache(auth.workspace.id)
    await broadcastConversationUpdated(auth.workspace.id, id, {
      contactId: updated.contact?.id ?? null,
      dealId: updated.deal?.id ?? null,
    })
    return updated
  }

  async markRead(auth: AuthenticatedContext, id: string, lastMessageAt?: string | null) {
    const conversation = await repository.findConversationPermissionRecord(auth.workspace.id, id)

    if (!conversation) {
      throw new Error("Conversation not found")
    }

    await ensureConversationPermission(auth, conversation, "inbox:edit_all")

    const requestedCutoff = lastMessageAt ? new Date(lastMessageAt) : conversation.lastMessageAt

    const updated = await repository.updateConversationUnreadState(
      conversation.id,
      auth.workspace.id,
      requestedCutoff
    )

    if (updated.count > 0) {
      await Promise.all([
        broadcastConversationUpdated(auth.workspace.id, conversation.id, {
          unreadCount: updated.unreadCount,
        }),
        invalidateConversationsCache(auth.workspace.id),
      ])

      if (updated.unreadCount === 0 && conversation.channelAccount?.provider === "telegram") {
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
      unreadCount: updated.unreadCount,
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
