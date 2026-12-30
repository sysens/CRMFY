import { createHmac, timingSafeEqual } from "node:crypto"

import type { ChannelAccount, Prisma } from "@prisma/client"

import { prisma } from "@/lib/server/db"
import { logger } from "@/lib/server/logger"
import {
  getZernioChannelConfig,
  readZernioCredentials,
} from "@/lib/server/zernio-inbox-config"
import { Provider } from "@/lib/shared/prisma-enums"

type UnknownRecord = Record<string, unknown>

export const ZERNIO_WEBHOOK_MESSAGE_EVENTS = new Set(["message.received", "message.sent"])
/** Saqlangan xabar o'zgargani haqidagi event'lar: chatning vaqti o'zgarmaydi, oddiy sync uni ko'rmaydi. */
export const ZERNIO_WEBHOOK_MESSAGE_CHANGE_EVENTS = new Set([
  "message.read",
  "message.edited",
  "message.deleted",
])

const HMAC_SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/

export function verifyZernioWebhookSignature(opts: {
  secret: string
  rawBody: string
  signature: string | null
  legacySignature: string | null
}): boolean {
  const header = opts.signature ?? opts.legacySignature
  if (!header || typeof header !== "string") return false
  const provided = header.trim().toLowerCase()
  if (!HMAC_SHA256_HEX_PATTERN.test(provided)) return false

  const expected = createHmac("sha256", opts.secret).update(opts.rawBody).digest()
  return timingSafeEqual(expected, Buffer.from(provided, "hex"))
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

export type ZernioWebhookChannelAccountMatch = Pick<ChannelAccount, "id" | "workspaceId" | "provider">

/**
 * Bir xil Zernio akkaunt (bir nechta workspace bir xil IG/FB akkauntni ulagan holat)
 * uchun nazariy chegaradan ortiq qatorlarni o'qimaslik uchun himoya limiti.
 */
const ZERNIO_WEBHOOK_MAX_MATCHES = 50

function zernioAccountIdentityFilters(params: {
  mongoId: string | null
  socialId: string | null
}): Prisma.ChannelAccountWhereInput[] {
  const filters: Prisma.ChannelAccountWhereInput[] = []
  if (params.socialId) {
    filters.push(
      { externalId: params.socialId },
      { credentials: { path: ["zernioSocialAccountId"], equals: params.socialId } },
      { credentials: { path: ["zernioAccountId"], equals: params.socialId } },
    )
  }
  if (params.mongoId) {
    filters.push(
      { externalId: params.mongoId },
      { credentials: { path: ["zernioAccountId"], equals: params.mongoId } },
      { credentials: { path: ["zernioSocialAccountId"], equals: params.mongoId } },
    )
  }
  return filters
}

/**
 * Zernio webhook payload'idagi akkaunt identifikatorlari bo'yicha barcha mos
 * (ulangan) ChannelAccount'larni topadi.
 *
 * - DB'da to'g'ridan-to'g'ri qidiriladi (oldingi "eng yangi 100 ta akkaunt"
 *   skan qilish o'rniga) — har qanday miqdordagi akkauntlarda ishlaydi.
 * - `status = disconnected` (soft-disconnect) qatorlar hisobga olinmaydi.
 * - Bir nechta workspace (yoki kanal) bir xil Zernio akkauntni ulagan bo'lsa,
 *   HAMMASI qaytariladi: webhook faqat har bir kanalning o'z API kaliti bilan
 *   pull-sync'ni ishga tushiradi (payload'dagi xabar to'g'ridan-to'g'ri
 *   yozilmaydi), shuning uchun hammasiga yetkazish xavfsiz va xabar yo'qolmaydi.
 */
export async function resolveZernioMessageWebhookChannelAccounts(
  payload: UnknownRecord,
): Promise<ZernioWebhookChannelAccountMatch[]> {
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
  if (!provider) return []

  const mongoId = accountPayload
    ? normalizeMongoId(accountPayload._id) ?? normalizeMongoId(accountPayload.id)
    : null
  const socialId = accountPayload
    ? pickString(accountPayload.accountId, accountPayload.platformAccountId)
    : null

  if (!mongoId && !socialId) return []

  const candidates = await prisma.channelAccount.findMany({
    where: {
      provider,
      status: { in: ["connected", "active"] },
      OR: zernioAccountIdentityFilters({ mongoId, socialId }),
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
    take: ZERNIO_WEBHOOK_MAX_MATCHES,
  })

  const matches: ZernioWebhookChannelAccountMatch[] = []

  for (const row of candidates) {
    if (!getZernioChannelConfig(row)) continue
    const c = readZernioCredentials(row.credentials)

    const mongoHit =
      !!mongoId &&
      (c.zernioAccountId === mongoId ||
        c.zernioSocialAccountId === mongoId ||
        row.externalId === mongoId)

    const socialHit =
      !!socialId &&
      (c.zernioSocialAccountId === socialId ||
        row.externalId === socialId ||
        c.zernioAccountId === socialId)

    if (!mongoHit && !socialHit) continue

    matches.push({
      id: row.id,
      workspaceId: row.workspaceId,
      provider: row.provider,
    })
  }

  if (matches.length > 1) {
    logger.info(
      {
        provider,
        matchCount: matches.length,
        workspaceIds: [...new Set(matches.map((match) => match.workspaceId))],
      },
      "[zernio] webhook: account matched multiple channel accounts; delivering to all"
    )
  }

  return matches
}

/** Payload'dagi chat identifikatorlari: platforma ID'si CRM'dagi `externalChatId` bilan bir xil. */
export function zernioWebhookConversationIds(payload: UnknownRecord): string[] {
  const conversation = payload.conversation
  if (typeof conversation !== "object" || conversation === null) return []
  const { platformConversationId, id } = conversation as UnknownRecord
  return [pickString(platformConversationId), pickString(id)].filter((value) => value !== null)
}

/** @deprecated `resolveZernioMessageWebhookChannelAccounts` dan foydalaning. */
export async function resolveZernioMessageWebhookChannelAccount(
  payload: UnknownRecord,
): Promise<ZernioWebhookChannelAccountMatch | null> {
  const matches = await resolveZernioMessageWebhookChannelAccounts(payload)
  return matches[0] ?? null
}
