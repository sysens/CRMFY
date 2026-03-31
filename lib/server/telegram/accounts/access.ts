import type { Prisma } from "@prisma/client"

import { Provider } from "@/lib/shared/prisma-enums"
import { prisma } from "@/lib/server/db"

const telegramAccountInclude = {
  telegramSession: true,
  members: {
    orderBy: {
      createdAt: "asc",
    },
    select: {
      userId: true,
      createdAt: true,
    },
  },
} satisfies Prisma.ChannelAccountInclude

export type TelegramAccountRecord = Prisma.ChannelAccountGetPayload<{
  include: typeof telegramAccountInclude
}>

interface FindTelegramAccountOptions {
  claimLegacyForUserId?: string
}

interface TelegramAccountOwnerShape {
  userId: string | null
  members: Array<{ userId: string }>
}

function getStatusRank(status: string): number {
  switch (status) {
    case "active":
    case "connected":
      return 0
    case "pending_2fa":
      return 1
    case "pending_code":
      return 2
    default:
      return 3
  }
}

function getSessionStatusRank(status: string | null | undefined): number {
  switch (status) {
    case "connected":
      return 0
    case "pending_2fa":
      return 1
    case "pending_code":
      return 2
    default:
      return 3
  }
}

function pickPreferredTelegramAccount(accounts: TelegramAccountRecord[]): TelegramAccountRecord | null {
  const [preferred] = [...accounts].sort((left, right) => {
    const statusDelta = getStatusRank(left.status) - getStatusRank(right.status)
    if (statusDelta !== 0) return statusDelta

    const sessionDelta =
      getSessionStatusRank(left.telegramSession?.status) - getSessionStatusRank(right.telegramSession?.status)
    if (sessionDelta !== 0) return sessionDelta

    return right.createdAt.getTime() - left.createdAt.getTime()
  })

  return preferred ?? null
}

async function loadTelegramAccountsForUser(workspaceId: string, userId: string): Promise<TelegramAccountRecord[]> {
  return prisma.channelAccount.findMany({
    where: {
      workspaceId,
      provider: Provider.telegram,
      OR: [
        {
          members: {
            some: {
              workspaceId,
              userId,
            },
          },
        },
        {
          userId,
        },
      ],
    },
    include: telegramAccountInclude,
  })
}

export function resolveTelegramAccountDefaultOwnerUserId(account: TelegramAccountOwnerShape): string | undefined {
  if (account.members.length === 1) {
    return account.members[0]?.userId
  }

  if (account.members.length === 0) {
    return account.userId ?? undefined
  }

  return undefined
}

export async function getTelegramAccountDefaultOwnerUserId(
  workspaceId: string,
  channelAccountId: string
): Promise<string | undefined> {
  const account = await prisma.channelAccount.findFirst({
    where: {
      id: channelAccountId,
      workspaceId,
      provider: Provider.telegram,
    },
    select: {
      userId: true,
      members: {
        orderBy: {
          createdAt: "asc",
        },
        select: {
          userId: true,
        },
        take: 2,
      },
    },
  })

  if (!account) {
    return undefined
  }

  return resolveTelegramAccountDefaultOwnerUserId(account)
}

export async function linkTelegramAccountToUser(
  workspaceId: string,
  userId: string,
  channelAccountId: string,
  linkedByUserId: string
): Promise<TelegramAccountRecord | null> {
  return prisma.$transaction(async (tx) => {
    const account = await tx.channelAccount.findFirst({
      where: {
        id: channelAccountId,
        workspaceId,
        provider: Provider.telegram,
      },
      select: {
        id: true,
        userId: true,
      },
    })

    if (!account) {
      return null
    }

    await tx.channelAccountMember.deleteMany({
      where: {
        workspaceId,
        userId,
        NOT: {
          channelAccountId,
        },
        channelAccount: {
          provider: Provider.telegram,
        },
      },
    })

    await tx.channelAccountMember.upsert({
      where: {
        workspaceId_channelAccountId_userId: {
          workspaceId,
          channelAccountId,
          userId,
        },
      },
      update: {
        linkedByUserId,
      },
      create: {
        workspaceId,
        channelAccountId,
        userId,
        linkedByUserId,
      },
    })

    if (!account.userId) {
      await tx.channelAccount.update({
        where: { id: channelAccountId },
        data: {
          userId,
        },
      })
    }

    return tx.channelAccount.findFirst({
      where: {
        id: channelAccountId,
        workspaceId,
        provider: Provider.telegram,
      },
      include: telegramAccountInclude,
    })
  })
}

