import { invalidateConversationsCache } from "@/lib/server/cache/workspace-cache"
import { prisma } from "@/lib/server/db"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { logger } from "@/lib/server/logger"
import { broadcastRealtime } from "@/lib/server/realtime"
import {
  getZernioChannelConfig,
  readZernioCredentials,
} from "@/lib/server/zernio-inbox-config"
import {
  listInboxConversationMessages,
  listInboxConversations,
  ZernioInboxRateLimitError,
  type ZernioInboxConversation,
  type ZernioInboxPlatform,
} from "@/lib/server/zernio-inbox-client"
import {
  hasUsableZernioParticipantIdentity,
  ensureZernioContact,
  isZernioPlaceholderName,
  syncZernioMessage,
  upsertZernioConversation,
  zernioConversationWithSenderNameFallback,
  type SyncZernioMessageOutcome,
  type ZernioSyncChannelAccount,
} from "@/lib/server/zernio-inbox-persistence"
import { ensureLeadForConversation } from "@/lib/server/services/inbox-lead-bridge"
import { Provider } from "@/lib/shared/prisma-enums"

export interface ZernioInboxSyncResult {
  accounts: number
  conversations: number
  messages: number
  errors: string[]
  rateLimited: boolean
}
const ZERNIO_DEBUG_INBOX = process.env.ZERNIO_DEBUG_INBOX === "1"

const ZERNIO_SYNC_TRANSACTION_OPTIONS = {
  maxWait: 10_000,
  timeout: 20_000,
} as const

function uniqueSocialAccountAttempts(account: ZernioSyncChannelAccount): string[] {
  const credentials = readZernioCredentials(account.credentials)
  return [
    ...new Set(
      [
        credentials.zernioSocialAccountId ?? undefined,
        account.externalId ?? undefined,
        credentials.zernioAccountId ?? undefined,
      ].filter(
        (value): value is string =>
          typeof value === "string" && value.trim().length > 0
      )
    ),
  ].map((item) => item.trim())
}

function isZernioRateLimitError(error: Error): boolean {
  return error instanceof ZernioInboxRateLimitError || error.message.includes("429")
}

async function listInboxConversationsWithAccountFallback(params: {
  apiKey: string
  platform: ZernioInboxPlatform
  conversationLimit: number
  attempts: string[]
  profileId: string | null | undefined
}): Promise<{ data: ZernioInboxConversation[]; inboxSocialAccountId: string }> {
  const attempts = params.attempts
  let inboxSocialAccountId = attempts[0]
  let conversations = await listInboxConversations(params.apiKey, {
    platform: params.platform,
    accountId: inboxSocialAccountId,
    limit: params.conversationLimit,
    sortOrder: "desc",
    ...(params.profileId ? { profileId: params.profileId } : {}),
  })

  for (let i = 1; i < attempts.length && conversations.data.length === 0; i += 1) {
    inboxSocialAccountId = attempts[i]
    conversations = await listInboxConversations(params.apiKey, {
      platform: params.platform,
      accountId: inboxSocialAccountId,
      limit: params.conversationLimit,
      sortOrder: "desc",
      ...(params.profileId ? { profileId: params.profileId } : {}),
    })
  }

  return { data: conversations.data, inboxSocialAccountId }
}

function logZernioInboxConversationsSnapshot(params: {
  workspaceId: string
  channelAccountId: string
  provider: Provider
  platform: ZernioInboxPlatform
  inboxSocialAccountId: string
  conversations: ZernioInboxConversation[]
  limit: number
}): void {
  if (!ZERNIO_DEBUG_INBOX) return
  if (params.provider !== Provider.instagram && params.provider !== Provider.facebook) return

  const data = params.conversations.slice(0, params.limit).map((item) => ({
    id: item.id,
    platform: item.platform,
    accountId: item.accountId,
    participantId: item.participantId,
    hasAccountUsername: Boolean(item.accountUsername),
    hasParticipantName: Boolean(item.participantName),
    hasParticipantUsername: Boolean(item.participantUsername),
    hasParticipantPicture: Boolean(item.participantPicture),
    hasParticipantVerifiedType: Boolean(item.participantVerifiedType),
    hasLastMessage: Boolean(item.lastMessage),
    updatedTime: item.updatedTime ?? item.lastMessageAt ?? null,
    status: item.status,
    unreadCount: item.unreadCount,
    hasUrl: Boolean(item.url),
    hasInstagramProfile: Boolean(item.instagramProfile),
  }))

  logger.info(
    {
      workspaceId: params.workspaceId,
      channelAccountId: params.channelAccountId,
      provider: params.provider,
      platform: params.platform,
      inboxSocialAccountId: params.inboxSocialAccountId,
      total: params.conversations.length,
      snapshot: {
        data,
      },
    },
    "[zernio][debug] list-inbox-conversations snapshot"
  )
}

