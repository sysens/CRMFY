import { prisma } from "./db"
import { Provider, Direction, MessageStatus, TimelineEntityType } from "@/lib/shared/prisma-enums"
import { emitEvent, recordTimelineEvent } from "./events"
import { ensureLeadSource } from "./lead-sources"
import { broadcastRealtime } from "./realtime"
import { logger } from "./logger"
import { decryptSecret } from "./crypto"
import { uploadRemoteMediaToR2 } from "./media-storage"

const TIKTOK_BUSINESS_API =
  process.env.TIKTOK_BUSINESS_API_BASE_URL || "https://business-api.tiktok.com/open_api/v1.3"
const TIKTOK_BUSINESS_OAUTH_URL =
  process.env.TIKTOK_BUSINESS_OAUTH_URL || "https://business-api.tiktok.com/portal/auth"

interface TikTokTokenResponse {
  access_token: string
  open_id: string
  refresh_token: string
  expires_in: number
  refresh_expires_in: number
  scope: string
  token_type: string
  error?: string
  error_description?: string
}

interface TikTokBusinessTokenResponse {
  access_token: string
  advertiser_ids?: string[]
  scope?: number[]
  token_type?: string
  expires_in?: number
  refresh_token?: string
  refresh_token_expires_in?: number
  open_id?: string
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

export async function exchangeTikTokCodeForToken(
  code: string,
  clientKey: string,
  clientSecret: string,
  redirectUri: string,
  codeVerifier: string
): Promise<TikTokTokenResponse> {
  const response = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_key: clientKey,
      client_secret: clientSecret,
      code,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    }),
  })

  const data = await response.json()

  if (!response.ok || data.error) {
    throw new Error(data.error_description || data.message || "TikTok token olishda xatolik")
  }

  return data
}

export function buildTikTokBusinessOAuthUrl(
  appId: string,
  redirectUri: string,
  state: string
): string {
  const url = new URL(TIKTOK_BUSINESS_OAUTH_URL)
  url.searchParams.set("app_id", appId)
  url.searchParams.set("state", state)
  url.searchParams.set("redirect_uri", redirectUri)
  return url.toString()
}

