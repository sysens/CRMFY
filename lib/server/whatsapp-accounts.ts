import type { JsonValue } from "@prisma/client/runtime/client"
import { Provider } from "@/lib/shared/prisma-enums"

import { prisma } from "./db"

export const WHATSAPP_CLOUD_GRAPH_VERSION = process.env.WHATSAPP_GRAPH_API_VERSION?.trim() || "v26.0"

type WhatsAppCredentials = {
  integrationType?: string
  phoneNumber?: string
  phoneNumberId?: string
}

function asWhatsAppCredentials(value: JsonValue | null | undefined): WhatsAppCredentials | null {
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
  credentials: JsonValue | null | undefined
): string | null {
  return asWhatsAppCredentials(credentials)?.phoneNumberId ?? null
}

export function getWhatsAppCloudPhoneNumber(
  credentials: JsonValue | null | undefined
): string | null {
  return asWhatsAppCredentials(credentials)?.phoneNumber ?? null
}

/**
 * Token shu raqamga kirish huquqini beradimi (raqam haqiqatan ulayotgan kishinikimi).
 * WhatsApp javob bera olmasa xato tashlaydi.
 */
export async function canAccessWhatsAppCloudNumber(phoneNumberId: string, accessToken: string): Promise<boolean> {
  const res = await fetch(
    `https://graph.facebook.com/${WHATSAPP_CLOUD_GRAPH_VERSION}/${encodeURIComponent(phoneNumberId)}?fields=display_phone_number`,
    { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(10_000) }
  )
  if (res.status === 429 || res.status >= 500) throw new Error(`WhatsApp Cloud API ${res.status}`)

  const body = (await res.json().catch(() => null)) as { id?: string; display_phone_number?: string } | null
  return res.ok && body?.id === phoneNumberId && Boolean(body.display_phone_number)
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

interface WhatsAppCloudAccountRow {
  id: string
  workspaceId: string
  externalId: string | null
  credentials: JsonValue | null
  accessTokenEncrypted: string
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
  const accounts = (await prisma.channelAccount.findMany({
    where: {
      provider: Provider.whatsapp,
      status: "connected",
      whatsappSession: {
        is: null,
      },
    },
    select: {
      id: true,
      workspaceId: true,
      externalId: true,
      credentials: true,
      accessTokenEncrypted: true,
    },
  })) as WhatsAppCloudAccountRow[]

  if (!phoneNumberId) {
    return accounts.length === 1 ? accounts[0] : null
  }

  const matches = accounts.filter((account: WhatsAppCloudAccountRow) => {
    return (
      account.externalId === phoneNumberId ||
      getWhatsAppCloudPhoneNumberId(account.credentials) === phoneNumberId
    )
  })

  return matches.length === 1 ? matches[0] : null
}
