import { Provider } from "@/lib/shared/prisma-enums"

import { prisma } from "@/lib/server/db"

type ResolvedTelegramAccount = {
  id: string
  workspaceId: string
  userId: string | null
}

type TelegramIdentityWorkspaceRow = {
  workspaceId: string
}

type TelegramConversationWorkspaceRow = {
  workspaceId: string
}

type ResolvedTelegramAccountResult =
  | {
      account: ResolvedTelegramAccount
      resolution: "hint" | "identity" | "conversation" | "single-active"
    }
  | {
      account: null
      resolution: "none" | "ambiguous"
      candidateWorkspaceIds: string[]
      activeAccountCount: number
    }

export async function resolveTelegramWebhookAccount(params: {
  chatId: string
  hintedChannelAccountId: string | null
  hintedWorkspaceId: string | null
}): Promise<ResolvedTelegramAccountResult> {
  if (params.hintedChannelAccountId) {
    const hintedAccount = await prisma.channelAccount.findFirst({
      where: {
        id: params.hintedChannelAccountId,
        provider: Provider.telegram,
        status: { in: ["connected", "active"] },
        ...(params.hintedWorkspaceId ? { workspaceId: params.hintedWorkspaceId } : {}),
      },
      select: {
        id: true,
        workspaceId: true,
        userId: true,
      },
    })

    if (hintedAccount) {
      return {
        account: hintedAccount,
        resolution: "hint",
      }
    }
  }

  const [existingIdentities, existingConversations] = (await Promise.all([
    prisma.contactIdentity.findMany({
      where: {
        provider: Provider.telegram,
        externalId: params.chatId,
        workspace: {
          channelAccounts: {
            some: {
              provider: Provider.telegram,
              status: { in: ["connected", "active"] },
            },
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
        channelAccount: {
          provider: Provider.telegram,
          status: { in: ["connected", "active"] },
        },
      },
      select: {
        workspaceId: true,
      },
    }) as Promise<TelegramConversationWorkspaceRow[]>,
  ])) as [TelegramIdentityWorkspaceRow[], TelegramConversationWorkspaceRow[]]

  const candidateWorkspaceIds = Array.from(
    new Set([
      ...existingIdentities.map(
        (identity: TelegramIdentityWorkspaceRow) => identity.workspaceId
      ),
      ...existingConversations.map(
        (conversation: TelegramConversationWorkspaceRow) => conversation.workspaceId
      ),
      ...(params.hintedWorkspaceId ? [params.hintedWorkspaceId] : []),
    ])
  )

  if (candidateWorkspaceIds.length === 1) {
    const account = await prisma.channelAccount.findFirst({
      where: {
        workspaceId: candidateWorkspaceIds[0],
        provider: Provider.telegram,
        status: { in: ["connected", "active"] },
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        workspaceId: true,
        userId: true,
      },
    })

    if (account) {
      return {
        account,
        resolution: existingIdentities.length > 0 ? "identity" : "conversation",
      }
    }
  }

  if (candidateWorkspaceIds.length > 1) {
    return {
      account: null,
      resolution: "ambiguous",
      candidateWorkspaceIds,
      activeAccountCount: 0,
    }
  }

  const activeAccounts = await prisma.channelAccount.findMany({
    where: {
      provider: Provider.telegram,
      status: { in: ["connected", "active"] },
    },
    orderBy: { createdAt: "desc" },
    take: 2,
    select: {
      id: true,
      workspaceId: true,
      userId: true,
    },
  })

  if (activeAccounts.length === 1 && activeAccounts[0]) {
    return {
      account: activeAccounts[0],
      resolution: "single-active",
    }
  }

  return {
    account: null,
    resolution: activeAccounts.length > 1 ? "ambiguous" : "none",
    candidateWorkspaceIds,
    activeAccountCount: activeAccounts.length,
  }
}
