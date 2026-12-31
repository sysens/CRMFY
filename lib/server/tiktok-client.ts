import type { Prisma } from "@prisma/client"

import { prisma } from "./db"
import { Provider, Direction, MessageStatus, TimelineEntityType } from "@/lib/shared/prisma-enums"
import { emitEvent, recordTimelineEvent } from "./events"
import { ensureLeadSource } from "./lead-sources"
import { broadcastRealtime } from "./realtime"
import { logger } from "./logger"
import { decryptSecret, encryptSecret } from "./crypto"
import { uploadRemoteMediaToR2 } from "./media-storage"
import { startConversationSla, stopConversationSla } from "./inbox/conversation-sla"
import { resetConversationUnreadCountByConversationId } from "./inbox/read-state"
import { findLinkedContactId, restoreContactOnInbound } from "./services/contact/contact.repository"
import { ensureLeadForConversation } from "./services/inbox-lead-bridge"
import { readZernioCredentials } from "./zernio-inbox-config"

const TIKTOK_BUSINESS_API =
  process.env.TIKTOK_BUSINESS_API_BASE_URL || "https://business-api.tiktok.com/open_api/v1.3"
// TikTok akkaunt egasining ruxsati. Reklama kabineti oqimi (portal/auth) bergan token DM API'da ishlamaydi.
const TIKTOK_AUTHORIZE_URL = "https://www.tiktok.com/v2/auth/authorize/"
const TIKTOK_DM_SCOPES = ["message.list.read", "message.list.send"]
const TIKTOK_SCOPES = ["user.info.basic", "user.account.type", ...TIKTOK_DM_SCOPES, "message.list.manage"]

const TOKEN_REFRESH_MARGIN_MS = 5 * 60_000
const TIKTOK_REQUEST_TIMEOUT_MS = 10_000
// Refresh token muddati o'tgan (40103), noto'g'ri (40107) yoki TikTok akkaunt autentifikatsiyasi rad etilgan (40131).
const TOKEN_REFUSED_CODES = new Set([40103, 40107, 40131])
// Access token muddati o'tgan yoki bekor qilingan.
const ACCESS_TOKEN_REFUSED_CODES = new Set([40102, 40105])

interface TikTokAccountTokenData {
  access_token?: string
  expires_in?: number
  open_id?: string
  refresh_token?: string
  refresh_token_expires_in?: number
  scope?: string
}

type TikTokAccountToken = TikTokAccountTokenData & {
  access_token: string
  open_id: string
  refresh_token: string
}

class TikTokTokenError extends Error {
  constructor(message: string, readonly code: number | undefined) {
    super(message)
    this.name = "TikTokTokenError"
  }
}

interface TikTokBusinessApiResponse<TData> {
  code?: number
  message?: string
  request_id?: string
  data?: TData
}

interface TikTokBusinessSendData {
  message?: {
    message_id?: string
  }
  message_id?: string
}

/** Ulash havolasini uni ochgan brauzerga bog'laydi: qiymati — state imzosi. */
export const TIKTOK_OAUTH_COOKIE = { name: "tiktok_oauth", path: "/api/integrations/tiktok/callback" }
export const TIKTOK_OAUTH_TTL_SECONDS = 10 * 60

/** TikTok faqat "/" bilan tugaydigan redirect URL'ni qabul qiladi; Next uni query bilan birga slashsiz route'ga o'tkazadi. */
export function getTikTokRedirectUri(appUrl: string): string {
  return `${appUrl}/api/integrations/tiktok/callback/`
}

export function buildTikTokBusinessOAuthUrl(
  appId: string,
  redirectUri: string,
  state: string
): string {
  const url = new URL(TIKTOK_AUTHORIZE_URL)
  url.searchParams.set("client_key", appId)
  url.searchParams.set("scope", TIKTOK_SCOPES.join(","))
  url.searchParams.set("response_type", "code")
  url.searchParams.set("redirect_uri", redirectUri)
  url.searchParams.set("state", state)
  // Bu parametrsiz avval ruxsat bergan akkaunt `code`siz qaytariladi.
  url.searchParams.set("disable_auto_auth", "1")
  return url.toString()
}