export async function exchangeTikTokBusinessAuthCode(
  authCode: string,
  appId: string,
  secret: string
): Promise<TikTokBusinessTokenResponse> {
  const response = await fetch(`${TIKTOK_BUSINESS_API}/oauth2/access_token/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      app_id: appId,
      secret,
      auth_code: authCode,
      return_advertiser_ids: true,
    }),
  })

  const result = (await response.json()) as TikTokBusinessApiResponse<TikTokBusinessTokenResponse>
  if (!response.ok || result.code !== 0 || !result.data?.access_token) {
    throw new Error(result.message || "TikTok Business access token olishda xatolik")
  }

  return result.data
}

// PKCE helper functions
function generateCodeVerifier(): string {
  const array = new Uint8Array(32)
  crypto.getRandomValues(array)
  return Array.from(array, (byte) => byte.toString(16).padStart(2, "0")).join("")
}

async function generateCodeChallenge(verifier: string): Promise<string> {
  const encoder = new TextEncoder()
  const data = encoder.encode(verifier)
  const digest = await crypto.subtle.digest("SHA-256", data)
  const base64 = btoa(String.fromCharCode(...new Uint8Array(digest)))
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

export async function buildTikTokOAuthUrl(
  clientKey: string,
  redirectUri: string,
  state: string
): Promise<{ url: string; codeVerifier: string }> {
  // TikTok Login Kit scope
  const scopes = "user.info.basic"

  const codeVerifier = generateCodeVerifier()
  const codeChallenge = await generateCodeChallenge(codeVerifier)

  const url = new URL("https://www.tiktok.com/v2/auth/authorize/")
  url.searchParams.set("client_key", clientKey)
  url.searchParams.set("redirect_uri", redirectUri)
  url.searchParams.set("scope", scopes)
  url.searchParams.set("response_type", "code")
  url.searchParams.set("state", state)
  url.searchParams.set("code_challenge", codeChallenge)
  url.searchParams.set("code_challenge_method", "S256")

  return { url: url.toString(), codeVerifier }
}

export async function getTikTokUserInfo(accessToken: string) {
  const response = await fetch("https://open.tiktokapis.com/v2/user/info/?fields=open_id,union_id,avatar_url,display_name", {
    headers: {
      "Authorization": `Bearer ${accessToken}`,
    },
  })

  const data = await response.json()
  logger.info({ data }, "[TikTok user info response]")

  if (!response.ok) {
    throw new Error(data.error?.message || `TikTok user info olishda xatolik: ${response.status}`)
  }

  // TikTok v2 API javob formati: { data: { user: {...} }, error: {...} }
  if (data.error && data.error.code !== "ok") {
    throw new Error(data.error.message || "TikTok API xatoligi")
  }

  // User ma'lumotlari yo'q bo'lsa default qaytarish
  const user = data.data?.user || {}
  return {
    open_id: user.open_id || "",
    display_name: user.display_name || "TikTok User",
    avatar_url: user.avatar_url || "",
    union_id: user.union_id || "",
  }
}

export async function getTikTokBusinessUserInfo(accessToken: string) {
  const response = await fetch(`${TIKTOK_BUSINESS_API}/business/account/info/`, {
    headers: {
      "Access-Token": accessToken,
    },
  })

  const data = await response.json()

  if (!response.ok || data.code !== 0) {
    throw new Error(data.message || "TikTok API xatoligi")
  }

  return data.data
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
  })

  const data = (await response.json().catch(() => ({}))) as TikTokBusinessApiResponse<TikTokBusinessSendData>
  if (!response.ok) {
    throw new Error(data.message || "TikTok xabar yuborishda xatolik")
  }

  if (data.code !== 0) {
    throw new Error(data.message || "TikTok API xatoligi")
  }

  return {
    message_id: data.data?.message?.message_id || data.data?.message_id,
  }
}

interface TikTokWebhookEvent {
  event_type?: string
  event?: string
  data?: {
    business_id?: string
    conversation_id?: string
    sender_open_id?: string
    recipient_open_id?: string
    user_openid?: string
    open_id?: string
    message_content?: {
      text?: string
      type?: string
      url?: string
      media_url?: string
      image_url?: string
      video_url?: string
      audio_url?: string
      file_url?: string
      mime_type?: string
    }
    content?: string
    message_id?: string
    create_time?: number
    timestamp?: number
  }
  business_id?: string
  conversation_id?: string
  sender_open_id?: string
  recipient_open_id?: string
  user_openid?: string
  open_id?: string
  message_content?: {
    text?: string
    type?: string
    url?: string
    media_url?: string
    image_url?: string
    video_url?: string
    audio_url?: string
    file_url?: string
    mime_type?: string
  }
  content?: string
  message_id?: string
  create_time?: number
  timestamp?: number
}

function extractTikTokMessageText(content: string | undefined): string | undefined {
  if (!content) return undefined

  try {
    const parsed = JSON.parse(content) as { text?: unknown }
    if (typeof parsed.text === "string" && parsed.text.trim().length > 0) {
      return parsed.text.trim()
    }
  } catch {
    // not JSON, fallback to raw content
  }

  const trimmed = content.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function parseJsonObject(value: string | undefined): Record<string, unknown> | null {
  if (!value) return null
  try {
    return asObject(JSON.parse(value))
  } catch {
    return null
  }
}

function parseTikTokTimestamp(value: unknown): Date {
  const numeric = Number(value)
  if (!Number.isFinite(numeric) || numeric <= 0) return new Date()
  if (numeric > 10_000_000_000) {
    return new Date(Math.floor(numeric))
  }
  return new Date(Math.floor(numeric) * 1000)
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

function pickNumber(source: Record<string, unknown> | null, ...keys: string[]): number | undefined {
  if (!source) return undefined
  for (const key of keys) {
    const value = source[key]
    if (typeof value === "number" && Number.isFinite(value)) return value
    if (typeof value === "string" && value.trim().length > 0) {
      const parsed = Number(value)
      if (Number.isFinite(parsed)) return parsed
    }
  }
  return undefined
}

function pickObject(source: Record<string, unknown> | null, ...keys: string[]): Record<string, unknown> | null {
  if (!source) return null
  for (const key of keys) {
    const value = asObject(source[key])
    if (value) return value
  }
  return null
}

function pickParticipantIdByRole(
  participants: unknown,
  role: "BUSINESS_ACCOUNT" | "PERSONAL_ACCOUNT"
): string | undefined {
  if (!Array.isArray(participants)) return undefined
  for (const participant of participants) {
    const record = asObject(participant)
    const participantRole = pickString(record, "role")
    if (participantRole === role) {
      return pickString(record, "id", "open_id", "unique_identifier")
    }
  }
  return undefined
}

function pickParticipantName(source: Record<string, unknown> | null): string | undefined {
  return pickString(source, "display_name", "name", "username", "nickname")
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

function inferTikTokMimeType(type: string | undefined): string | undefined {
  if (!type) return undefined
  const normalized = type.toLowerCase()
  if (normalized === "image") return "image/jpeg"
  if (normalized === "video") return "video/mp4"
  if (normalized === "audio") return "audio/ogg"
  if (normalized === "file") return "application/octet-stream"
  if (normalized.includes("/")) return normalized
  return undefined
}

function placeholderFromTikTokType(type: string | undefined): string {
  const normalized = (type || "").toLowerCase()
  if (normalized.startsWith("image/")) return "[Image]"
  if (normalized.startsWith("video/")) return "[Video]"
  if (normalized.startsWith("audio/")) return "[Audio]"
  if (normalized === "image") return "[Image]"
  if (normalized === "video") return "[Video]"
  if (normalized === "audio") return "[Audio]"
  if (normalized === "file") return "[File]"
  return "[Media]"
}

function pickMediaUrlFromObject(source: Record<string, unknown> | null): { url?: string; type?: string } {
  if (!source) return {}

  const directKeys = ["media_url", "url", "image_url", "video_url", "audio_url", "file_url"]
  for (const key of directKeys) {
    const candidateUrl = extractHttpUrl(source[key])
    if (candidateUrl) {
      const candidateType = typeof source.type === "string" ? source.type : undefined
      return { url: candidateUrl, type: candidateType }
    }
  }

  const mediaObj = asObject(source.media)
  if (mediaObj) {
    const nested = pickMediaUrlFromObject(mediaObj)
    if (nested.url) return nested
  }

  const attachmentObj = asObject(source.attachment)
  if (attachmentObj) {
    const nested = pickMediaUrlFromObject(attachmentObj)
    if (nested.url) return nested
  }

  const messageContentObj = asObject(source.message_content)
  if (messageContentObj) {
    const nested = pickMediaUrlFromObject(messageContentObj)
    if (nested.url) {
      const nestedType =
        nested.type ||
        (typeof messageContentObj.type === "string" ? messageContentObj.type : undefined)
      return { url: nested.url, type: nestedType }
    }
  }

  if (typeof source.content === "string") {
    try {
      const parsed = JSON.parse(source.content)
      const parsedObj = asObject(parsed)
      if (parsedObj) {
        const nested = pickMediaUrlFromObject(parsedObj)
        if (nested.url) return nested
      }
    } catch {
      // ignore non-json content
    }
  }

  return {}
}

async function getTikTokAccessToken(channelAccountId: string): Promise<string | null> {
  const account = await prisma.channelAccount.findUnique({
    where: { id: channelAccountId },
    select: { accessTokenEncrypted: true },
  })
  if (!account?.accessTokenEncrypted) return null

  try {
    return decryptSecret(account.accessTokenEncrypted)
  } catch {
    // Ochib bo'lmagan ciphertext'ni token sifatida qaytarmaymiz — kalitsiz deb hisoblaymiz
    return null
  }
}

export async function processTikTokWebhook(
  workspaceId: string,
  channelAccountId: string,
  event: TikTokWebhookEvent,
  ownOpenId?: string
): Promise<void> {
  // TikTok webhook formati variantlarga ega bo'lishi mumkin
  const eventType = (event.event_type || event.event || "").toLowerCase()

  const rawData = (event.data && typeof event.data === "object" ? event.data : event) as Record<string, unknown>
  const nestedMessage = pickObject(rawData, "message", "message_data")
  const contentObject =
    parseJsonObject(pickString(rawData, "content")) ||
    parseJsonObject(pickString(nestedMessage, "content"))
  const senderObject =
    pickObject(rawData, "sender", "from_user") ||
    pickObject(nestedMessage, "sender", "from_user") ||
    pickObject(contentObject, "sender", "from_user")
  const recipientObject =
    pickObject(rawData, "recipient", "to_user") ||
    pickObject(nestedMessage, "recipient", "to_user") ||
    pickObject(contentObject, "recipient", "to_user")

  const businessIdFromPayload =
    pickString(rawData, "business_id", "businessId") ||
    pickString(nestedMessage, "business_id", "businessId") ||
    pickParticipantIdByRole(rawData.participants, "BUSINESS_ACCOUNT") ||
    pickParticipantIdByRole(nestedMessage?.participants, "BUSINESS_ACCOUNT")
  const conversationId =
    pickString(rawData, "conversation_id", "conversationId") ||
    pickString(nestedMessage, "conversation_id", "conversationId") ||
    pickString(contentObject, "conversation_id", "conversationId")
  const recipientOpenId =
    pickString(rawData, "recipient_open_id", "to_open_id", "open_id") ||
    pickString(nestedMessage, "recipient_open_id", "to_open_id") ||
    pickString(recipientObject, "id", "open_id", "unique_identifier")
  const senderId =
    pickString(rawData, "sender_open_id", "from_open_id", "user_openid", "open_id") ||
    pickString(nestedMessage, "sender_open_id", "from_open_id", "user_openid", "open_id") ||
    pickString(senderObject, "id", "open_id", "unique_identifier")
  const textFromContent = extractTikTokMessageText(
    pickString(rawData, "content") ||
      pickString(nestedMessage, "content")
  )
  const mediaFromRaw = pickMediaUrlFromObject(rawData)
  const mediaFromNested = pickMediaUrlFromObject(nestedMessage)
  const mediaFromContent = pickMediaUrlFromObject(contentObject)
  const mediaUrlCandidate = mediaFromRaw.url || mediaFromNested.url || mediaFromContent.url
  const mediaTypeCandidate = mediaFromRaw.type || mediaFromNested.type || mediaFromContent.type
  const messageContent =
    asObject(rawData.message_content) ||
    asObject(nestedMessage?.message_content) ||
    asObject(contentObject?.message_content)
  const text =
    pickString(messageContent, "text", "body") ||
    pickString(rawData, "text") ||
    pickString(nestedMessage, "text") ||
    pickString(contentObject, "text") ||
    textFromContent ||
    (mediaUrlCandidate ? placeholderFromTikTokType(mediaTypeCandidate) : undefined)
  const normalizedText = text ?? ""
  const messageId =
    pickString(rawData, "message_id", "messageId", "id") ||
    pickString(nestedMessage, "message_id", "messageId", "id") ||
    pickString(contentObject, "message_id", "messageId", "id") ||
    pickNumber(rawData, "create_time", "timestamp")?.toString() ||
    pickNumber(nestedMessage, "create_time", "timestamp")?.toString()
  const messageAt = parseTikTokTimestamp(
    pickNumber(rawData, "create_time", "timestamp") ??
      pickNumber(nestedMessage, "create_time", "timestamp") ??
      Date.now()
  )

  const hasMessageShape = Boolean(senderId && text)
  if (eventType && !eventType.includes("message") && !hasMessageShape) {
    return
  }

  if (!senderId || (!normalizedText && !mediaUrlCandidate)) {
    logger.warn({ senderId, text: normalizedText, mediaUrlCandidate }, "[tiktok webhook] Missing senderId and payload")
    return
  }

  const businessId = businessIdFromPayload || ownOpenId
  const isOutgoingFromOwn = Boolean(
    ownOpenId && (senderId === ownOpenId || senderId === businessId)
  )
  if (ownOpenId && !isOutgoingFromOwn && recipientOpenId && recipientOpenId !== ownOpenId) {
    logger.debug(
      { recipientOpenId, ownOpenId },
      "[tiktok webhook] ignoring message for another recipient"
    )
    return
  }

  const peerOpenId =
    isOutgoingFromOwn
      ? recipientOpenId || pickParticipantIdByRole(rawData.participants, "PERSONAL_ACCOUNT")
      : senderId
  if (!peerOpenId) {
    logger.warn(
      { senderId, recipientOpenId, ownOpenId },
      "[tiktok webhook] Missing peer open id for conversation mapping"
    )
    return
  }

  const direction = isOutgoingFromOwn ? Direction.out : Direction.in
  const conversationExternalId = conversationId || peerOpenId
  let mediaUrl: string | null = null
  let mediaType: string | null = null

  if (mediaUrlCandidate) {
    const accessToken = await getTikTokAccessToken(channelAccountId)
    const uploaded = await uploadRemoteMediaToR2({
      workspaceId,
      provider: "tiktok",
      remoteUrl: mediaUrlCandidate,
      mediaTypeHint: inferTikTokMimeType(mediaTypeCandidate),
      sourceId: messageId || `${peerOpenId}-${messageAt.getTime()}`,
      folder: "inbound",
      requestInit: accessToken
        ? {
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
          }
        : undefined,
    })

    if (uploaded) {
      mediaUrl = uploaded.url
      mediaType = uploaded.mediaType
    } else {
      mediaType = inferTikTokMimeType(mediaTypeCandidate) ?? mediaTypeCandidate ?? null
    }
  }

  const contactProfileSource = direction === Direction.in ? senderObject : recipientObject
  const profileName = pickParticipantName(contactProfileSource)
  const profileImage =
    extractHttpUrl(pickString(contactProfileSource, "profile_image", "avatar_url", "picture"))

  const unreadIncrement = direction === Direction.in ? 1 : 0

  // find identity -> create contact -> create identity -> conversation -> message runs in
  // one transaction under a per-peer advisory lock, so concurrent first messages can't create
  // duplicate contacts/conversations and duplicates never bump the unread counter.
  const persisted = await prisma.$transaction(async (tx) => {
    const advisoryKey = `${workspaceId}|${Provider.tiktok}|${peerOpenId}`
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${advisoryKey}))`

    if (messageId) {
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
            avatarUrl: true,
          },
        },
      },
    })

    let contactId = existingIdentity?.contactId
    if (!contactId) {
      const leadSource = await ensureLeadSource(workspaceId, "tiktok", "TikTok")
      const contact = await tx.contact.create({
        data: {
          workspaceId,
          name: profileName || `TikTok User ${peerOpenId.slice(-6)}`,
          avatarUrl: profileImage,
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
          username: pickString(contactProfileSource, "username"),
          firstName: profileName,
        },
      })
    } else if (
      (profileName && isGenericTikTokContactName(existingIdentity?.contact?.name)) ||
      (profileImage && !existingIdentity?.contact?.avatarUrl)
    ) {
      await tx.contact.update({
        where: { id: contactId },
        data: {
          ...(profileName && isGenericTikTokContactName(existingIdentity?.contact?.name)
            ? { name: profileName }
            : {}),
          ...(profileImage && !existingIdentity?.contact?.avatarUrl ? { avatarUrl: profileImage } : {}),
        },
      })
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

    const messageData = {
      workspaceId,
      conversationId: conversation.id,
      direction,
      externalMessageId: messageId,
      text: normalizedText,
      mediaUrl: mediaUrl ?? undefined,
      mediaType: mediaType ?? undefined,
      status: MessageStatus.sent,
      createdAt: messageAt,
    }

    let savedMessage: Awaited<ReturnType<typeof tx.message.create>> | null = null
    if (messageId) {
      // ON CONFLICT DO NOTHING keeps the interactive transaction usable on duplicates.
      const inserted = await tx.message.createMany({ data: [messageData], skipDuplicates: true })
      if (inserted.count === 0) {
        return null
      }
      savedMessage = await tx.message.findFirst({
        where: { workspaceId, conversationId: conversation.id, externalMessageId: messageId },
      })
    } else {
      savedMessage = await tx.message.create({ data: messageData })
    }
    if (!savedMessage) {
      throw new Error("tiktok_message_not_persisted")
    }

    if (unreadIncrement > 0) {
      await tx.conversation.update({
        where: { id: conversation.id },
        data: { unreadCount: { increment: unreadIncrement } },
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

    return { conversation, savedMessage }
  })

  if (!persisted) {
    logger.debug({ messageId }, "[tiktok webhook] duplicate message ignored")
    return
  }

  const { conversation, savedMessage } = persisted

  await recordTimelineEvent({
    workspaceId,
    entityType: TimelineEntityType.conversation,
    entityId: conversation.id,
    type: direction === Direction.in ? "message.received.tiktok" : "conversation.message_sent",
    payload:
      direction === Direction.in
        ? { messageId: savedMessage.id, text: normalizedText }
        : {
            provider: "tiktok",
            messageId: savedMessage.id,
            externalMessageId: savedMessage.externalMessageId,
            text: normalizedText,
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