function emitMessageReceivedRealtime(workspaceId: string, conversationId: string, outcome: SyncZernioMessageOutcome) {
  const row = outcome.newRealtimeMessage
  if (!row) return

  void broadcastRealtime(workspaceId, {
    type: "message.received",
    payload: {
      conversationId,
      messageId: row.id,
      message: {
        id: row.id,
        text: row.text ?? undefined,
        direction: row.direction,
        mediaUrl: row.mediaUrl,
        mediaType: row.mediaType,
        mediaGroupId: row.mediaGroupId ?? undefined,
        hasMedia: row.hasMedia,
        createdAt: row.createdAt.toISOString(),
      },
      sourceTs: row.createdAt.getTime(),
    },
  }).catch((err: unknown) => {
    logger.warn(
      { err, workspaceId, conversationId },
      "[zernio] message.received broadcast failed"
    )
  })
}

async function syncAccountConversations(
  account: ZernioSyncChannelAccount,
  result: ZernioInboxSyncResult,
  input: { conversationLimit: number; messageLimit: number }
): Promise<void> {
  const config = getZernioChannelConfig(account)
  if (!config) return

  const attempts = uniqueSocialAccountAttempts(account)
  if (attempts.length === 0) return

  const { data: conversationRows, inboxSocialAccountId } =
    await listInboxConversationsWithAccountFallback({
      apiKey: config.apiKey,
      platform: config.platform,
      conversationLimit: input.conversationLimit,
      attempts,
      profileId: config.profileId ?? undefined,
    })

  logZernioInboxConversationsSnapshot({
    workspaceId: account.workspaceId,
    channelAccountId: account.id,
    provider: account.provider,
    platform: config.platform,
    inboxSocialAccountId,
    conversations: conversationRows,
    limit: 20,
  })

  // Rate limit'ni kamaytirish uchun avval qaysi conversation'lar yangilangani
  // aniqlaymiz — agar local lastMessageAt >= zernio updatedTime bo'lsa,
  // shu suhbat uchun message API'siga so'rov yubormaymiz.
  const externalIds = conversationRows.map((row) => row.id)
  const localConversations = await prisma.conversation.findMany({
    where: {
      workspaceId: account.workspaceId,
      channelAccountId: account.id,
      externalChatId: { in: externalIds },
    },
    select: {
      externalChatId: true,
      lastMessageAt: true,
      contact: { select: { name: true } },
    },
  })
  const localConversationMap = new Map<
    string,
    { lastMessageAt: Date | null; contactName: string | null }
  >()
  for (const row of localConversations) {
    localConversationMap.set(row.externalChatId, {
      lastMessageAt: row.lastMessageAt ?? null,
      contactName: row.contact?.name ?? null,
    })
  }

  for (const zernioConversation of conversationRows) {
    const providerName =
      account.provider.charAt(0).toUpperCase() + account.provider.slice(1)
    const leadSource = await ensureLeadSource(
      account.workspaceId,
      account.provider.toLowerCase(),
      providerName
    )

    const remoteUpdatedAt = zernioConversation.updatedTime
      ? new Date(zernioConversation.updatedTime)
      : zernioConversation.lastMessageAt
      ? new Date(zernioConversation.lastMessageAt)
      : null
    const localConversation = localConversationMap.get(zernioConversation.id) ?? null
    const localUpdatedAt = localConversation?.lastMessageAt ?? null
    const isUnchanged =
      remoteUpdatedAt &&
      localUpdatedAt &&
      remoteUpdatedAt.getTime() <= localUpdatedAt.getTime()
    const needsSenderNameBackfill =
      !hasUsableZernioParticipantIdentity(zernioConversation) &&
      isZernioPlaceholderName(localConversation?.contactName)

    if (isUnchanged) {
      // Yangi xabar yo'q — message API'ga kirmaymiz, ammo contact'da
      // mavjud bo'lishi mumkin bo'lgan participantName/avatar backfill'ini
      // yana ham bir martalik update qilamiz (engil tx).
      let conversationForContact = zernioConversation
      if (needsSenderNameBackfill) {
        const messagesResponse = await listInboxConversationMessages(
          config.apiKey,
          zernioConversation.id,
          {
            accountId: inboxSocialAccountId,
            limit: Math.min(input.messageLimit, 20),
            sortOrder: "desc",
          }
        )
        conversationForContact = zernioConversationWithSenderNameFallback(
          zernioConversation,
          messagesResponse.messages
        )
      }

      await prisma.$transaction(async (tx) => {
        await ensureZernioContact(tx, account, conversationForContact, leadSource.id)
      })
      continue
    }

    const messagesResponse = await listInboxConversationMessages(
      config.apiKey,
      zernioConversation.id,
      {
        accountId: inboxSocialAccountId,
        limit: input.messageLimit,
        sortOrder: "asc",
      }
    )
    const conversationForContact = zernioConversationWithSenderNameFallback(
      zernioConversation,
      messagesResponse.messages
    )

    const txResult = await prisma.$transaction(
      async (tx) => {
        const contactId = await ensureZernioContact(
          tx,
          account,
          conversationForContact,
          leadSource.id
        )
        const conversation = await upsertZernioConversation(
          tx,
          account,
          conversationForContact,
          contactId
        )
        const realtimeOutcomes: SyncZernioMessageOutcome[] = []

        for (const message of messagesResponse.messages) {
          const outcome = await syncZernioMessage(
            tx,
            account,
            conversation.id,
            message
          )
          if (outcome.newRealtimeMessage) {
            realtimeOutcomes.push(outcome)
          }
        }
        return { conversationId: conversation.id, contactId, realtimeOutcomes }
      },
      ZERNIO_SYNC_TRANSACTION_OPTIONS
    )

    result.conversations += 1
    result.messages += messagesResponse.messages.length

    // Centralized rejimda yangi suhbat uchun avtomatik UNASSIGNED Lead yaratamiz.
    // Per-user rejimda ensureLeadForConversation hech narsa qilmaydi.
    if (txResult.realtimeOutcomes.some((outcome) => outcome.createdIncoming)) {
      await ensureLeadForConversation({
        workspaceId: account.workspaceId,
        conversationId: txResult.conversationId,
        contactId: txResult.contactId,
        provider: account.provider,
      })
    }

    for (const outcome of txResult.realtimeOutcomes) {
      emitMessageReceivedRealtime(
        account.workspaceId,
        txResult.conversationId,
        outcome
      )
    }
  }
}

