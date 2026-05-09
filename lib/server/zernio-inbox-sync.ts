import { invalidateConversationsCache } from "@/lib/server/cache/workspace-cache"
import { prisma } from "@/lib/server/db"
import { ensureLeadSource } from "@/lib/server/lead-sources"
import { logger } from "@/lib/server/logger"
import { broadcastRealtime } from "@/lib/server/realtime"
import { getZernioChannelConfig } from "@/lib/server/zernio-inbox-config"
import {
  listInboxConversationMessages,
  listInboxConversations,
} from "@/lib/server/zernio-inbox-client"
import {
  ensureZernioContact,
  syncZernioMessage,
  upsertZernioConversation,
  type ZernioSyncChannelAccount,
} from "@/lib/server/zernio-inbox-persistence"
import { Provider } from "@/lib/shared/prisma-enums"

export interface ZernioInboxSyncResult {
  accounts: number
  conversations: number
  messages: number
  errors: string[]
}

const ZERNIO_SYNC_TRANSACTION_OPTIONS = {
  maxWait: 10_000,
  timeout: 20_000,
} as const

async function syncAccountConversations(
  account: ZernioSyncChannelAccount,
  result: ZernioInboxSyncResult,
  input: { conversationLimit: number; messageLimit: number }
): Promise<void> {
  const config = getZernioChannelConfig(account)
  if (!config) return

  const conversationsResponse = await listInboxConversations(config.apiKey, {
    platform: config.platform,
    accountId: config.accountId,
    limit: input.conversationLimit,
    sortOrder: "desc",
  })

  for (const zernioConversation of conversationsResponse.data) {
    const providerName =
      account.provider.charAt(0).toUpperCase() + account.provider.slice(1)
    const leadSource = await ensureLeadSource(
      account.workspaceId,
      account.provider.toLowerCase(),
      providerName
    )
    const messagesResponse = await listInboxConversationMessages(
      config.apiKey,
      zernioConversation.id,
      {
        accountId: config.accountId,
        limit: input.messageLimit,
        sortOrder: "asc",
      }
    )

    const createdIncomingMessages = await prisma.$transaction(
      async (tx) => {
        const contactId = await ensureZernioContact(
          tx,
          account,
          zernioConversation,
          leadSource.id
        )
        const conversation = await upsertZernioConversation(tx, account, zernioConversation, contactId)
        let createdIncomingCount = 0
        for (const message of messagesResponse.messages) {
          const createdIncoming = await syncZernioMessage(tx, account, conversation.id, message)
          if (createdIncoming) {
            createdIncomingCount += 1
          }
        }
        return { conversationId: conversation.id, createdIncomingCount }
      },
      ZERNIO_SYNC_TRANSACTION_OPTIONS
    )

    result.conversations += 1
    result.messages += messagesResponse.messages.length

    if (createdIncomingMessages.createdIncomingCount > 0) {
      broadcastRealtime(account.workspaceId, {
        type: "conversation_updated",
        payload: {
          conversationId: createdIncomingMessages.conversationId,
        },
      })
    }
  }
}

export async function syncConnectedZernioInboxes(input: {
  workspaceId?: string
  limitAccounts?: number
  conversationLimit?: number
  messageLimit?: number
} = {}): Promise<ZernioInboxSyncResult> {
  const result: ZernioInboxSyncResult = {
    accounts: 0,
    conversations: 0,
    messages: 0,
    errors: [],
  }

  const accounts = await prisma.channelAccount.findMany({
    where: {
      workspaceId: input.workspaceId,
      provider: { in: [Provider.instagram, Provider.facebook] },
      status: { in: ["connected", "active"] },
    },
    orderBy: { createdAt: "desc" },
    take: input.limitAccounts ?? 25,
  })

  for (const account of accounts) {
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
      logger.warn({ err: error, channelAccountId: account.id }, "[zernio] inbox sync failed")
    }
  }

  return result
}
