import { Provider } from "@/lib/shared/prisma-enums"

import { prisma } from "./db"

interface FindTelegramAccountOptions {
  claimLegacyForUserId?: string
}

export async function findTelegramAccountForUser(
  workspaceId: string,
  userId: string,
  options?: FindTelegramAccountOptions
) {
  const existing = await prisma.channelAccount.findFirst({
    where: {
      workspaceId,
      userId,
      provider: Provider.telegram,
    },
    include: {
      telegramSession: true,
    },
    orderBy: {
      createdAt: "desc",
    },
  })

  if (existing) {
    return existing
  }

  if (!options?.claimLegacyForUserId) {
    return null
  }

  const legacy = await prisma.channelAccount.findFirst({
    where: {
      workspaceId,
      userId: null,
      provider: Provider.telegram,
    },
    include: {
      telegramSession: true,
    },
    orderBy: {
      createdAt: "desc",
    },
  })

  if (!legacy) {
    return null
  }

  return prisma.channelAccount.update({
    where: { id: legacy.id },
    data: { userId: options.claimLegacyForUserId },
    include: {
      telegramSession: true,
    },
  })
}

export async function findTelegramAccountByIdForUser(
  workspaceId: string,
  userId: string,
  channelAccountId: string
) {
  return prisma.channelAccount.findFirst({
    where: {
      id: channelAccountId,
      workspaceId,
      userId,
      provider: Provider.telegram,
    },
    select: {
      id: true,
      credentials: true,
      telegramSession: true,
    },
  })
}
