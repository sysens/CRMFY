import type { ChannelAccount, Prisma } from "@prisma/client"

import { prisma } from "@/lib/server/db"
import type { Provider } from "@/lib/shared/prisma-enums"

import { softDisconnectChannelAccount } from "./channel-account-lifecycle"

/**
 * Row used by the Zernio setup flow (save API key -> OAuth -> callback): the newest active
 * row, else the newest soft-disconnected row (so reconnecting reuses it and its history).
 */
export async function findZernioSetupChannelAccount(
  workspaceId: string,
  provider: Provider
): Promise<ChannelAccount | null> {
  const active = await prisma.channelAccount.findFirst({
    where: { workspaceId, provider, status: { not: "disconnected" } },
    orderBy: { createdAt: "desc" },
  })
  if (active) return active

  return prisma.channelAccount.findFirst({
    where: { workspaceId, provider, status: "disconnected" },
    orderBy: { createdAt: "desc" },
  })
}

export type ZernioConnectedAccountInfo = {
  _id: string
  accountId?: string | null
  username?: string | null
  displayName?: string | null
}

/**
 * The account Zernio just connected. No match means no guess: taking any other account of the
 * same API key would bind somebody else's inbox to this workspace.
 */
export function findZernioConnectedAccount<T extends ZernioConnectedAccountInfo>(
  accounts: T[],
  callback: { accountId?: string | null; username?: string | null }
): T | undefined {
  const accountId = callback.accountId?.trim()
  const username = callback.username?.trim()
  return (
    accounts.find((account) => accountId && (account._id === accountId || account.accountId === accountId)) ??
    accounts.find((account) => username && account.username === username)
  )
}

const ZERNIO_CONNECT_ERROR_MESSAGES = new Map([
  ["oauth_denied", "Ulash bekor qilindi yoki kerakli ruxsat berilmadi"],
  ["no_facebook_pages", "Ulash uchun Facebook sahifasi topilmadi"],
  ["platform_account_limit", "Zernio'da bu platforma uchun akkauntlar limiti tugagan"],
])

/** Text for the `error` code Zernio adds to the callback URL when the connection failed. */
export function zernioConnectErrorMessage(code: string): string {
  return ZERNIO_CONNECT_ERROR_MESSAGES.get(code) ?? "Zernio akkauntni ulay olmadi. Qaytadan urinib ko'ring"
}

export type FinalizeZernioConnectionResult =
  | { ok: true; account: ChannelAccount }
  | { ok: false; status: number; error: string }

function asJsonObject(value: Prisma.JsonValue | null | undefined): Prisma.JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Prisma.JsonObject)
    : {}
}

/**
 * Persists a finished Zernio OAuth connection.
 * - Same external account as a soft-disconnected row -> that row is reused (history kept).
 * - Same external account as another ACTIVE row -> conflict (no duplicate integration).
 * - Setup row currently bound to a DIFFERENT external account -> the new account gets its
 *   own row and the old one is soft-disconnected, so histories never get mixed.
 */
export async function finalizeZernioConnection(params: {
  workspaceId: string
  provider: Provider
  platform: string
  setupAccount: ChannelAccount
  connected: ZernioConnectedAccountInfo
}): Promise<FinalizeZernioConnectionResult> {
  const { workspaceId, provider, platform, setupAccount, connected } = params
  const externalId = connected.accountId || connected._id
  const credentials: Prisma.JsonObject = {
    ...asJsonObject(setupAccount.credentials),
    zernioAccountId: connected._id,
    zernioSocialAccountId: connected.accountId ?? null,
    zernioUsername: connected.username ?? null,
    zernioDisplayName: connected.displayName ?? null,
  }
  const name = `${platform.charAt(0).toUpperCase() + platform.slice(1)}: ${connected.username || connected.displayName || "Connected"}`

  const sameExternal = await prisma.channelAccount.findFirst({
    where: { workspaceId, provider, externalId },
  })

  if (sameExternal && sameExternal.id !== setupAccount.id) {
    if (sameExternal.status !== "disconnected") {
      return {
        ok: false,
        status: 409,
        error: `${platform} akkaunt allaqachon ulangan`,
      }
    }

    const reused = await prisma.channelAccount.update({
      where: { id: sameExternal.id },
      data: {
        status: "connected",
        disconnectedAt: null,
        name,
        accessTokenEncrypted: setupAccount.accessTokenEncrypted,
        credentials,
      },
    })
    await softDisconnectChannelAccount({ workspaceId, channelAccountId: setupAccount.id })
    return { ok: true, account: reused }
  }

  // Zernio'da o'chirilib qayta ulangan akkaunt yangi ID oladi, lekin username o'sha: tarix bitta qatorda qoladi.
  const sameUsername =
    Boolean(connected.username) && asJsonObject(setupAccount.credentials).zernioUsername === connected.username

  if (!sameExternal && !sameUsername && setupAccount.externalId && setupAccount.externalId !== externalId) {
    const created = await prisma.channelAccount.create({
      data: {
        workspaceId,
        userId: setupAccount.userId,
        provider,
        name,
        externalId,
        accessTokenEncrypted: setupAccount.accessTokenEncrypted,
        status: "connected",
        credentials,
      },
    })
    await softDisconnectChannelAccount({ workspaceId, channelAccountId: setupAccount.id })
    return { ok: true, account: created }
  }

  const updated = await prisma.channelAccount.update({
    where: { id: setupAccount.id },
    data: {
      status: "connected",
      disconnectedAt: null,
      externalId,
      name,
      credentials,
    },
  })
  return { ok: true, account: updated }
}