async function requestTikTokAccountToken(
  path: string,
  params: Record<string, string>
): Promise<TikTokAccountToken> {
  const clientId = process.env.TIKTOK_BUSINESS_APP_ID
  const clientSecret = process.env.TIKTOK_BUSINESS_APP_SECRET
  if (!clientId || !clientSecret) {
    throw new Error("TikTok Business App ID yoki Secret topilmadi")
  }

  const response = await fetch(`${TIKTOK_BUSINESS_API}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, ...params }),
    signal: AbortSignal.timeout(TIKTOK_REQUEST_TIMEOUT_MS),
  })

  const result = (await response.json().catch(() => ({}))) as TikTokBusinessApiResponse<TikTokAccountTokenData>
  const { access_token, open_id, refresh_token } = result.data ?? {}
  if (result.code !== 0 || !access_token || !open_id || !refresh_token) {
    throw new TikTokTokenError(result.message || "TikTok access token olishda xatolik", result.code)
  }

  return { ...result.data, access_token, open_id, refresh_token }
}

export async function exchangeTikTokAuthCode(
  authCode: string,
  redirectUri: string
): Promise<TikTokAccountToken> {
  const token = await requestTikTokAccountToken("/tt_user/oauth2/token/", {
    grant_type: "authorization_code",
    auth_code: authCode,
    redirect_uri: redirectUri,
  })

  const granted = (token.scope ?? "").split(",").map((scope) => scope.trim())
  if (!TIKTOK_DM_SCOPES.every((scope) => granted.includes(scope))) {
    throw new Error("TikTok'da xabarlarni o'qish va yuborish ruxsati berilmadi. Qayta ulab, barcha ruxsatlarni yoqing")
  }

  return token
}

function expiresAtIso(seconds: number | undefined): string | null {
  return seconds ? new Date(Date.now() + seconds * 1000).toISOString() : null
}

/** Ulash va token yangilash ChannelAccount'ga bir xil ustunlarni yozadi. */
export function toTikTokTokenColumns(token: TikTokAccountToken) {
  return {
    accessTokenEncrypted: encryptSecret(token.access_token),
    status: "connected",
    credentials: {
      mode: "business",
      businessId: token.open_id,
      scope: token.scope ?? "",
      expiresAt: expiresAtIso(token.expires_in),
      refreshTokenEncrypted: encryptSecret(token.refresh_token),
      refreshTokenExpiresAt: expiresAtIso(token.refresh_token_expires_in),
    },
  }
}

export function isTikTokTokenRefused(error: unknown): boolean {
  return error instanceof Error && ACCESS_TOKEN_REFUSED_CODES.has((error as { code?: unknown }).code as number)
}

export async function sendTikTokMessage(
  accessToken: string,
  businessId: string,
  conversationId: string,
  text: string
): Promise<{ message_id?: string }> {
  if (!businessId) {
    throw new Error("TikTok Business ID topilmadi")
  }
  if (!conversationId) {
    throw new Error("TikTok conversation ID topilmadi")
  }

  const response = await fetch(`${TIKTOK_BUSINESS_API}/business/message/send/`, {
    method: "POST",
    headers: {
      "Access-Token": accessToken,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      business_id: businessId,
      recipient_type: "CONVERSATION",
      recipient: conversationId,
      message_type: "TEXT",
      text: { body: text },
    }),
    signal: AbortSignal.timeout(20_000),
  })

  const data = (await response.json().catch(() => ({}))) as TikTokBusinessApiResponse<TikTokBusinessSendData>
  if (!response.ok || data.code !== 0) {
    throw Object.assign(new Error(data.message || "TikTok xabar yuborishda xatolik"), {
      code: data.code,
      status: response.status,
    })
  }

  return {
    message_id: data.data?.message?.message_id || data.data?.message_id,
  }
}

function parseJsonObject(value: string | undefined): Record<string, unknown> | null {
  if (!value) return null
  try {
    return asObject(JSON.parse(value))
  } catch {
    return null
  }
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null
}

function pickString(source: Record<string, unknown> | null, ...keys: string[]): string | undefined {
  if (!source) return undefined
  for (const key of keys) {
    const value = source[key]
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim()
    }
  }
  return undefined
}

function isGenericTikTokContactName(name: string | null | undefined): boolean {
  return !name || /^TikTok User\b/i.test(name)
}

function extractHttpUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return undefined
    return trimmed
  } catch {
    return undefined
  }
}

function decryptOrNull(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null
  try {
    return decryptSecret(value)
  } catch {
    // Ochib bo'lmagan ciphertext'ni token sifatida qaytarmaymiz — kalitsiz deb hisoblaymiz
    return null
  }
}

/** Refresh tokensiz akkaunt (eski reklama yoki Login Kit ulanishi) DM yubora ham, qabul qila ham olmaydi. */
export function isTikTokReconnectRequired(account: {
  status: string
  credentials: Prisma.JsonValue | null
}): boolean {
  if (account.status === "error") return true
  return (
    !readZernioCredentials(account.credentials).zernioApiKey &&
    !asObject(account.credentials)?.refreshTokenEncrypted
  )
}

/**
 * Amaldagi access tokenni qaytaradi; muddati (24 soat) tugayotgan bo'lsa yangilaydi.
 * `null` — akkauntni qayta ulash kerak. Vaqtinchalik xatolar (tarmoq, limit) throw bo'ladi.
 * `refusedToken` — TikTok rad etgan token: muddati tugamagan bo'lsa ham u qaytarilmaydi.
 */
export async function getTikTokAccessToken(
  channelAccountId: string,
  refusedToken: string | null = null
): Promise<string | null> {
  const query = {
    where: { id: channelAccountId },
    select: { accessTokenEncrypted: true, credentials: true },
  }
  const readFreshToken = (account: { accessTokenEncrypted: string; credentials: Prisma.JsonValue | null }) => {
    const expiresAt = Date.parse(String(asObject(account.credentials)?.expiresAt))
    const token = expiresAt - TOKEN_REFRESH_MARGIN_MS > Date.now() ? decryptOrNull(account.accessTokenEncrypted) : null
    return token === refusedToken ? null : token
  }

  const account = await prisma.channelAccount.findUnique(query)
  // Zernio orqali ulangan akkauntda bu ustunda Zernio kaliti turadi, uni TikTok'ga yubormaymiz.
  if (!account?.accessTokenEncrypted || readZernioCredentials(account.credentials).zernioApiKey) return null

  const freshToken = readFreshToken(account)
  if (freshToken) return freshToken

  return prisma.$transaction(
    async (tx) => {
      // TikTok har yangilashda refresh tokenni almashtiradi: parallel yuborishlar uni faqat bir marta ishlatsin.
      const advisoryKey = `tiktok-token|${channelAccountId}`
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${advisoryKey}))`

      const current = await tx.channelAccount.findUnique(query)
      if (!current?.accessTokenEncrypted) return null
      const refreshedByOther = readFreshToken(current)
      if (refreshedByOther) return refreshedByOther

      const refreshToken = decryptOrNull(asObject(current.credentials)?.refreshTokenEncrypted)
      let token: TikTokAccountToken | null = null
      if (refreshToken) {
        try {
          token = await requestTikTokAccountToken("/tt_user/oauth2/refresh_token/", {
            grant_type: "refresh_token",
            refresh_token: refreshToken,
          })
        } catch (error) {
          if (!(error instanceof TikTokTokenError) || !TOKEN_REFUSED_CODES.has(error.code ?? 0)) throw error
          logger.warn({ err: error, channelAccountId }, "[tiktok] refresh token refused, reconnect required")
        }
      }

      await tx.channelAccount.updateMany({
        // Shu orada qayta ulangan yoki uzilgan akkaunt ustidan yozmaymiz.
        where: { id: channelAccountId, accessTokenEncrypted: current.accessTokenEncrypted },
        data: token ? toTikTokTokenColumns(token) : { status: "error" },
      })
      return token?.access_token ?? null
    },
    { maxWait: 10_000, timeout: 2 * TIKTOK_REQUEST_TIMEOUT_MS }
  )
}

