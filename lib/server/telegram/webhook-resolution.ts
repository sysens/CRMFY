import type { Prisma } from "@prisma/client"

import { Provider } from "@/lib/shared/prisma-enums"

import { prisma } from "@/lib/server/db"

/**
 * Marker for Telegram Bot API (webhook) channel accounts: `credentials.accountType === "bot"`.
 * MTProto user accounts (phone login, served by telegram-service) always own a TelegramSession
 * and must never receive Bot API webhook updates.
 */
export const TELEGRAM_BOT_ACCOUNT_TYPE = "bot"

const ACTIVE_ACCOUNT_STATUSES = ["connected", "active"]

/**
 * Only active Bot API accounts: never MTProto user accounts, never disconnected ones
 * (soft-disconnected accounts keep status "disconnected").
 */
export function telegramBotAccountWhere(): Prisma.ChannelAccountWhereInput {
  return {
    provider: Provider.telegram,
    status: { in: ACTIVE_ACCOUNT_STATUSES },
    telegramSession: { is: null },
    credentials: { path: ["accountType"], equals: TELEGRAM_BOT_ACCOUNT_TYPE },
  }
}

type ResolvedTelegramAccount = {
  id: string
  workspaceId: string
  userId: string | null
}

type TelegramIdentityWorkspaceRow = {
  workspaceId: string
}

type TelegramConversationAccountRow = {
  workspaceId: string
  channelAccountId: string
}

type ResolvedTelegramAccountResult =
  | {
      account: ResolvedTelegramAccount
      resolution: "hint" | "identity" | "conversation"
    }
  | {
      account: null
      resolution: "none" | "ambiguous"
      candidateWorkspaceIds: string[]
      activeAccountCount: number
    }

const accountSelect = {
  id: true,
  workspaceId: true,
  userId: true,
} as const

/**
 * Resolves which Bot API channel account a webhook update belongs to.
 *
 * - `hintedChannelAccountId` (deployment-level binding of the webhook URL) is authoritative:
 *   when set, only that account can match.
 * - Otherwise only existing contacts/conversations of bot accounts are used; a chat that is
 *   unknown or known in several workspaces is NOT guessed (no cross-tenant fallback).
 */
export async function resolveTelegramWebhookAccount(params: {
  chatId: string
  hintedChannelAccountId: string | null
  hintedWorkspaceId: string | null
}): Promise<ResolvedTelegramAccountResult> {
  const botWhere = telegramBotAccountWhere()

  if (params.hintedChannelAccountId) {
    const hintedAccount = await prisma.channelAccount.findFirst({
      where: {
        ...botWhere,
        id: params.hintedChannelAccountId,
        ...(params.hintedWorkspaceId ? { workspaceId: params.hintedWorkspaceId } : {}),
      },
      select: accountSelect,
    })

    if (hintedAccount) {
      return {
        account: hintedAccount,
        resolution: "hint",
      }
    }

    return {
      account: null,
      resolution: "none",
      candidateWorkspaceIds: [],
      activeAccountCount: 0,
    }
  }

  const [existingIdentities, existingConversations] = (await Promise.all([
    prisma.contactIdentity.findMany({
      where: {
        provider: Provider.telegram,
        externalId: params.chatId,
        ...(params.hintedWorkspaceId ? { workspaceId: params.hintedWorkspaceId } : {}),
        workspace: {
          channelAccounts: {
            some: botWhere,
          },
        },
      },
      select: {
        workspaceId: true,
      },
    }) as Promise<TelegramIdentityWorkspaceRow[]>,
    prisma.conversation.findMany({
      where: {
        externalChatId: params.chatId,
        ...(params.hintedWorkspaceId ? { workspaceId: params.hintedWorkspaceId } : {}),
        channelAccount: botWhere,
      },
      select: {
        workspaceId: true,
        channelAccountId: true,
      },
    }) as Promise<TelegramConversationAccountRow[]>,
  ])) as [TelegramIdentityWorkspaceRow[], TelegramConversationAccountRow[]]

  const candidateWorkspaceIds = Array.from(
    new Set([
      ...existingIdentities.map((identity) => identity.workspaceId),
      ...existingConversations.map((conversation) => conversation.workspaceId),
    ])
  )

  if (candidateWorkspaceIds.length > 1) {
    return {
      account: null,
      resolution: "ambiguous",
      candidateWorkspaceIds,
      activeAccountCount: 0,
    }
  }

  const [workspaceId] = candidateWorkspaceIds
  if (!workspaceId) {
    return {
      account: null,
      resolution: "none",
      candidateWorkspaceIds,
      activeAccountCount: 0,
    }
  }

  const conversationAccountIds = Array.from(
    new Set(existingConversations.map((conversation) => conversation.channelAccountId).filter(Boolean))
  )
  const [conversationAccountId] = conversationAccountIds

  if (conversationAccountIds.length === 1 && conversationAccountId) {
    const conversationAccount = await prisma.channelAccount.findFirst({
      where: {
        ...botWhere,
        id: conversationAccountId,
        workspaceId,
      },
      select: accountSelect,
    })

    if (conversationAccount) {
      return {
        account: conversationAccount,
        resolution: "conversation",
      }
    }
  }

  const workspaceBotAccounts = await prisma.channelAccount.findMany({
    where: {
      ...botWhere,
      workspaceId,
    },
    orderBy: { createdAt: "desc" },
    take: 2,
    select: accountSelect,
  })

  if (workspaceBotAccounts.length === 1 && workspaceBotAccounts[0]) {
    return {
      account: workspaceBotAccounts[0],
      resolution: existingIdentities.length > 0 ? "identity" : "conversation",
    }
  }

  return {
    account: null,
    resolution: workspaceBotAccounts.length > 1 ? "ambiguous" : "none",
    candidateWorkspaceIds,
    activeAccountCount: workspaceBotAccounts.length,
  }
}