export async function syncConnectedZernioInboxes(input: {
  workspaceId?: string
  channelAccountId?: string
  limitAccounts?: number
  conversationLimit?: number
  messageLimit?: number
} = {}): Promise<ZernioInboxSyncResult> {
  const result: ZernioInboxSyncResult = {
    accounts: 0,
    conversations: 0,
    messages: 0,
    errors: [],
    rateLimited: false,
  }

  let rows

  if (input.channelAccountId) {
    const one = await prisma.channelAccount.findFirst({
      where: {
        id: input.channelAccountId,
        ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
        provider: { in: [Provider.instagram, Provider.facebook] },
        status: { in: ["connected", "active"] },
      },
    })
    rows = one ? [one] : []
  } else {
    rows = await prisma.channelAccount.findMany({
      where: {
        workspaceId: input.workspaceId,
        provider: { in: [Provider.instagram, Provider.facebook] },
        status: { in: ["connected", "active"] },
      },
      orderBy: { createdAt: "desc" },
      take: input.limitAccounts ?? 25,
    })
  }

  for (const account of rows) {
    if (!getZernioChannelConfig(account)) continue
    result.accounts += 1
    try {
      await syncAccountConversations(account, result, {
        conversationLimit: input.conversationLimit ?? 50,
        messageLimit: input.messageLimit ?? 100,
      })
      await invalidateConversationsCache(account.workspaceId)
    } catch (error) {
      const message = error instanceof Error ? error.message : "Zernio inbox sync failed"
      result.errors.push(`${account.id}: ${message}`)
      if (error instanceof Error && isZernioRateLimitError(error)) {
        result.rateLimited = true
      }
      logger.warn({ err: error, channelAccountId: account.id }, "[zernio] inbox sync failed")
      if (result.rateLimited) break
    }
  }

  return result
}