interface TikTokMessage {
  direction: Direction
  peerOpenId: string
  profileName: string | undefined
  conversationExternalId: string
  messageId: string
  messageAt: Date
  text: string
  type: string | undefined
  mediaId: string | undefined
  mediaUrl: string | undefined
}

function readTikTokMessageText(type: string | undefined, body: Record<string, unknown> | null): string {
  switch (type) {
    case "text":
      return pickString(body, "body") ?? "[Media]"
    case "share_post":
      return pickString(body, "embed_url") ?? "[Post]"
    case "template": {
      const cards = Array.isArray(body?.elements) ? body.elements : []
      return pickString(asObject(cards[0]), "title") ?? "[Template]"
    }
    case "image":
      return "[Image]"
    case "video":
      return "[Video]"
    case "sticker":
    case "emoji":
      return "[Sticker]"
    default:
      return "[Media]"
  }
}

/**
 * TikTok Business Messaging webhook'i: `user_openid` — bizning akkaunt, mijoz esa JSON-string
 * `content` ichidagi from_user/to_user'da. Yo'nalish faqat event nomidan aniqlanadi.
 * Xabar bo'lmagan eventlar (o'qildi belgisi, reaksiya, referral, matnsiz im_receive_msg_eu) uchun null.
 */
function parseTikTokMessage(event: Record<string, unknown>): TikTokMessage | null {
  const incoming = event.event === "im_receive_msg"
  if (!incoming && event.event !== "im_send_msg") {
    logger.info({ event: event.event }, "[tiktok webhook] event without message content ignored")
    return null
  }

  const content = parseJsonObject(pickString(event, "content"))
  const type = pickString(content, "type")
  if (type === "reaction") return null

  const peerOpenId = pickString(asObject(incoming ? content?.from_user : content?.to_user), "id")
  const conversationExternalId = pickString(content, "conversation_id")
  const messageId = pickString(content, "message_id")
  if (!peerOpenId || !conversationExternalId || !messageId) {
    logger.warn(
      { event: event.event, type, hasPeer: Boolean(peerOpenId), hasConversation: Boolean(conversationExternalId) },
      "[tiktok webhook] message event without required ids"
    )
    return null
  }

  const body = type ? asObject(content?.[type]) : null
  const timestampMs = Number(content?.timestamp)
  return {
    direction: incoming ? Direction.in : Direction.out,
    peerOpenId,
    profileName: pickString(content, incoming ? "from" : "to"),
    conversationExternalId,
    messageId,
    messageAt: timestampMs > 0 ? new Date(timestampMs) : new Date(),
    text: readTikTokMessageText(type, body),
    type,
    mediaId: pickString(body, "media_id"),
    mediaUrl: type === "sticker" || type === "emoji" ? extractHttpUrl(body?.url) : undefined,
  }
}

