import { createHmac } from "node:crypto"

import type { ChannelAccount } from "@prisma/client"

import { prisma } from "@/lib/server/db"
import {
  getZernioChannelConfig,
  readZernioCredentials,
} from "@/lib/server/zernio-inbox-config"
import { Provider } from "@/lib/shared/prisma-enums"

type UnknownRecord = Record<string, unknown>

export const ZERNIO_WEBHOOK_MESSAGE_EVENTS = new Set(["message.received", "message.sent"])

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let out = 0
  for (let i = 0; i < a.length; i += 1) {
    out |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return out === 0
}

export function verifyZernioWebhookSignature(opts: {
  secret: string
  rawBody: string
  signature: string | null
  legacySignature: string | null
}): boolean {
  const expected = createHmac("sha256", opts.secret).update(opts.rawBody).digest("hex")
  const header = opts.signature ?? opts.legacySignature
  if (!header || typeof header !== "string") return false
  return timingSafeEqualHex(expected, header.toLowerCase())
}

function normalizeMongoId(value: unknown): string | null {
  if (typeof value === "string" && value.trim().length > 0) {
    return value.trim()
  }
  if (
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    typeof (value as { $oid?: unknown }).$oid === "string" &&
    (value as { $oid: string }).$oid.trim().length > 0
  ) {
    return (value as { $oid: string }).$oid.trim()
  }
  return null
}

function pickString(...values: unknown[]): string | null {
  for (const v of values) {
    if (typeof v === "string" && v.trim().length > 0) return v.trim()
  }
  return null
}

function providerFromPlatformString(platform: string): Provider | null {
  const normalized = platform.toLowerCase().trim()
  if (normalized === Provider.instagram) return Provider.instagram
  if (normalized === Provider.facebook || normalized.includes("facebook")) {
    return Provider.facebook
  }
  if (normalized === Provider.tiktok) return Provider.tiktok
  return null
}

export function resolveWebhookProvider(params: {
  account: UnknownRecord | null | undefined
  payloadPlatform: unknown
}): Provider | null {
  const fromAccount =
    typeof params.account?.platform === "string"
      ? providerFromPlatformString(params.account.platform as string)
      : null

  if (fromAccount) return fromAccount

  if (typeof params.payloadPlatform === "string") {
    return providerFromPlatformString(params.payloadPlatform)
  }
  return null
}

export async function resolveZernioMessageWebhookChannelAccount(
  payload: UnknownRecord,
): Promise<Pick<ChannelAccount, "id" | "workspaceId" | "provider"> | null> {
  const accountPayload =
    typeof payload.account === "object" &&
    payload.account !== null &&
    !Array.isArray(payload.account)
      ? (payload.account as UnknownRecord)
      : null

  const provider = resolveWebhookProvider({
    account: accountPayload ?? undefined,
    payloadPlatform: payload.platform,
  })
  if (!provider) return null

  const mongoId = accountPayload
    ? normalizeMongoId(accountPayload._id) ?? normalizeMongoId(accountPayload.id)
    : null
  const socialId = accountPayload
    ? pickString(accountPayload.accountId, accountPayload.platformAccountId)
    : null

  if (!mongoId && !socialId) return null

  const candidates = await prisma.channelAccount.findMany({
    where: {
      provider,
      status: { in: ["connected", "active"] },
    },
    select: {
      id: true,
      workspaceId: true,
      provider: true,
      externalId: true,
      credentials: true,
      accessTokenEncrypted: true,
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  })

  for (const row of candidates) {
    if (!getZernioChannelConfig(row)) continue
    const c = readZernioCredentials(row.credentials)

    const mongoHit =
      !!mongoId &&
      (c.zernioAccountId === mongoId || c.zernioSocialAccountId === mongoId)

    const socialHit =
      !!socialId &&
      (c.zernioSocialAccountId === socialId ||
        row.externalId === socialId ||
        c.zernioAccountId === socialId)

    if (mongoHit || socialHit) {
      return {
        id: row.id,
        workspaceId: row.workspaceId,
        provider: row.provider,
      }
    }
  }

  return null
}
