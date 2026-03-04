import { Provider, type Prisma } from "@prisma/client"

import { prisma } from "./db"

type WhatsAppCredentials = {
  integrationType?: string
  phoneNumber?: string
  phoneNumberId?: string
}

function asWhatsAppCredentials(value: Prisma.JsonValue | null | undefined): WhatsAppCredentials | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null
  }

  const candidate = value as Record<string, unknown>

  return {
    integrationType:
      typeof candidate.integrationType === "string" ? candidate.integrationType : undefined,
    phoneNumber: typeof candidate.phoneNumber === "string" ? candidate.phoneNumber : undefined,
    phoneNumberId:
      typeof candidate.phoneNumberId === "string" ? candidate.phoneNumberId : undefined,
  }
}

export function getWhatsAppCloudPhoneNumberId(
  credentials: Prisma.JsonValue | null | undefined
): string | null {
  return asWhatsAppCredentials(credentials)?.phoneNumberId ?? null
}

export function getWhatsAppCloudPhoneNumber(
  credentials: Prisma.JsonValue | null | undefined
): string | null {
  return asWhatsAppCredentials(credentials)?.phoneNumber ?? null
}

export async function findWhatsAppWebAccountForWorkspace(workspaceId: string) {
  return prisma.channelAccount.findFirst({
    where: {
      workspaceId,
      provider: Provider.whatsapp,
      whatsappSession: {
        isNot: null,
      },
    },
    include: {
      whatsappSession: true,
    },
  })
}

interface FindWhatsAppWebAccountForUserOptions {
  claimLegacyForUserId?: string
}

export async function findWhatsAppWebAccountForUser(
  workspaceId: string,
  userId: string,
  options?: FindWhatsAppWebAccountForUserOptions
) {
  const existing = await prisma.channelAccount.findFirst({
    where: {
      workspaceId,
      userId,
      provider: Provider.whatsapp,
      whatsappSession: {
        isNot: null,
      },
    },
    include: {
      whatsappSession: true,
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
      provider: Provider.whatsapp,
      whatsappSession: {
        isNot: null,
      },
    },
    include: {
      whatsappSession: true,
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
      whatsappSession: true,
    },
  })
}

export async function findWhatsAppCloudAccountForWorkspace(workspaceId: string) {
  return prisma.channelAccount.findFirst({
    where: {
      workspaceId,
      provider: Provider.whatsapp,
      whatsappSession: {
        is: null,
      },
    },
  })
}

export async function resolveWhatsAppCloudWebhookAccount(phoneNumberId?: string | null) {
  const accounts = await prisma.channelAccount.findMany({
    where: {
      provider: Provider.whatsapp,
      status: "connected",
      whatsappSession: {
        is: null,
      },
    },
  })

  if (!phoneNumberId) {
    return accounts.length === 1 ? accounts[0] : null
  }

  const matches = accounts.filter((account) => {
    return (
      account.externalId === phoneNumberId ||
      getWhatsAppCloudPhoneNumberId(account.credentials) === phoneNumberId
    )
  })

  return matches.length === 1 ? matches[0] : null
}