/** Fayl yuklanmasa ham xabar o'rinbosar matn bilan saqlanadi, shuning uchun bu funksiya throw qilmaydi. */
async function storeTikTokMedia(
  workspaceId: string,
  channelAccountId: string,
  businessId: string | undefined,
  message: TikTokMessage
): Promise<{ url: string; mediaType: string } | null> {
  try {
    let remoteUrl = message.mediaUrl
    let requestInit: RequestInit | undefined
    if (message.mediaId && businessId) {
      const accessToken = await getTikTokAccessToken(channelAccountId)
      if (!accessToken) return null
      const response = await fetch(`${TIKTOK_BUSINESS_API}/business/message/media/download/`, {
        method: "POST",
        headers: { "Access-Token": accessToken, "Content-Type": "application/json" },
        body: JSON.stringify({
          business_id: businessId,
          conversation_id: message.conversationExternalId,
          message_id: message.messageId,
          media_id: message.mediaId,
          media_type: message.type === "video" ? "VIDEO" : "IMAGE",
        }),
        signal: AbortSignal.timeout(TIKTOK_REQUEST_TIMEOUT_MS),
      })
      const result = (await response.json()) as TikTokBusinessApiResponse<{ download_url?: string }>
      if (result.code !== 0) throw new Error(result.message || "TikTok media download refused")
      remoteUrl = extractHttpUrl(result.data?.download_url)
      requestInit = { headers: { "x-user": accessToken } }
    }
    if (!remoteUrl) return null

    return await uploadRemoteMediaToR2({
      workspaceId,
      provider: "tiktok",
      remoteUrl,
      mediaTypeHint: message.type === "video" ? "video/mp4" : "image/jpeg",
      sourceId: message.messageId,
      folder: "inbound",
      requestInit,
    })
  } catch (error) {
    logger.warn({ err: error, channelAccountId, messageId: message.messageId }, "[tiktok webhook] media download failed")
    return null
  }
}