export async function unlinkTelegramAccountFromUser(
  workspaceId: string,
  userId: string,
  channelAccountId: string
): Promise<{ account: TelegramAccountRecord | null; remainingMemberCount: number }> {
  return prisma.$transaction(async (tx) => {
    const account = await tx.channelAccount.findFirst({
      where: {
        id: channelAccountId,
        workspaceId,
        provider: Provider.telegram,
      },
      include: telegramAccountInclude,
    })

    if (!account) {
      return { account: null, remainingMemberCount: 0 }
    }

    await tx.channelAccountMember.deleteMany({
      where: {
        workspaceId,
        channelAccountId,
        userId,
      },
    })

    const remainingMembers = await tx.channelAccountMember.findMany({
      where: {
        workspaceId,
        channelAccountId,
      },
      orderBy: {
        createdAt: "asc",
      },
      select: {
        userId: true,
      },
    })

    const nextPrimaryUserId = remainingMembers[0]?.userId ?? null
    if (account.userId !== nextPrimaryUserId) {
      await tx.channelAccount.update({
        where: {
          id: channelAccountId,
        },
        data: {
          userId: nextPrimaryUserId,
        },
      })
    }

    const refreshedAccount = await tx.channelAccount.findFirst({
      where: {
        id: channelAccountId,
        workspaceId,
        provider: Provider.telegram,
      },
      include: telegramAccountInclude,
    })

    return {
      account: refreshedAccount,
      remainingMemberCount: remainingMembers.length,
    }
  })
}

export async function findTelegramAccountForUser(
  workspaceId: string,
  userId: string,
  options?: FindTelegramAccountOptions
): Promise<TelegramAccountRecord | null> {
  const existingAccounts = await loadTelegramAccountsForUser(workspaceId, userId)
  const preferredAccount = pickPreferredTelegramAccount(existingAccounts)
  if (preferredAccount) {
    const hasMembership = preferredAccount.members.some((member) => member.userId === userId)
    if (!hasMembership) {
      return linkTelegramAccountToUser(workspaceId, userId, preferredAccount.id, userId)
    }

    return preferredAccount
  }

  const legacyAccount = await prisma.channelAccount.findFirst({
    where: {
      workspaceId,
      provider: Provider.telegram,
      userId,
    },
    include: telegramAccountInclude,
    orderBy: {
      createdAt: "desc",
    },
  })

  if (legacyAccount) {
    return linkTelegramAccountToUser(workspaceId, userId, legacyAccount.id, userId)
  }

  if (!options?.claimLegacyForUserId) {
    return null
  }

  const sharedLegacyAccount = await prisma.channelAccount.findFirst({
    where: {
      workspaceId,
      provider: Provider.telegram,
      userId: null,
      members: {
        none: {},
      },
    },
    include: telegramAccountInclude,
    orderBy: {
      createdAt: "desc",
    },
  })

  if (!sharedLegacyAccount) {
    return null
  }

  return linkTelegramAccountToUser(workspaceId, userId, sharedLegacyAccount.id, options.claimLegacyForUserId)
}

export async function findTelegramAccountByIdForUser(
  workspaceId: string,
  userId: string,
  channelAccountId: string
): Promise<TelegramAccountRecord | null> {
  const account = await prisma.channelAccount.findFirst({
    where: {
      id: channelAccountId,
      workspaceId,
      provider: Provider.telegram,
      OR: [
        {
          members: {
            some: {
              workspaceId,
              userId,
            },
          },
        },
        {
          userId,
        },
      ],
    },
    include: telegramAccountInclude,
  })

  if (!account) {
    return null
  }

  const hasMembership = account.members.some((member) => member.userId === userId)
  if (!hasMembership) {
    return linkTelegramAccountToUser(workspaceId, userId, account.id, userId)
  }

  return account
}

export async function findWorkspaceTelegramAccountByPhone(
  workspaceId: string,
  phoneNormalized: string
): Promise<TelegramAccountRecord | null> {
  const accounts = await prisma.channelAccount.findMany({
    where: {
      workspaceId,
      provider: Provider.telegram,
      telegramSession: {
        is: {
          phoneNormalized,
        },
      },
    },
    include: telegramAccountInclude,
  })

  return pickPreferredTelegramAccount(accounts)
}
