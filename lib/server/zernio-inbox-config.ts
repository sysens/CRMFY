import type { ChannelAccount, Prisma } from "@prisma/client"

import { decryptSecret } from "@/lib/server/crypto"
import type { ZernioInboxPlatform } from "@/lib/server/zernio-inbox-client"
import { Provider } from "@/lib/shared/prisma-enums"

export interface ZernioStoredCredentials {
  zernioApiKey: boolean
  zernioProfileId: string | null
  zernioAccountId: string | null
  zernioSocialAccountId: string | null
  zernioUsername: string | null
  zernioDisplayName: string | null
}

export interface ZernioChannelConfig {
  apiKey: string
  platform: ZernioInboxPlatform
  accountId: string
  profileId: string | null
  credentials: ZernioStoredCredentials
}

type ZernioChannelAccount = Pick<
  ChannelAccount,
  "provider" | "externalId" | "accessTokenEncrypted" | "credentials"
>

function isJsonObject(value: Prisma.JsonValue | null): value is Prisma.JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function readString(value: Prisma.JsonValue | undefined): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null
}

export function readZernioCredentials(
  value: Prisma.JsonValue | null
): ZernioStoredCredentials {
  if (!isJsonObject(value)) {
    return {
      zernioApiKey: false,
      zernioProfileId: null,
      zernioAccountId: null,
      zernioSocialAccountId: null,
      zernioUsername: null,
      zernioDisplayName: null,
    }
  }

  return {
    zernioApiKey: value.zernioApiKey === true,
    zernioProfileId: readString(value.zernioProfileId),
    zernioAccountId: readString(value.zernioAccountId),
    zernioSocialAccountId: readString(value.zernioSocialAccountId),
    zernioUsername: readString(value.zernioUsername),
    zernioDisplayName: readString(value.zernioDisplayName),
  }
}

export function getZernioInboxPlatform(
  provider: Provider
): ZernioInboxPlatform | null {
  if (provider === Provider.instagram) return "instagram"
  if (provider === Provider.facebook) return "facebook"
  if (provider === Provider.tiktok) return "tiktok"
  return null
}

export function getZernioChannelConfig(
  account: ZernioChannelAccount
): ZernioChannelConfig | null {
  const platform = getZernioInboxPlatform(account.provider)
  if (!platform) return null

  const credentials = readZernioCredentials(account.credentials)
  if (!credentials.zernioApiKey) return null

  const accountId =
    credentials.zernioSocialAccountId ??
    account.externalId ??
    credentials.zernioAccountId

  if (!accountId) return null

  let apiKey: string
  try {
    apiKey = decryptSecret(account.accessTokenEncrypted)
  } catch {
    // Kalit almashgan yoki ma'lumot buzilgan — akkauntni "sozlanmagan" deb hisoblaymiz,
    // sinxron chaqiruvchilar (isZernioInboxAccount) yiqilmasligi kerak.
    return null
  }

  return {
    apiKey,
    platform,
    accountId,
    profileId: credentials.zernioProfileId,
    credentials,
  }
}