export async function processTikTokWebhook(
  workspaceId: string,
  channelAccountId: string,
  event: Record<string, unknown>,
  ownOpenId?: string
): Promise<void> {
  const message = parseTikTokMessage(event)
  if (!message) return

  const { direction, peerOpenId, profileName, conversationExternalId, messageId, messageAt, text } = message
  const media = await storeTikTokMedia(workspaceId, channelAccountId, ownOpenId, message)
  const unreadIncrement = direction === Direction.in ? 1 : 0

  // find identity -> create contact -> create identity -> conversation -> message runs in
  // one transaction under a per-peer advisory lock, so concurrent first messages can't create
  // duplicate contacts/conversations and duplicates never bump the unread counter.
  const persisted = await prisma.$transaction(async (tx) => {
    const advisoryKey = `${workspaceId}|${Provider.tiktok}|${peerOpenId}`
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${advisoryKey}))`

    const duplicate = await tx.message.findFirst({
      where: {
        workspaceId,
        externalMessageId: messageId,
      },
      select: {
        id: true,
      },
    })
    if (duplicate) {
      return null
    }

    const existingIdentity = await tx.contactIdentity.findUnique({
      where: {
        workspaceId_provider_externalId: {
          workspaceId,
          provider: Provider.tiktok,
          externalId: peerOpenId,
        },
      },
      include: {
        contact: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    })

    const linkedContactId = await findLinkedContactId(
      { workspaceId, channelAccountId, externalChatId: conversationExternalId },
      tx
    )
    let contactId = linkedContactId ?? existingIdentity?.contactId
    if (!contactId) {
      const leadSource = await ensureLeadSource(workspaceId, "tiktok", "TikTok")
      const contact = await tx.contact.create({
        data: {
          workspaceId,
          name: profileName || `TikTok User ${peerOpenId.slice(-6)}`,
          leadSourceId: leadSource.id,
        },
      })
      contactId = contact.id
      await tx.contactIdentity.create({
        data: {
          workspaceId,
          contactId,
          provider: Provider.tiktok,
          externalId: peerOpenId,
          username: profileName,
          firstName: profileName,
        },
      })
    } else if (
      profileName &&
      contactId === existingIdentity?.contactId &&
      isGenericTikTokContactName(existingIdentity.contact?.name)
    ) {
      await tx.contact.update({
        where: { id: contactId },
        data: { name: profileName },
      })
    }
    if (existingIdentity && direction === Direction.in) {
      contactId = await restoreContactOnInbound({ workspaceId, contactId, provider: Provider.tiktok }, tx)
    }

    const conversation = await tx.conversation.upsert({
      where: {
        workspaceId_channelAccountId_externalChatId: {
          workspaceId,
          channelAccountId,
          externalChatId: conversationExternalId,
        },
      },
      update: {
        contactId,
        channelAccountId,
      },
      create: {
        workspaceId,
        channelAccountId,
        externalChatId: conversationExternalId,
        contactId,
        lastMessageAt: messageAt,
        unreadCount: 0,
      },
    })

    // ON CONFLICT DO NOTHING keeps the interactive transaction usable on duplicates.
    const inserted = await tx.message.createMany({
      data: [
        {
          workspaceId,
          conversationId: conversation.id,
          direction,
          externalMessageId: messageId,
          text,
          mediaUrl: media?.url,
          mediaType: media?.mediaType,
          status: MessageStatus.sent,
          createdAt: messageAt,
        },
      ],
      skipDuplicates: true,
    })
    if (inserted.count === 0) {
      return null
    }
    const savedMessage = await tx.message.findFirst({
      where: { workspaceId, conversationId: conversation.id, externalMessageId: messageId },
    })
    if (!savedMessage) {
      throw new Error("tiktok_message_not_persisted")
    }

    if (unreadIncrement > 0) {
      await tx.conversation.update({
        where: { id: conversation.id },
        data: {
          unreadCount: { increment: unreadIncrement },
          archivedAt: null,
          deletedAt: null,
          ...startConversationSla(messageAt),
        },
      })
    }

    // Only move lastMessageAt forward (late webhook deliveries must not rewind it).
    await tx.conversation.updateMany({
      where: {
        id: conversation.id,
        OR: [{ lastMessageAt: null }, { lastMessageAt: { lt: messageAt } }],
      },
      data: { lastMessageAt: messageAt },
    })

    return { conversation, contactId, savedMessage }
  })

  if (!persisted) {
    logger.debug({ messageId }, "[tiktok webhook] duplicate message ignored")
    return
  }

  const { conversation, contactId, savedMessage } = persisted

  if (direction === Direction.in) {
    await ensureLeadForConversation({
      workspaceId,
      conversationId: conversation.id,
      contactId,
      provider: Provider.tiktok,
      providerLabel: "TikTok",
    })
  } else {
    // TikTok ilovasidan javob berilgan suhbat o'qilgan va javob berilgan hisoblanadi.
    await resetConversationUnreadCountByConversationId({
      workspaceId,
      conversationId: conversation.id,
      source: "tiktok_outgoing_activity",
    })
    await stopConversationSla({ workspaceId, id: conversation.id }, messageAt)
  }

  await recordTimelineEvent({
    workspaceId,
    entityType: TimelineEntityType.conversation,
    entityId: conversation.id,
    type: direction === Direction.in ? "message.received.tiktok" : "conversation.message_sent",
    payload:
      direction === Direction.in
        ? { messageId: savedMessage.id, text }
        : {
            provider: "tiktok",
            messageId: savedMessage.id,
            externalMessageId: savedMessage.externalMessageId,
            text,
            mediaUrl: savedMessage.mediaUrl,
            mediaType: savedMessage.mediaType,
          },
  })

  await emitEvent({
    name: direction === Direction.in ? "message.received" : "message.sent",
    workspaceId,
    entityType: TimelineEntityType.conversation,
    entityId: conversation.id,
    payload: {
      conversationId: conversation.id,
      messageId: savedMessage.id,
      channel: Provider.tiktok,
      ...(direction === Direction.out ? { status: "sent" } : {}),
    },
  })

  void broadcastRealtime(workspaceId, {
    type: direction === Direction.in ? "message.received" : "message.sent",
    payload: {
      conversationId: conversation.id,
      messageId: savedMessage.id,
      ...(direction === Direction.out ? { status: "sent" } : {}),
      message: {
        id: savedMessage.id,
        text: savedMessage.text,
        mediaType: savedMessage.mediaType,
        mediaUrl: savedMessage.mediaUrl,
        hasMedia: Boolean(savedMessage.mediaUrl),
        direction: savedMessage.direction,
        createdAt: savedMessage.createdAt,
      },
    },
  }).catch((err: unknown) => {
    logger.warn({ err, conversationId: conversation.id }, "[tiktok webhook] realtime broadcast failed")
  })
}
